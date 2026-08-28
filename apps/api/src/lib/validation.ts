import type { ZodTypeAny, z } from 'zod';
import { badRequest } from './errors.js';

/** Parse unknown input against a zod schema, throwing a 400 AppError with field paths on failure. */
export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw badRequest(
      'validation',
      'Request validation failed',
      result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return result.data;
}
