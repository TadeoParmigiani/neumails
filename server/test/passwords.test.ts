import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/security/passwords.js';

describe('contraseñas (argon2id)', () => {
  it('genera hashes argon2id con los parámetros elegidos', async () => {
    const h = await hashPassword('una-clave-bien-larga');
    expect(h).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
    expect(await verifyPassword(h, 'una-clave-bien-larga')).toBe(true);
    expect(await verifyPassword(h, 'otra')).toBe(false);
  });

  it('verifica hashes creados con la librería anterior (formato PHC estándar)', async () => {
    const viejo = '$argon2id$v=19$m=65536,t=3,p=1$WSmXfKCPjzlJlWGAt6RQAA$p1fvS0RCRsl7pdkG8HMr9fQGmeLdJ4oOpelQwp81vTU';
    expect(await verifyPassword(viejo, 'clave-admin-larga')).toBe(true);
  });

  it('un hash inválido no rompe: devuelve false', async () => {
    expect(await verifyPassword('basura', 'x')).toBe(false);
  });
});
