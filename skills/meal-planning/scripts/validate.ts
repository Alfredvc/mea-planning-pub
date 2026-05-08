#!/usr/bin/env tsx
/**
 * validate: schema-check meal-planner data files in the workspace.
 *
 * Modes:
 *   tsx validate.ts <path>...           Validate each file on disk.
 *   tsx validate.ts --all                Glob every in-scope file and validate.
 *   tsx validate.ts --stdin <path>      Read content from stdin, validate as <path>.
 *   tsx validate.ts --claude-hook       Read Claude Code PreToolUse JSON from stdin,
 *                                       reconstruct proposed content for Write/Edit/
 *                                       MultiEdit, validate, emit hook-output JSON.
 *
 * Workspace root is the current working directory. In-scope paths:
 *   - current_plan.yaml
 *   - recipes/<slug>.yaml
 *   - preferred_items.csv
 *   - shopping_lists/YYYY-MM-DD.md
 *
 * Exit codes: 0 = OK, 1 = validation failure (or hook deny), 2 = internal error.
 */
import { readFileSync, existsSync, globSync } from "node:fs";
import { join, relative, resolve, basename } from "node:path";
import yaml from "js-yaml";
import { ZodError, type ZodSchema } from "zod";
import { PlanSchema } from "./schemas/plan.js";
import { RecipeSchema } from "./schemas/recipe.js";
import { PreferredItemSchema, PreferredItemsHeader } from "./schemas/preferred-items.js";
import { validateShoppingListContent } from "./schemas/shopping-list.js";

const WORKSPACE_ROOT = process.cwd();

type FileKind = "plan" | "recipe" | "preferred-items" | "shopping-list" | null;

function classify(relPath: string): FileKind {
  if (relPath === "current_plan.yaml") return "plan";
  if (/^recipes\/[^/]+\.yaml$/.test(relPath)) return "recipe";
  if (relPath === "preferred_items.csv") return "preferred-items";
  if (/^shopping_lists\/[^/]+\.md$/.test(relPath)) return "shopping-list";
  return null;
}

function toWorkspaceRel(path: string): string {
  const abs = path.startsWith("/") ? resolve(path) : resolve(WORKSPACE_ROOT, path);
  const rel = relative(WORKSPACE_ROOT, abs);
  return rel.split("\\").join("/");
}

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
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || (r.length === 1 && r[0] !== ""));
}

function formatZodError(err: ZodError, filePath: string): string[] {
  return err.issues.map((issue) => {
    const path = issue.path.length ? issue.path.join(".") : "(root)";
    return `${filePath}: ${path}: ${issue.message}`;
  });
}

function validateYaml(
  relPath: string,
  content: string,
  schema: ZodSchema,
): string[] {
  let parsed: unknown;
  try {
    parsed = yaml.load(content);
  } catch (e) {
    return [`${relPath}: YAML parse error: ${(e as Error).message}`];
  }
  const result = schema.safeParse(parsed);
  return result.success ? [] : formatZodError(result.error, relPath);
}

function validatePreferredItems(relPath: string, content: string): string[] {
  const rows = parseCsv(content);
  if (rows.length === 0) return [`${relPath}: empty CSV`];
  const header = rows[0]!;
  if (header.length !== PreferredItemsHeader.length) {
    return [
      `${relPath}: header has ${header.length} columns, expected ${PreferredItemsHeader.length}`,
    ];
  }
  for (let i = 0; i < PreferredItemsHeader.length; i++) {
    if (header[i] !== PreferredItemsHeader[i]) {
      return [
        `${relPath}: header[${i}] is "${header[i]}", expected "${PreferredItemsHeader[i]}"`,
      ];
    }
  }
  const errors: string[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]!;
    if (row.length !== PreferredItemsHeader.length) {
      errors.push(
        `${relPath}:row ${r + 1}: got ${row.length} columns, expected ${PreferredItemsHeader.length}`,
      );
      continue;
    }
    const obj = Object.fromEntries(
      PreferredItemsHeader.map((k, idx) => [k, row[idx]!]),
    );
    const res = PreferredItemSchema.safeParse(obj);
    if (!res.success) {
      for (const issue of res.error.issues) {
        const path = issue.path.length ? issue.path.join(".") : "(root)";
        errors.push(`${relPath}:row ${r + 1}: ${path}: ${issue.message}`);
      }
    }
  }
  return errors;
}

function validateShoppingList(relPath: string, content: string): string[] {
  const filename = basename(relPath);
  return validateShoppingListContent(filename, content).map(
    (e) => `${relPath}: ${e}`,
  );
}

function validateContent(relPath: string, content: string): string[] {
  const kind = classify(relPath);
  if (kind === null) {
    return [`${relPath}: not a recognized in-scope file (skipping)`];
  }
  switch (kind) {
    case "plan":
      return validateYaml(relPath, content, PlanSchema);
    case "recipe":
      return validateYaml(relPath, content, RecipeSchema);
    case "preferred-items":
      return validatePreferredItems(relPath, content);
    case "shopping-list":
      return validateShoppingList(relPath, content);
  }
}

function isInScope(relPath: string): boolean {
  return classify(relPath) !== null;
}

function validateFile(path: string): string[] {
  const relPath = toWorkspaceRel(path);
  if (!isInScope(relPath)) {
    return [];
  }
  const abs = resolve(path);
  if (!existsSync(abs)) {
    return [`${relPath}: file not found`];
  }
  const content = readFileSync(abs, "utf8");
  return validateContent(relPath, content);
}

function allInScopePaths(): string[] {
  const patterns = [
    "current_plan.yaml",
    "recipes/*.yaml",
    "preferred_items.csv",
    "shopping_lists/*.md",
  ];
  const out: string[] = [];
  for (const pat of patterns) {
    const matches = globSync(pat, { cwd: WORKSPACE_ROOT });
    for (const m of matches) {
      out.push(join(WORKSPACE_ROOT, m));
    }
  }
  return out;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function applyEdit(
  original: string,
  oldStr: string,
  newStr: string,
  replaceAll: boolean,
): string {
  if (replaceAll) return original.split(oldStr).join(newStr);
  const idx = original.indexOf(oldStr);
  if (idx < 0) return original;
  return original.slice(0, idx) + newStr + original.slice(idx + oldStr.length);
}

type ClaudeHookInput = {
  tool_name?: string;
  tool_input?: {
    file_path?: string;
    content?: string;
    old_string?: string;
    new_string?: string;
    replace_all?: boolean;
    edits?: Array<{ old_string: string; new_string: string; replace_all?: boolean }>;
  };
};

function emitHookDeny(reason: string): void {
  const out = {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reason,
    },
  };
  process.stdout.write(JSON.stringify(out));
}

async function runClaudeHook(): Promise<number> {
  let input: ClaudeHookInput;
  try {
    const raw = await readStdin();
    input = JSON.parse(raw);
  } catch (e) {
    process.stderr.write(`validate: could not parse hook JSON: ${(e as Error).message}\n`);
    return 2;
  }

  const tool = input.tool_name;
  const ti = input.tool_input ?? {};
  const filePath = ti.file_path;
  if (!filePath) return 0;

  const relPath = toWorkspaceRel(filePath);
  if (!isInScope(relPath)) return 0;

  let proposed: string;
  try {
    if (tool === "Write") {
      proposed = ti.content ?? "";
    } else if (tool === "Edit") {
      const current = existsSync(filePath) ? readFileSync(filePath, "utf8") : "";
      proposed = applyEdit(
        current,
        ti.old_string ?? "",
        ti.new_string ?? "",
        ti.replace_all ?? false,
      );
    } else if (tool === "MultiEdit") {
      let current = existsSync(filePath) ? readFileSync(filePath, "utf8") : "";
      for (const edit of ti.edits ?? []) {
        current = applyEdit(
          current,
          edit.old_string,
          edit.new_string,
          edit.replace_all ?? false,
        );
      }
      proposed = current;
    } else {
      return 0;
    }
  } catch (e) {
    process.stderr.write(`validate: hook setup error: ${(e as Error).message}\n`);
    return 2;
  }

  const errors = validateContent(relPath, proposed);
  if (errors.length === 0) return 0;

  const reason = `Schema validation failed for ${relPath}:\n  ${errors.join("\n  ")}`;
  emitHookDeny(reason);
  return 0;
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);

  if (args.includes("--claude-hook")) {
    return runClaudeHook();
  }

  if (args[0] === "--stdin") {
    const pathArg = args[1];
    if (!pathArg) {
      process.stderr.write("validate: --stdin requires a path argument\n");
      return 2;
    }
    const relPath = toWorkspaceRel(pathArg);
    if (!isInScope(relPath)) {
      return 0;
    }
    const content = await readStdin();
    const errors = validateContent(relPath, content);
    if (errors.length > 0) {
      process.stderr.write(errors.join("\n") + "\n");
      return 1;
    }
    return 0;
  }

  const paths = args.includes("--all")
    ? allInScopePaths()
    : args.filter((a) => !a.startsWith("--"));

  if (paths.length === 0) {
    process.stderr.write(
      "validate: no paths given. Use --all or pass file paths.\n",
    );
    return 2;
  }

  const allErrors: string[] = [];
  for (const p of paths) {
    allErrors.push(...validateFile(p));
  }

  if (allErrors.length > 0) {
    process.stderr.write(allErrors.join("\n") + "\n");
    return 1;
  }
  process.stdout.write(`validate: OK (${paths.length} files)\n`);
  return 0;
}

main().then((code) => process.exit(code));
