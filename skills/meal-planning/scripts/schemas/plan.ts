import { z } from "zod";

const DateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");

const PersonTargets = z.object({
  kcal: z.number().int().positive(),
  protein_g: z.number().positive(),
});

const Component = z.object({
  item: z.string().min(1),
  amount: z.string().min(1),
  kcal: z.number().nullable().optional(),
  protein_g: z.number().nullable().optional(),
  source: z.string().optional(),
});

const PersonMeal = z
  .object({
    kcal: z.number(),
    protein_g: z.number(),
    components: z.array(Component).min(1),
  })
  .nullable();

const InlineMeal = z.object({
  description: z.string().optional(),
  per_person: z.record(z.string().min(1), PersonMeal).optional(),
  components: z.array(Component).optional(),
});

const SlugMeal = z.object({
  slug: z.string().min(1),
});

const MealBlock = z.union([SlugMeal, InlineMeal]).nullable();

const Day = z.object({
  date: DateString,
  meals: z.record(z.string().min(1), MealBlock),
});

export const PlanSchema = z.object({
  targets: z.record(z.string().min(1), PersonTargets),
  period: z.object({
    start: DateString,
    end: DateString,
  }),
  days: z.array(Day).min(1),
  shopping: z
    .object({
      file: z.string().optional(),
      external_list_id: z.string().optional(),
      external_list_name: z.string().optional(),
    })
    .optional(),
});

export type Plan = z.infer<typeof PlanSchema>;
