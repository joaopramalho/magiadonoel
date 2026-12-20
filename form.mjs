import { z } from 'zod'
import { nameSchema, emailSchema } from './services.ts'

export const line = z
  .string()
  .trim()
  .max(110)
  .refine((v) => !v || (/\p{L}/u.test(v) && !/[\p{C}{}\\\[\]<>]/u.test(v)))
  .default('')
export const form = z.object({
  recipient: z.string().min(1).max(50),
  name: nameSchema,
  say: line,
  age: z.number().int().min(0).max(17),
  achievement: line,
  custom: line,
  wish: line,
  adult: nameSchema,
  email: emailSchema.max(110),
  auth: z.literal(true),
  terms: z.literal(true),
})
