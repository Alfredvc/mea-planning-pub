# Using meal-planning with Hermes Agent

Hermes Agent imports OpenClaw-compatible skills via `hermes claw migrate`.

## Option A — migrate from an existing OpenClaw setup

If you already have this skill installed in OpenClaw:

```bash
hermes claw migrate                         # interactive, full preset
hermes claw migrate --dry-run               # preview only
hermes claw migrate --skill meal-planning   # this skill only
```

## Option B — install directly

Hermes loads SKILL.md folders from the same precedence chain as OpenClaw.
Add the path to `~/.hermes/config.yaml` under skills load dirs:

```yaml
skills:
  load:
    extraDirs:
      - /absolute/path/to/meal-planning-pub/skills
```

Restart Hermes. The `meal-planning` skill should appear in the skill
list. The `requires.bins: ["openfoodfacts"]` gate filters it out if the
binary is missing — install OpenFoodFacts CLI first.

## First run

Hermes asks for missing config and binaries when the skill loads. Once
loaded, ask the agent to "plan meals" in a workspace and it will run the
onboarding flow described in the main README.
