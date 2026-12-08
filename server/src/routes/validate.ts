import type { z } from 'zod';
import { badRequest } from '../errors.js';

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const first = r.error.issues[0];
    throw badRequest(first ? `${first.path.join('.') || 'datos'}: ${first.message}` : 'Datos inválidos.', 'invalid');
  }
  return r.data;
}
