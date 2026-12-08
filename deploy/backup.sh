#!/usr/bin/env bash
# Copia de seguridad cifrada de PostgreSQL con age (https://age-encryption.org).
# En el servidor solo está la clave PÚBLICA; la privada se guarda fuera (p. ej. en tu gestor de contraseñas).
# Restaurar: age -d -i clave-privada.txt backup.sql.gz.age | gunzip | psql "$DATABASE_URL"
# Programar con cron, p. ej.: 15 3 * * * /opt/organizador/deploy/backup.sh
set -euo pipefail
source /etc/organizador/env
DEST=${BACKUP_DIR:-/var/backups/organizador}
mkdir -p "$DEST"
FILE="$DEST/organizador-$(date +%Y%m%d-%H%M).sql.gz.age"
pg_dump --no-owner "$DATABASE_URL" | gzip | age -r "$BACKUP_AGE_RECIPIENT" -o "$FILE"
# Conserva 14 días. Copiar además a otro lugar (otro proveedor u objeto S3) para que sobreviva al VPS.
find "$DEST" -name 'organizador-*.age' -mtime +14 -delete
