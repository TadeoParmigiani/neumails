#!/usr/bin/env bash
# Prepara el entorno de desarrollo (Codespaces / Dev Container). Se puede volver a correr sin problema.
set -euo pipefail
cd "$(dirname "$0")/.."

npm install

[ -f .env ] || cp .env.example .env

# En Codespaces la app se ve en https://<codespace>-5173.<dominio>: ese es el origen permitido.
if [ -n "${CODESPACE_NAME:-}" ]; then
  origin="https://${CODESPACE_NAME}-5173.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}"
  sed -i "s#^APP_ORIGIN=.*#APP_ORIGIN=${origin}#; s#^COOKIE_SECURE=.*#COOKIE_SECURE=true#" .env
  echo "APP_ORIGIN=${origin}"
fi

[ -f server/dev-master.key ] || npm run gen-key -w server -- dev-master.key

# Espera a que PostgreSQL acepte conexiones y aplica las migraciones.
for i in $(seq 1 30); do
  if npm run migrate --silent >/dev/null 2>&1; then break; fi
  echo "Esperando a PostgreSQL… ($i)"; sleep 2
done
npm run migrate --silent

# Usuario de prueba y correos de ejemplo (solo desarrollo; se pueden borrar desde la app).
ADMIN_EMAIL=demo@demo.local ADMIN_NAME="Usuario Demo" ADMIN_PASSWORD=demo-demo-1234 \
  npm run create-admin --silent || true
npm run seed-demo --silent -- demo@demo.local || true

echo
echo "Listo. Entrá con demo@demo.local / demo-demo-1234"
