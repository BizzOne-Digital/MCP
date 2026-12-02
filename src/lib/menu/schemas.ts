import { z } from "zod";

const optionGroupSchema = z.object({
  key: z.string().max(80).default(""),
  label: z.string().trim().min(1).max(120),
  minSelect: z.number().int().min(0).max(50),
  maxSelect: z.number().int().min(0).max(50),
  isRequired: z.boolean(),
  options: z
    .array(
      z.object({
        key: z.string().max(120).default(""),
        label: z.string().trim().min(1).max(160),
        priceModifier: z.number().min(-10000).max(10000),
        badge: z.string().max(40).default(""),
      })
    )
    .max(100),
});

export const itemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional(),
  price: z.number().min(0).max(100000),
  categoryId: z.string().min(1),
  image: z.string().trim().max(1000).optional(),
  isAvailable: z.boolean().optional(),
  optionGroups: z.array(optionGroupSchema).max(30).optional(),
});

export const itemPatchSchema = itemSchema.partial().extend({
  sortOrder: z.number().int().min(0).max(100000).optional(),
});
