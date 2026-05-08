import { z } from "zod";

const PersonMacros = z.object({
  kcal: z.number(),
  protein_g: z.number(),
});

const Ingredient = z.object({
  item: z.string().min(1),
  amount: z.string().min(1),
  kcal: z.number().nullable().optional(),
  protein_g: z.number().nullable().optional(),
  source: z.string().optional(),
  gtin: z.string().optional(),
});

const ServedWithEntry = z.object({
  component: z.string().min(1),
  amount: z.string().min(1),
});

export const RecipeSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  cook_time_min: z.number().int().positive(),
  category: z.string().min(1),
  source_url: z.string().url().optional(),
  source_note: z.string().optional(),
  batch_size: z.string().optional(),
  batch_note: z.string().optional(),
  ingredients: z.array(Ingredient).min(1),
  served_with: z.record(z.string().min(1), z.array(ServedWithEntry)).optional(),
  macros: z.record(z.string().min(1), PersonMacros),
  instructions: z.array(z.string().min(1)).min(1),
});

export type Recipe = z.infer<typeof RecipeSchema>;
