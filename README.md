# Organizador de correo

App web que lee (solo lectura) los correos de Gmail, Outlook y Microsoft 365 de cada usuario y los ordena en carpetas por cliente dentro de un dashboard. La casilla real nunca se modifica.

- `server/`: API (Fastify) y worker (cola de trabajos en PostgreSQL), TypeScript.
- `web/`: frontend React (Vite).
- `deploy/`: Caddy (HTTPS), servicios systemd y copias de seguridad cifradas.
- `docs/PLAN.md`: estado por fase, decisiones y pendientes. `docs/FASE0.md`: checklist de preparación.

## Desarrollo local

Guía paso a paso: **[docs/EJECUTAR-LOCAL.md](docs/EJECUTAR-LOCAL.md)**. Sin instalar nada: abrí el repositorio en **GitHub Codespaces** (Code → Codespaces); se prepara solo y se entra con `demo@demo.local` / `demo-demo-1234`.

Resumen, con Node 22.22+ (LTS) y PostgreSQL 16:

```bash
npm install
cp .env.example .env
npm run gen-key -w server -- dev-master.key
npm run migrate
npm run create-admin
npm run seed-demo -- tu@email.com   # opcional: correos de ejemplo
npm run dev          # API + worker + frontend → http://localhost:5173
```

## Tests

```bash
npm test             # usa TEST_DATABASE_URL (borra y recrea su esquema)
npm run typecheck
```

## Producción (resumen)

1. VPS con Node 22, PostgreSQL 16, Caddy y `age`. Usuario de sistema `organizador`.
2. `npm ci && npm run build` en `/opt/organizador`.
3. `/etc/organizador/env` (permisos 600) con las variables de `.env.example`, más
   `NODE_ENV=production`, `COOKIE_SECURE=true`, `TRUST_PROXY=true`,
   `APP_ORIGIN=https://<dominio>`, `WEB_DIST_DIR=/opt/organizador/web/dist`,
   `MASTER_KEY_FILE=/etc/organizador/master.key`, `BACKUP_AGE_RECIPIENT=age1…` y las credenciales
   `GOOGLE_CLIENT_ID/SECRET` y `MICROSOFT_CLIENT_ID/SECRET`.
4. Clave maestra: `npm run gen-key -w server -- /etc/organizador/master.key` (queda con permisos 600; dueño `organizador`). Guardar una copia fuera del servidor: sin ella no se pueden descifrar los tokens.
5. Instalar `deploy/*.service` en systemd y `deploy/Caddyfile` con el dominio real.
6. `npm run create-admin` una vez; las demás personas entran por invitación.
7. Cron diario de `deploy/backup.sh`.
