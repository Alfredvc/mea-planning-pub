<!-- onboarding-pending: this profile has not been filled in yet. The skill
will run Phase -1 (Onboarding) on the next planning session and overwrite
this file with answers gathered from the user. Delete this comment manually
only if you are filling the file in by hand. -->

# Household Meal Profile

## People

<!-- One block per person. Repeat as needed. The label (e.g. "alice") is
used as the key in recipe.macros, recipe.served_with, plan.targets, and
plan.days[].meals[*].per_person. Pick something short and stable. -->

### Alice
- **Calories:** 2000 kcal/day
- **Protein:** 120g/day
- **Dietary pattern:** omnivore
- **Restrictions / allergies:** (e.g. lactose intolerant, no shellfish)
- **Dislikes:** (free-text)
- **Snacking:** (snacker / non-snacker / fills-protein-gap-with-shake)
- **Supplement:** (e.g. whey protein, 30g scoop = 120 kcal, 24g protein. Or "none".)

## Meal Slots

<!-- Which meals does the household plan? Order matters only for display. Each
slot name is used as a key in plan.days[].meals. Drop any that do not apply. -->

- breakfast
- lunch
- dinner
- snacks

<!-- Per-person skips: name people who skip a slot. Example:
   - alice skips breakfast
-->

## Cooking Preferences
- **Batch cooking:** (love it / sometimes / never)
- **Weeknight active time:** (15 / 30 / 60+ minutes)
- **Equipment:** (oven, slow cooker, air fryer, instant pot, ...)
- **Approach:** (open to meat replacement, all-in on whole foods, etc.)

## Shopping
- **Stores:** (free-text — store name(s) where the household typically shops)
- **Currency:** (e.g. EUR, USD, NOK)
- **Cadence:** (weekly / twice a week / ad-hoc)

## Variety Preference
(e.g. "Same breakfast daily fine. Lunch repeats fine. Different dinners most nights.")

## Tracking
(e.g. "Both weigh meals." / "Eyeball portions, no scale.")
