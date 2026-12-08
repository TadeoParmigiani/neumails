import argon2 from 'argon2';

// Parámetros argon2id (OWASP: m=19 MiB, t=2, p=1 como mínimo; usamos algo más).
const OPTIONS = { type: argon2.argon2id, memoryCost: 64 * 1024, timeCost: 3, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, OPTIONS);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;
/** Verificación de relleno para que "usuario inexistente" tarde lo mismo que "contraseña mala". */
export async function verifyDummy(password: string): Promise<void> {
  dummyHash ??= hashPassword('relleno-para-igualar-tiempos');
  await verifyPassword(await dummyHash, password);
}

export function passwordProblem(password: string, minLength: number): string | null {
  if (password.length < minLength) return `La contraseña debe tener al menos ${minLength} caracteres.`;
  if (password.length > 256) return 'La contraseña es demasiado larga.';
  return null;
}
