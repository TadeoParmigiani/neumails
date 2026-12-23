import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';

/**
 * Genera una clave maestra nueva (32 bytes en base64).
 * - Con una ruta: escribe el archivo (permisos 600) y no pisa uno existente.
 * - Sin ruta: la imprime.
 */
const file = process.argv[2];
const key = randomBytes(32).toString('base64') + '\n';
if (!file) {
  process.stdout.write(key);
} else if (existsSync(file)) {
  console.error(`${file} ya existe: no se pisa (perderías el acceso a los tokens cifrados con esa clave).`);
  process.exitCode = 1;
} else {
  writeFileSync(file, key, { mode: 0o600 });
  console.log(`Clave maestra guardada en ${file}`);
}
