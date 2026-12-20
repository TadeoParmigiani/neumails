// @node-rs/argon2 trae binarios ya compilados (Windows, macOS, Linux): no hace falta Visual Studio ni compilador.
import { hash, verify, type Algorithm } from '@node-rs/argon2';

const ARGON2ID = 2 as Algorithm; // Algorithm.Argon2id (es un const enum: no se puede importar como valor)

// Parámetros argon2id (OWASP: m=19 MiB, t=2, p=1 como mínimo; usamos algo más).
const OPTIONS = { algorithm: ARGON2ID, memoryCost: 64 * 1024, timeCost: 3, parallelism: 1 };

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(hashed: string, password: string): Promise<boolean> {
  try {
    return await verify(hashed, password);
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
