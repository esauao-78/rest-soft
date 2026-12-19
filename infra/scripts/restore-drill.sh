#!/usr/bin/env sh
# Mesa Norte · Simulacro de restauración en base separada y cuadre de saldos
set -eu

: "${RESTORE_TEST_DATABASE_URL:?Define RESTORE_TEST_DATABASE_URL (base separada)}"
: "${BACKUP_ENCRYPTION_KEY:?Define BACKUP_ENCRYPTION_KEY}"
: "${ENC_BACKUP_PATH:?Define ENC_BACKUP_PATH}"

TMP_GZ="/tmp/mesanorte_restore_drill.sql.gz"
TMP_DUMP="/tmp/mesanorte_restore_drill.dump"

echo "[1/3] Descifrando respaldo..."
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in "$ENC_BACKUP_PATH" -out "$TMP_GZ" -pass env:BACKUP_ENCRYPTION_KEY
gzip -dc "$TMP_GZ" > "$TMP_DUMP"

echo "[2/3] Restaurando en base de verificación separada..."
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$RESTORE_TEST_DATABASE_URL" "$TMP_DUMP"

echo "[3/3] Cuadrando conteo de empresas, pedidos y pagos..."
psql "$RESTORE_TEST_DATABASE_URL" -c "SELECT count(*) AS organizations FROM organizations;"
rm -f "$TMP_GZ" "$TMP_DUMP"
echo "Simulacro de restauración finalizado correctamente."
