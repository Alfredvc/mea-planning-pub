---
name: meal-planning
description: Phased workflow for household meal planning. Use whenever the user wants to plan meals (e.g. "plan next week", "what should we eat Mon-Fri"), log what they ate, rate a dish, build or update a shopping list, add or edit a recipe YAML, or adjust nutritional targets. Owns the phased workflow, script invocations, and data-source rules that keep planning artifacts consistent. Drives interactive onboarding the first time it sees an unconfigured workspace.
metadata: { "openclaw": { "requires": { "bins": ["openfoodfacts"] } } }
---

# Meal Planning

End-to-end workflow for household meal planning: profile-driven targets,
recipe sourcing with cited macros, dinner selection from a personal rating
sheet, shopping-list assembly. Region-neutral. Works for households of any
size with arbitrary meal slot configurations.

## Workspace Layout

The skill operates on the **user's workspace root** (current working
directory). It does not bundle personal data — all of these files live in
the user's project, not in the skill folder:

- `profile.md` — household members, daily targets, restrictions, meal slots, cooking style. Single source of truth for who eats what.
- `meal_ratings.csv` — dish preference ratings (1–5). What to suggest from.
- `meal_log.csv` — what was actually eaten. Variety tracking, recent-repeat avoidance.
- `preferred_items.csv` — preferred brand/SKU swaps learned from prior receipts.
- `planning_sessions.md` — log of every planning session.
- `shopping_lists/YYYY-MM-DD.md` — one file per session, **never overwrite**.
- `recipes/<slug>.yaml` — one YAML per dish.
- `current_plan.yaml` — the active plan.

The skill folder ships templates for each of these under `templates/`.
Onboarding copies them into the workspace.

At the start of any planning session, read `profile.md`, `meal_ratings.csv`,
`meal_log.csv`, `planning_sessions.md`, and `preferred_items.csv` — they are
the session's ground truth.

---

## Phase −1: Onboarding (run once, when workspace not configured)

Trigger: `profile.md` is missing **OR** contains the literal marker
`<!-- onboarding-pending`. Run onboarding before doing anything else.
Onboarding gathers everything the rest of the workflow assumes about the
household, writes `profile.md`, scaffolds empty data files, and removes the
placeholder marker.

If the user explicitly asks to "redo profile" or "re-onboard", re-run this
phase even if the marker is gone. Confirm with the user before overwriting.

### Conversational elicitation

Ask the user the following, in batches where the host UI supports
multi-question prompts. After each batch, write the answers to
`profile.md` immediately — do **not** batch all writes to the end. If the
host harness exposes a structured question primitive (Claude Code's
`AskUserQuestion`, an OpenClaw / Hermes equivalent), use it; otherwise ask
in plain conversation. The skill is harness-agnostic.

**Batch 1 — Household**
- How many people eat from this plan?
- For each person: short label (used as YAML key — pick something stable
  like first name, lowercase), daily kcal target, daily protein (g) target.

**Batch 2 — Restrictions per person**
- Allergies and intolerances.
- Dietary pattern (omnivore, vegetarian, vegan, pescatarian, other).
- Specific dislikes (free-text).

**Batch 3 — Meal slots**
- Which meals does the household plan? (e.g. breakfast, lunch, dinner,
  late-evening snack, between-meal snacks, protein shakes). Free-text — any
  slot names are valid.
- For each slot, who skips it? (e.g. "alice skips breakfast")

**Batch 4 — Snacking & supplements**
- Per person: snacking style (snacker / non-snacker / fills-protein-gap).
- Supplement: protein powder? If yes, type + per-scoop kcal/protein. If no,
  skip.

**Batch 5 — Cooking style**
- Batch-cook appetite (love it / sometimes / never).
- Weeknight active-time tolerance (15 / 30 / 60+ min).
- Equipment available (oven, slow cooker, air fryer, instant pot, etc.).
- Meal-style approach (e.g. open to meat replacements; whole foods only).

**Batch 6 — Shopping context**
- Store name(s) — free-text. The skill does **not** integrate any specific
  store API; this is for human reference.
- Currency.
- Shop cadence (weekly / twice-weekly / ad-hoc).

**Batch 7 — Variety & tracking**
- Variety preference (same breakfast daily ok? lunch repeats ok? dinner
  variety target?).
- Tracking style (weighing meals / eyeballing portions).

### Onboarding outputs

After all batches answered:
1. Render `profile.md` from `templates/profile.md`, populating each section
   with the user's answers. Remove the `<!-- onboarding-pending -->` marker.
2. Copy `templates/meal_ratings.csv`, `templates/meal_log.csv`,
   `templates/preferred_items.csv`, `templates/planning_sessions.md` into
   the workspace if missing.
3. Create empty `recipes/` and `shopping_lists/` directories if missing.
4. Append a session-zero entry to `planning_sessions.md` describing
   onboarding.
5. Tell the user onboarding is done and ask whether they want to start a
   planning session now.

---

## Scripts

Three Node/TS scripts in this skill's `scripts/` directory automate the most
mechanical steps. They are intentionally conservative — they flag
uncertainty rather than silently fill wrong data, because a wrong macro or
GTIN poisons the plan.

Install once per workspace: `cd <skill>/scripts && npm install` (the user
can also run from the skill folder directly via `tsx`).

### `lookup-macros.ts` — fill recipe macros from OpenFoodFacts

Calls the `openfoodfacts` CLI (hard requirement — the skill is gated on it
via `requires.bins`). Install via:

```bash
curl -fsSL https://raw.githubusercontent.com/alfredvc/openfoodfacts-cli/main/scripts/install.sh | bash
# or build from source
cargo install --git https://github.com/alfredvc/openfoodfacts-cli
``` For each ingredient that has a `gtin` but missing
`kcal`/`protein_g`: only fills a value when (a) OFF returns non-zero
nutriments, (b) `amount` contains exactly one gram figure (e.g. `"120g"`,
`"1 tbsp (14g)"`), and (c) the OFF product name loosely matches the
ingredient name. Anything else is flagged and left untouched.

```bash
# from workspace root
tsx <skill>/scripts/lookup-macros.ts recipes/<slug>.yaml          # diff
tsx <skill>/scripts/lookup-macros.ts recipes/<slug>.yaml --write   # apply
```

Flagged items must be resolved by hand. Inspect the GTIN, do a `WebFetch`
against an authoritative food-database site, or leave
`source: "estimate — no authoritative data"` with the field marked for
verification.

### `build-shopping-list.ts` — draft shopping list from the plan

Walks `current_plan.yaml`, resolves recipe slugs, collects all ingredients
plus inline meal components, de-dupes by GTIN across the period,
cross-checks `preferred_items.csv` for brand/SKU swaps, and prints a markdown
draft.

```bash
# from workspace root
tsx <skill>/scripts/build-shopping-list.ts \
  --plan current_plan.yaml \
  --recipes recipes \
  --preferred preferred_items.csv \
  --out shopping_lists/YYYY-MM-DD.md
```

The output is a **draft**. Review against home inventory before committing.

### `validate.ts` — schema-check data files

Validates `current_plan.yaml`, `recipes/*.yaml`, `preferred_items.csv`, and
`shopping_lists/*.md` against the schemas in `scripts/schemas/`.

```bash
# from workspace root
tsx <skill>/scripts/validate.ts --all
tsx <skill>/scripts/validate.ts recipes/<slug>.yaml
```

Also supports `--claude-hook` mode for users running this in Claude Code
who want PreToolUse validation gates. Optional; not required by the skill.

---

## Planning Workflow (Phased Checklist)

At session start, create one todo per phase using the host harness's
task/todo primitive (Claude Code's `TodoWrite`, Hermes / OpenClaw
equivalents, or a plain numbered list in conversation). Mark each
`in_progress` when starting and `completed` when done. This enforces
ordering and surfaces skipped steps.

### Phase 0 — Session opening

- [ ] Read key files: `profile.md`, `meal_ratings.csv`, `meal_log.csv`,
      `planning_sessions.md`, `preferred_items.csv`.
- [ ] Append a new entry to `planning_sessions.md` (date + horizon +
      placeholder sections). Update throughout the session.
- [ ] Ask: any profile changes since last session? (target adjustments,
      newly-discovered dislikes, new restrictions.) If yes, edit
      `profile.md` before planning further.
- [ ] Ask the user to **rate every dinner from last session (as executed,
      not aspirational)**, one person at a time, one question per dish.
      Required before Phase 2 — ratings gate batch-cooking eligibility.
- [ ] Append eaten dinners from the last plan to `meal_log.csv` (unless
      user says skip).

### Phase 1 — Scope & inventory

- [ ] Horizon: how many days? Absolute start and end dates.
- [ ] Shopping day: today, tomorrow morning, later? Determines whether
      day 1 is partial.
- [ ] Inventory sweep (batch the questions, not piecemeal):
  - Freezer: any proteins, leftovers, frozen meals already stocked?
  - Fridge: any perishable leftovers still in play?
  - Pantry: what staples are low or used up? Cross-check recent
    `shopping_lists/*.md` against `meal_log.csv` to infer depletion.
- [ ] Confirm any always-on items the user wants on every list.

### Phase 2 — Dinner selection

- [ ] Pick dinners from `meal_ratings.csv`, prioritising 4–5 rated, mixing
      in 3s for variety. Exclude anything in `meal_log.csv` from the last
      7–10 days unless the user approves a repeat.
- [ ] Flag batch-eligibility: only dishes the household has made and rated
      ≥4 qualify for big batches. New or unproven recipes stay
      single-batch. (See **Principle: Batch cooking only for proven
      recipes** below.)
- [ ] Assign dinners to days. Note advance prep (e.g. defrost protein the
      morning before).
- [ ] Confirm with the user before proceeding.

### Phase 3 — Recipe sourcing

- [ ] For each dinner without a recipe file in `recipes/`: fetch a
      **web-sourced recipe**. Cite the exact source URL in the YAML.
      (See **Principle: Use web-sourced recipes** below.)
- [ ] Write the recipe YAML. Required fields: `title`, `description`,
      `cook_time_min`, `category`, `source_url`, `source_note` (if
      adapted), `ingredients` (per-ingredient `amount`, `kcal`,
      `protein_g`, `source`, and `gtin` where applicable), `served_with`
      (per-person portions, optional), `macros` (per-person totals,
      keyed by person label from `profile.md`), `instructions`.
- [ ] **Fill macros honestly** (see **Principle: Never fake data sources**
      below):
  - GTIN-bearing items: run `lookup-macros.ts` against the recipe file.
    Inspect the diff; approve by re-running with `--write`, or edit by hand
    for flagged items.
  - Raw ingredients without a GTIN (vegetables, oils, staples, bulk eggs):
    `WebFetch` against an authoritative food-database site (e.g. USDA
    FoodData Central, country-specific national food databases). Cite the
    fetch date.
  - User-declared supplements (per `profile.md`): cite `profile.md`.
  - If no authoritative source exists: `source: "estimate — no
    authoritative data"` and mark the field for user verification.
- [ ] Every `source:` field must correspond to an actual tool call in this
      session. If you didn't run it, don't cite it.

### Phase 4 — Fill remaining meal slots

Every meal for every person must be planned — no silent gaps. (See
**Principle: All meals on the shopping list** below.)

- [ ] For every slot defined in `profile.md`, plan it explicitly: a recipe
      slug, an inline meal with components, or `null` if the person skips
      that slot.
- [ ] Lunches: for each day, either a specific dish OR explicit leftovers
      from a named dinner. Never "they'll figure it out".
- [ ] Late-evening / snack slots: explicit components per person.
- [ ] Supplements: calculate scoops per person per day to close protein
      gaps, using the supplement nutrition declared in `profile.md`.

### Phase 5 — Plan YAML

- [ ] Build `current_plan.yaml` with `targets`, `period`, `days`, and
      optional `shopping`. Schema in `scripts/schemas/plan.ts`.
- [ ] Every day's `meals` record covers every slot from `profile.md`.
      `null` for skipped meals.
- [ ] Dinner/lunch referencing recipes: use `slug: <recipe-name>`. Inline
      meals: full component breakdown with real macros from Phase 3
      lookups.
- [ ] Daily component sums must approximately equal daily targets. If off,
      adjust supplement scoops, snack portions, or late-evening meals to
      close the gap.
- [ ] Run `tsx <skill>/scripts/validate.ts current_plan.yaml` to confirm
      the schema.

### Phase 6 — Shopping list

- [ ] Run `build-shopping-list.ts --out shopping_lists/YYYY-MM-DD.md`
      (date is the **planning** day).
- [ ] Review the draft: apply `preferred_items.csv` suggestions, pull in
      always-on items, add anything the script couldn't infer (non-GTIN
      produce, freezer stock to defrost).
- [ ] Present the list to the user for approval. Ask about home inventory
      one last time to catch duplicates.

### Phase 7 — Close

- [ ] Update the `planning_sessions.md` entry with final decisions and any
      feedback.
- [ ] Ask the user: "anything about this session I should save as a rule,
      or anything to change about the workflow?" Save resulting feedback
      before commit.
- [ ] Commit only session artifacts. Do not stage unrelated modifications.

---

## Principles

These are non-negotiable rules that all phases must follow.

### Never fake data sources
Every `source:` field on an ingredient or component must correspond to an
actual tool call you made in this session. If you didn't run the lookup,
don't cite it. If no authoritative source exists, write
`source: "estimate — no authoritative data"` and flag the field for the
user. Fabricating a citation is the failure mode the workflow refuses.

### Use web-sourced recipes
Don't invent recipes. Fetch them from real sites and cite the URL in
`source_url`. If you adapt a recipe (different proportions, simpler
technique), say so in `source_note`. Adapt portions for the household size
in `profile.md` while keeping core ratios intact.

### Batch cooking only for proven recipes
Only dishes the household has made before and rated ≥4 qualify for
batch-cooking. New or unproven recipes stay single-batch — a failed
big-batch on an untested recipe is a week of food waste.

### All meals on the shopping list
Every meal for every person must be planned. Bread, pålegg, snack
ingredients — explicit on the shopping list, not assumed pantry items. Do
not relegate staples to "Check at Home" by default.

### Save data during the conversation, not at the end
After each batch of answers (ratings, profile changes, meal log entries,
recipe edits), update the relevant file immediately. Do not batch all
writes to the session close.

---

## Recipe schema (summary)

Full schema: `scripts/schemas/recipe.ts`. Required fields:

```yaml
title: "Loaded Baked Potato"
description: "..."
cook_time_min: 60
category: dinner
source_url: "https://..."
source_note: "(if adapted)"
ingredients:
  - item: "Potato"
    amount: "300g"
    kcal: 232
    protein_g: 6
    source: "USDA FoodData Central [fetched 2026-01-01]"
    gtin: "..."  # optional
served_with:                # optional, per-person portions
  alice:
    - { component: "Potato", amount: "300g" }
  bob:
    - { component: "Potato", amount: "400g" }
macros:                     # required, per-person totals
  alice: { kcal: 600, protein_g: 35 }
  bob:   { kcal: 800, protein_g: 50 }
instructions:
  - "..."
```

## Plan schema (summary)

Full schema: `scripts/schemas/plan.ts`.

```yaml
targets:
  alice: { kcal: 2000, protein_g: 120 }
  bob:   { kcal: 2500, protein_g: 150 }

period:
  start: 2026-01-01
  end: 2026-01-07

days:
  - date: 2026-01-01
    meals:
      breakfast: null              # alice skips
      lunch:   { slug: pasta-bake }
      dinner:  { slug: chili }
      snacks:                      # inline, per-person
        per_person:
          alice: { kcal: 200, protein_g: 23, components: [{ item: "Skyr", amount: "150g" }] }
```

## Interaction style

- Use the host harness's structured-question primitive when available.
  Batch related questions; split when sequencing matters (e.g. ratings:
  one person at a time).
- Rating scale: "1 — No thanks", "2 — Meh", "3 — Willing to try",
  "4–5 — Love it".
- Save data to CSV/YAML files **during** the conversation. After each
  batch of answers, update the relevant file immediately.
- Use `jq` for JSON parsing in shell, not Python.

## Suggesting new dishes
Suggest new dishes during planning for the user to rate. Respect
constraints in `profile.md`. Add newly rated dishes to `meal_ratings.csv`
immediately.
