#!/usr/bin/env tsx
/**
 * lookup-macros: patch a recipe YAML with OpenFoodFacts nutriment data.
 *
 * Usage: tsx lookup-macros.ts <recipe.yaml> [--write]
 *   Default: prints unified diff to stdout, exits 1 if any ingredient was flagged.
 *   --write: applies the patch in place. Still exits 1 on flags.
 *
 * Only fills values when (a) OFF returns non-zero nutriments AND (b) the
 * ingredient amount contains exactly one gram figure AND (c) product_name
 * loosely matches the ingredient name. Otherwise the ingredient is flagged
 * and left untouched. Conservative by design — wrong macros silently
 * patched on a mislabelled GTIN poisons the plan.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { spawnSync } from "node:child_process";
import yaml from "js-yaml";

type Ingredient = {
  item: string;
  amount: string;
  kcal: number | null;
  protein_g: number | null;
  source: string;
  gtin?: string;
};

type Recipe = {
  ingredients: Ingredient[];
  [k: string]: unknown;
};

type OffNutriments = {
  "energy-kcal_100g"?: number;
  proteins_100g?: number;
};

type OffProduct = {
  product_name?: string;
  brands?: string;
  nutriments?: OffNutriments;
};

type Flag = {
  item: string;
  gtin: string;
  reason: string;
};

function offLookup(gtin: string): OffProduct | null {
  const r = spawnSync(
    "openfoodfacts",
    ["--json", "products", "get", gtin, "--fields", "product_name,brands,nutriments"],
    { encoding: "utf8" },
  );
  if (r.status !== 0 || !r.stdout.trim()) return null;
  try {
    return JSON.parse(r.stdout) as OffProduct;
  } catch {
    return null;
  }
}

function singleGramFigure(amount: string): number | null {
  const matches = [...amount.matchAll(/(\d+(?:\.\d+)?)\s*g\b/gi)];
  if (matches.length !== 1) return null;
  return parseFloat(matches[0]![1]!);
}

function nameMatches(item: string, productName: string): boolean {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4);
  const a = norm(item);
  const b = norm(productName);
  if (a.length === 0 || b.length === 0) return true;
  return a.some((w) => b.some((x) => x.includes(w) || w.includes(x)));
}

function buildSourceString(gtin: string, p: OffProduct, kcal100: number, protein100: number): string {
  const brand = p.brands?.split(",")[0]?.trim() ?? "unknown";
  const name = p.product_name ?? "unknown";
  const today = new Date().toISOString().slice(0, 10);
  return `OFF (${name} ${brand}, ${gtin}) — ${kcal100} kcal / ${protein100}g protein per 100g [fetched ${today}]`;
}

function patchText(
  original: string,
  ing: Ingredient,
  newKcal: number,
  newProtein: number,
  newSource: string,
): { text: string; ok: boolean } {
  const itemEsc = ing.item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const blockRe = new RegExp(
    String.raw`(  - item:\s*"?${itemEsc}"?\s*\n(?:(?!  - item:)[^\n]*\n)*)`,
    "m",
  );
  const m = original.match(blockRe);
  if (!m) return { text: original, ok: false };
  const block = m[1]!;
  let newBlock = block;
  newBlock = newBlock.replace(/^(\s+kcal:\s*).*$/m, `$1${newKcal}`);
  newBlock = newBlock.replace(/^(\s+protein_g:\s*).*$/m, `$1${newProtein}`);
  newBlock = newBlock.replace(
    /^(\s+source:\s*).*$/m,
    `$1"${newSource.replace(/"/g, '\\"')}"`,
  );
  return { text: original.replace(block, newBlock), ok: newBlock !== block };
}

function unifiedDiff(a: string, b: string, path: string): string {
  const tmpA = `/tmp/lookup-macros-a-${process.pid}`;
  const tmpB = `/tmp/lookup-macros-b-${process.pid}`;
  writeFileSync(tmpA, a);
  writeFileSync(tmpB, b);
  try {
    execFileSync("diff", ["-u", `--label=a/${path}`, `--label=b/${path}`, tmpA, tmpB], {
      encoding: "utf8",
    });
    return "";
  } catch (e: any) {
    return e.stdout ?? "";
  }
}

function main() {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const path = args.find((a) => !a.startsWith("--"));
  if (!path) {
    console.error("Usage: lookup-macros <recipe.yaml> [--write]");
    process.exit(2);
  }

  const original = readFileSync(path, "utf8");
  const parsed = yaml.load(original) as Recipe;
  if (!Array.isArray(parsed?.ingredients)) {
    console.error(`No ingredients array in ${path}`);
    process.exit(2);
  }

  let patched = original;
  const flags: Flag[] = [];
  let filledCount = 0;

  for (const ing of parsed.ingredients) {
    if (!ing.gtin) continue;
    if (ing.kcal != null && ing.protein_g != null) continue;

    const off = offLookup(ing.gtin);
    if (!off) {
      flags.push({ item: ing.item, gtin: ing.gtin, reason: "OFF lookup failed or empty" });
      continue;
    }
    const kcal100 = off.nutriments?.["energy-kcal_100g"];
    const protein100 = off.nutriments?.proteins_100g;
    if (kcal100 == null || protein100 == null || (kcal100 === 0 && protein100 === 0)) {
      flags.push({
        item: ing.item,
        gtin: ing.gtin,
        reason: `OFF has no nutriment data (kcal=${kcal100}, protein=${protein100})`,
      });
      continue;
    }
    if (off.product_name && !nameMatches(ing.item, off.product_name)) {
      flags.push({
        item: ing.item,
        gtin: ing.gtin,
        reason: `name mismatch — OFF says "${off.product_name}"`,
      });
      continue;
    }
    const grams = singleGramFigure(ing.amount);
    if (grams == null) {
      flags.push({
        item: ing.item,
        gtin: ing.gtin,
        reason: `cannot determine amount from "${ing.amount}" (need exactly one "Ng" figure)`,
      });
      continue;
    }

    const kcal = Math.round((kcal100 * grams) / 100);
    const protein = Math.round((protein100 * grams) / 100 * 10) / 10;
    const source = buildSourceString(ing.gtin, off, kcal100, protein100);
    const result = patchText(patched, ing, kcal, protein, source);
    if (!result.ok) {
      flags.push({ item: ing.item, gtin: ing.gtin, reason: "patch-text failed to locate block" });
      continue;
    }
    patched = result.text;
    filledCount++;
  }

  if (flags.length > 0) {
    console.error(`# ${flags.length} ingredient(s) flagged (not patched):`);
    for (const f of flags) {
      console.error(`#   - ${f.item} (${f.gtin}): ${f.reason}`);
    }
    console.error("");
  }

  if (write) {
    if (patched !== original) {
      writeFileSync(path, patched);
      console.error(`# wrote ${filledCount} ingredient(s) to ${path}`);
    } else {
      console.error("# no changes to write");
    }
  } else {
    if (patched !== original) {
      process.stdout.write(unifiedDiff(original, patched, path));
    } else {
      console.error("# no changes");
    }
  }

  process.exit(flags.length > 0 ? 1 : 0);
}

main();
