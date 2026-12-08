import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

/**
 * Cifrado AES-256-GCM para los tokens OAuth (Fase 2).
 * La clave maestra vive en un archivo fuera de la base de datos y del repositorio.
 * Formato del texto cifrado: "v1.<iv>.<tag>.<datos>" (base64url).
 * `aad` liga el texto cifrado a su fila (p. ej. el id de la cuenta) para que no se pueda mover a otra.
 */
export class Sealer {
  private constructor(private readonly key: Buffer) {}

  static fromKey(key: Buffer): Sealer {
    if (key.length !== 32) throw new Error('La clave maestra debe tener 32 bytes.');
    return new Sealer(key);
  }

  static fromFile(file: string): Sealer {
    return Sealer.fromKey(Buffer.from(readFileSync(file, 'utf8').trim(), 'base64'));
  }

  seal(plaintext: string, aad: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(aad));
    const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return ['v1', iv, tag, data].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.');
  }

  open(sealed: string, aad: string): string {
    const [version, iv, tag, data] = sealed.split('.');
    if (version !== 'v1' || !iv || !tag || data === undefined) throw new Error('Texto cifrado inválido.');
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64url'));
    decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  }
}
