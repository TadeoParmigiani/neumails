import { randomBytes } from 'node:crypto';

// Imprime una clave maestra nueva (32 bytes en base64). Guardarla en un archivo con permisos 600.
process.stdout.write(randomBytes(32).toString('base64') + '\n');
