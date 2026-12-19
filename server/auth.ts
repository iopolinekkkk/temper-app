import { z } from 'zod'
import { argon2id } from 'argon2'
export class Failure extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message)
  }
}
export const credentials = z.object({
  login: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[^\s\p{C}]+$/u),
  password: z
    .string()
    .min(1)
    .max(256)
    .refine((s) => !s.includes('\0')),
})
export const name = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[^\p{C}]+$/u)
export const hashOptions = { type: argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const
