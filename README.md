# meal-planning

OpenClaw / Hermes skill for household meal planning. Drives a phased
workflow: profile-driven targets → dinner selection from rated dishes →
recipe sourcing with cited macros → shopping-list assembly. Region-neutral.
Works for any household size with arbitrary meal-slot configurations.

The skill's first run interactively onboards the user — it asks about
household members, restrictions, meal slots, supplements, cooking
preferences, and writes a `profile.md` to the workspace. Subsequent
sessions read the profile and run the planning workflow.

## Prerequisites

- **Node.js ≥ 20** (for the bundled `tsx` scripts)
- **OpenFoodFacts CLI** on PATH — used for nutrition lookups by GTIN.
  Install: see https://github.com/openfoodfacts (or your distro's
  package). The skill is gated on this binary via
  `metadata.openclaw.requires.bins`.

## Install

### As a plugin (OpenClaw / Hermes)

Clone the repo somewhere stable, then add it to your skill load path. For
OpenClaw, edit `~/.openclaw/openclaw.json`:

```json
{
  "skills": {
    "load": {
      "extraDirs": ["/absolute/path/to/meal-planning-pub/skills"]
    }
  }
}
```

For Hermes Agent, see [docs/hermes.md](docs/hermes.md).

### One-time script setup

The scripts have npm dependencies (js-yaml, zod, tsx). Install once:

```bash
cd /path/to/meal-planning-pub/skills/meal-planning/scripts
npm install
```

## Usage

In a workspace where you want to keep your meal-planning data, ask the
agent to "plan meals", "start a planning session", or similar. On first
use the skill detects the missing `profile.md` and runs onboarding.

The skill writes data to the **current workspace**, not the skill folder:

```
your-workspace/
├── profile.md                      # written during onboarding
├── meal_ratings.csv                # dish ratings, scaffolded empty
├── meal_log.csv                    # what was eaten, scaffolded empty
├── preferred_items.csv             # brand/SKU swaps, scaffolded empty
├── planning_sessions.md            # session log, scaffolded empty
├── current_plan.yaml               # active plan, written each session
├── recipes/<slug>.yaml             # recipe files, written as needed
└── shopping_lists/YYYY-MM-DD.md    # one per session, never overwritten
```

## Scripts

Three scripts live under `skills/meal-planning/scripts/`:

- `lookup-macros.ts` — patch a recipe YAML with OpenFoodFacts nutriment
  data, conservatively (won't overwrite when uncertain).
- `build-shopping-list.ts` — aggregate a plan into a markdown shopping
  list, de-duped by GTIN, cross-checked against `preferred_items.csv`.
- `validate.ts` — schema-check workspace data files against
  `scripts/schemas/`.

Run from your workspace root:

```bash
SKILL=/path/to/meal-planning-pub/skills/meal-planning
tsx $SKILL/scripts/lookup-macros.ts recipes/<slug>.yaml --write
tsx $SKILL/scripts/build-shopping-list.ts --out shopping_lists/2026-01-15.md
tsx $SKILL/scripts/validate.ts --all
```

## License

MIT. See LICENSE.

## Origin

Forked from a personal meal-planning system used by the author. Stripped
of personal data and region-specific integrations for sharing.
