import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { loadConfig } from '../config.js';
import { createPool } from '../db.js';
import { migrate } from '../migrate.js';
import { hashPassword, passwordProblem } from '../security/passwords.js';

// Crea el primer Administrador. Los demás usuarios entran solo por invitación desde el panel.
const config = loadConfig();
const db = createPool(config.databaseUrl);
await migrate(db);

// Lee línea por línea (funciona tanto en una terminal como con la entrada redirigida).
const rl = createInterface({ input: stdin });
const lines = rl[Symbol.asyncIterator]();
async function ask(prompt: string): Promise<string> {
  stdout.write(prompt);
  const r = await lines.next();
  return r.done ? '' : r.value;
}
const email = (await ask('Email: ')).trim().toLowerCase();
const name = (await ask('Nombre: ')).trim();
const password = process.env.ADMIN_PASSWORD ?? (await ask('Contraseña (mín. 12, se ve al escribir): '));
rl.close();

const problem = passwordProblem(password, config.security.minPasswordLength);
if (!email.includes('@') || !name || problem) {
  console.error(problem ?? 'Email o nombre inválido.');
  process.exit(1);
}
try {
  await db.query(`insert into users (email, name, role, password_hash) values ($1, $2, 'admin', $3)`, [
    email,
    name,
    await hashPassword(password),
  ]);
  console.log(`Administrador ${email} creado.`);
} catch (err) {
  console.error('No se pudo crear (¿ya existe ese email?):', (err as Error).message);
  process.exitCode = 1;
} finally {
  await db.end();
}
