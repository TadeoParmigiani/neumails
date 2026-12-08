import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Token aleatorio de 256 bits, apto para URL. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** En la base solo se guarda el hash del token, nunca el token. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
