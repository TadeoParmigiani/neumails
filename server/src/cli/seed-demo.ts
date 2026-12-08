import { loadConfig } from '../config.js';
import { createPool } from '../db.js';
import { migrate } from '../migrate.js';

/**
 * Solo para desarrollo: crea una cuenta de demostración con correos de ejemplo para un usuario,
 * para ver las pantallas sin tener todavía las credenciales de Google/Microsoft.
 * Uso: npm run seed-demo -- tu@email.com      (se borra desde "Mis cuentas" > Eliminar)
 */
const email = process.argv[2]?.toLowerCase();
if (!email) {
  console.error('Uso: npm run seed-demo -- <email de un usuario existente>');
  process.exit(1);
}
const config = loadConfig();
if (config.env === 'production') throw new Error('No se usa en producción.');
const db = createPool(config.databaseUrl);
await migrate(db);

const user = (await db.query('select id from users where lower(email) = $1', [email])).rows[0];
if (!user) {
  console.error(`No existe el usuario ${email}.`);
  process.exit(1);
}

// next_sync_at = infinity: el worker nunca intenta sincronizarla.
const { rows } = await db.query(
  `insert into mail_accounts (user_id, provider, email, display_name, status, last_sync_at, next_sync_at, connected_at)
   values ($1, 'google', 'demo@ejemplo.com', 'Cuenta de demostración', 'connected', now(), 'infinity', now() - interval '3 days')
   on conflict (user_id, provider, lower(email)) do update set updated_at = now()
   returning id`,
  [user.id],
);
const accountId = rows[0].id;

const samples: [string, string, string, string, number, boolean][] = [
  ['Soporte Atomik', 'soporte@atomik.com.ar', 'Error al facturar en el módulo de ventas', 'Hola, desde ayer no podemos emitir facturas tipo A. Adjunto captura del error…', 0.2, true],
  ['Laura Gómez', 'lgomez@bigware.com', 'Consulta por actualización de versión', 'Buenas tardes, queríamos saber cuándo está prevista la actualización…', 1.5, false],
  ['Martín Batistela', 'martin@batistela.com.ar', 'No sincroniza el stock', 'Tadeo, el stock de la sucursal 2 no se actualiza desde el viernes. Teléfono 341 555-1234…', 5, true],
  ['Customaker', 'info@customaker.com', 'Pedido de capacitación', 'Necesitaríamos una capacitación para dos usuarios nuevos de Customaker…', 9, false],
  ['Newsletter', 'novedades@proveedor.com', 'Novedades de diciembre', 'Te contamos las novedades del mes…', 20, false],
  ['Atomik Administración', 'admin@atomik.com.ar', 'RE: Error al facturar', 'Les reenvío el log que nos pidieron…', 26, true],
];
let i = 0;
for (const [name, from, subject, snippet, hoursAgo, attach] of samples) {
  await db.query(
    `insert into messages (account_id, user_id, provider_message_id, from_name, from_email, to_emails, subject, snippet,
                           received_at, has_attachments)
     values ($1, $2, $3, $4, $5, '{demo@ejemplo.com}', $6, $7, now() - make_interval(secs => $8::double precision), $9)
     on conflict do nothing`,
    [accountId, user.id, `demo-${++i}`, name, from, subject, snippet, hoursAgo * 3600, attach],
  );
}
console.log(`Cuenta demo@ejemplo.com creada para ${email} con ${samples.length} correos de ejemplo.`);
await db.end();
