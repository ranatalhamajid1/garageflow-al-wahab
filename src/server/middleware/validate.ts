import type { ZodType } from 'zod';
import { AppError } from '../errors.js';

export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request payload.', {
      issues: result.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    });
  }
  return result.data;
}

export function parsePositiveInt(raw: string | string[] | undefined, label = 'id'): number {
  const str = Array.isArray(raw) ? raw[0] : raw;
  const num = Number(str);
  if (!str || !Number.isInteger(num) || num <= 0) {
    throw new AppError(400, 'INVALID_ID', `Invalid ${label}.`);
  }
  return num;
}
