import { z } from "zod";

export const ShoppingListFilenameSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}\.md$/, "filename must be YYYY-MM-DD.md");

export function validateShoppingListContent(
  filename: string,
  content: string,
): string[] {
  const errors: string[] = [];

  const dateMatch = filename.match(/^(\d{4}-\d{2}-\d{2})\.md$/);
  if (!dateMatch) {
    errors.push(`filename must be YYYY-MM-DD.md, got ${filename}`);
    return errors;
  }
  const expectedDate = dateMatch[1];

  const firstHeading = content
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0);

  if (!firstHeading) {
    errors.push("file is empty");
    return errors;
  }

  const headingRe = /^#\s+Shopping List\s+[—-]\s+(\d{4}-\d{2}-\d{2})\s*$/;
  const m = firstHeading.match(headingRe);
  if (!m) {
    errors.push(
      `first non-blank line must match "# Shopping List — YYYY-MM-DD", got: ${firstHeading}`,
    );
    return errors;
  }
  if (m[1] !== expectedDate) {
    errors.push(
      `heading date ${m[1]} does not match filename date ${expectedDate}`,
    );
  }
  return errors;
}
