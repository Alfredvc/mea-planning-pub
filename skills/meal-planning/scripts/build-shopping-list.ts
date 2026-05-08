#!/usr/bin/env tsx
/**
 * build-shopping-list: aggregate all ingredients + inline meal components
 * from a meal plan YAML into a draft markdown shopping list.
 *
 * Usage: tsx build-shopping-list.ts [--plan current_plan.yaml]
 *                                   [--recipes recipes/]
 *                                   [--preferred preferred_items.csv]
 *                                   [--out -]
 *
 * Output sections:
 *   - Recipe ingredients (with GTIN)        — alphabetical
 *   - Recipe ingredients (no GTIN)          — alphabetical
 *   - Inline meal components                — grouped by item
 *   - Preferred-items swaps                 — only when matches exist
 *
 * The output is a draft. Cross-check against home inventory before finalizing.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import yaml from "js-yaml";

type Ingredient = { item: string; amount: string; gtin?: string };
type Recipe = { title?: string; ingredients?: Ingredient[] };
type Component = { item: string; amount: string };

type SlugMeal = { slug: string };
type InlineMeal = {
  description?: string;
  per_person?: Record<string, { components?: Component[] } | null>;
  components?: Component[];
};
type MealBlock = SlugMeal | InlineMeal | null;

type Day = {
  date: string;
  meals: Record<string, MealBlock>;
};

type Plan = {
  period?: { start?: string; end?: string };
  days?: Day[];
};

type PreferredItem = {
  item_category: string;
  description: string;
  brand: string;
  size: string;
  gtin: string;
  product_code: string;
  notes: string;
};

type Usage = {
  gtin?: string;
  item: string;
  amount: string;
  usedIn: string[];
};

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuote = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (inQuote) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuote = false;
      } else field += c;
    } else {
      if (c === '"') inQuote = true;
      else if (c === ",") {
        row.push(field);
        field = "";
      } else if (c === "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else if (c === "\r") {
        // skip
      } else field += c;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function loadPreferred(path: string): PreferredItem[] {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return [];
  }
  const rows = parseCsv(text);
  if (rows.length === 0) return [];
  const header = rows[0]!;
  return rows
    .slice(1)
    .filter((r) => r.length > 1 && r[0])
    .map((r) => {
      const o: any = {};
      header.forEach((h, i) => (o[h] = r[i] ?? ""));
      return o as PreferredItem;
    });
}

function loadRecipe(dir: string, slug: string): Recipe | null {
  const p = join(dir, `${slug}.yaml`);
  try {
    return yaml.load(readFileSync(p, "utf8")) as Recipe;
  } catch {
    return null;
  }
}

function isSlugMeal(m: MealBlock): m is SlugMeal {
  return !!m && typeof m === "object" && "slug" in m && typeof (m as any).slug === "string";
}

function extractInlineComponents(m: InlineMeal): Component[] {
  const out: Component[] = [];
  if (m.components) out.push(...m.components);
  if (m.per_person) {
    for (const personMeal of Object.values(m.per_person)) {
      if (personMeal?.components) out.push(...personMeal.components);
    }
  }
  return out;
}

function mealLabel(day: string, slot: string, suffix?: string): string {
  return suffix ? `${day} ${slot} (${suffix})` : `${day} ${slot}`;
}

function main() {
  const args = process.argv.slice(2);
  const get = (flag: string, def: string) => {
    const i = args.indexOf(flag);
    return i >= 0 && args[i + 1] ? args[i + 1]! : def;
  };

  const planPath = get("--plan", "current_plan.yaml");
  const recipesDir = get("--recipes", "recipes");
  const preferredPath = get("--preferred", "preferred_items.csv");
  const outPath = get("--out", "-");

  const plan = yaml.load(readFileSync(planPath, "utf8")) as Plan;
  const preferred = loadPreferred(preferredPath);

  const byGtin = new Map<string, Usage>();
  const noGtinRecipe: Usage[] = [];
  const inlineItems: Usage[] = [];

  for (const day of plan.days ?? []) {
    for (const [slot, meal] of Object.entries(day.meals ?? {})) {
      if (!meal) continue;
      if (isSlugMeal(meal)) {
        const recipe = loadRecipe(recipesDir, meal.slug);
        if (!recipe?.ingredients) continue;
        const label = mealLabel(day.date, slot, meal.slug);
        for (const ing of recipe.ingredients) {
          if (ing.gtin) {
            const existing = byGtin.get(ing.gtin);
            if (existing) existing.usedIn.push(`${label}: ${ing.amount}`);
            else
              byGtin.set(ing.gtin, {
                gtin: ing.gtin,
                item: ing.item,
                amount: ing.amount,
                usedIn: [`${label}: ${ing.amount}`],
              });
          } else {
            const key = ing.item.toLowerCase();
            const existing = noGtinRecipe.find((x) => x.item.toLowerCase() === key);
            if (existing) existing.usedIn.push(`${label}: ${ing.amount}`);
            else
              noGtinRecipe.push({
                item: ing.item,
                amount: ing.amount,
                usedIn: [`${label}: ${ing.amount}`],
              });
          }
        }
      } else {
        const comps = extractInlineComponents(meal);
        const label = mealLabel(day.date, slot);
        for (const c of comps) {
          inlineItems.push({ item: c.item, amount: c.amount, usedIn: [label] });
        }
      }
    }
  }

  const preferredMatches: { usage: Usage; pref: PreferredItem; action: string }[] = [];
  for (const [, u] of byGtin) {
    for (const pref of preferred) {
      const cat = pref.item_category.toLowerCase();
      if (!cat) continue;
      if (u.item.toLowerCase().includes(cat)) {
        if (pref.gtin && u.gtin !== pref.gtin) {
          preferredMatches.push({
            usage: u,
            pref,
            action: `swap GTIN ${u.gtin} → ${pref.gtin}`,
          });
        }
      }
    }
  }
  for (const u of [...noGtinRecipe, ...inlineItems]) {
    for (const pref of preferred) {
      const cat = pref.item_category.toLowerCase();
      if (!cat) continue;
      if (u.item.toLowerCase().includes(cat)) {
        preferredMatches.push({
          usage: u,
          pref,
          action: pref.gtin ? `use GTIN ${pref.gtin}` : `use productCode ${pref.product_code}`,
        });
      }
    }
  }

  const lines: string[] = [];
  const range = `${plan.period?.start ?? "?"} → ${plan.period?.end ?? "?"}`;
  lines.push(`# Shopping List Draft — ${range}`);
  lines.push("");
  lines.push(
    "_Generated by build-shopping-list. Cross-check against home inventory before finalizing._",
  );
  lines.push("");

  if (byGtin.size > 0) {
    lines.push("## Recipe ingredients (with GTIN)");
    lines.push("");
    for (const u of [...byGtin.values()].sort((a, b) => a.item.localeCompare(b.item))) {
      lines.push(`- [ ] **${u.item}** (\`${u.gtin}\`)`);
      for (const use of u.usedIn) lines.push(`  - ${use}`);
    }
    lines.push("");
  }

  if (noGtinRecipe.length) {
    lines.push("## Recipe ingredients (no GTIN) — find at store");
    lines.push("");
    for (const u of noGtinRecipe.sort((a, b) => a.item.localeCompare(b.item))) {
      lines.push(`- [ ] **${u.item}** — ${u.amount} _(${u.usedIn.join(", ")})_`);
    }
    lines.push("");
  }

  if (inlineItems.length) {
    lines.push("## Inline meal components");
    lines.push("");
    const grouped = new Map<string, Usage[]>();
    for (const u of inlineItems) {
      const key = u.item.toLowerCase();
      const arr = grouped.get(key) ?? [];
      arr.push(u);
      grouped.set(key, arr);
    }
    for (const [, arr] of [...grouped.entries()].sort((a, b) =>
      a[0].localeCompare(b[0]),
    )) {
      const first = arr[0]!;
      lines.push(
        `- [ ] **${first.item}** — used ${arr.length}× (e.g. ${first.usedIn[0]}: ${first.amount})`,
      );
    }
    lines.push("");
  }

  if (preferredMatches.length) {
    lines.push("## Preferred-items swaps (from preferred_items.csv)");
    lines.push("");
    for (const pm of preferredMatches) {
      lines.push(
        `- ${pm.usage.item} → **${pm.pref.description} ${pm.pref.size} (${pm.pref.brand})**: ${pm.action}. _${pm.pref.notes}_`,
      );
    }
    lines.push("");
  }

  const out = lines.join("\n");
  if (outPath === "-") process.stdout.write(out);
  else {
    writeFileSync(outPath, out);
    console.error(`# wrote ${outPath}`);
  }
}

main();
