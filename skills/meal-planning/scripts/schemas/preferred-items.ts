import { z } from "zod";

export const PreferredItemSchema = z.object({
  item_category: z.string().min(1),
  description: z.string().min(1),
  brand: z.string(),
  size: z.string(),
  gtin: z.string(),
  product_code: z.string(),
  source: z.string(),
  notes: z.string(),
});

export type PreferredItem = z.infer<typeof PreferredItemSchema>;

export const PreferredItemsHeader = [
  "item_category",
  "description",
  "brand",
  "size",
  "gtin",
  "product_code",
  "source",
  "notes",
] as const;
