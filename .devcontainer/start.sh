#!/usr/bin/env bash
# Arranca API, worker y frontend. Si el Codespace cambió de nombre, corrige el origen permitido.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -n "${CODESPACE_NAME:-}" ] && [ -f .env ]; then
  origin="https://${CODESPACE_NAME}-5173.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}"
  sed -i "s#^APP_ORIGIN=.*#APP_ORIGIN=${origin}#" .env
fi
echo "La app se abre en el puerto 5173 (pestaña PORTS). Usuario: demo@demo.local / demo-demo-1234"
exec npm run dev
