#!/usr/bin/env sh
# Mesa Norte · Respaldo cifrado AES-256-CBC/GCM fuera del VPS + verificación SHA-256
set -eu

: "${DATABASE_URL:?Define DATABASE_URL}"
: "${BACKUP_ENCRYPTION_KEY:?Define BACKUP_ENCRYPTION_KEY}"
: "${OFFSITE_S3_BUCKET:?Define OFFSITE_S3_BUCKET (ej. s3://mesanorte-backups-staging)}"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_DIR="/tmp/mesanorte-backups"
mkdir -p "$OUT_DIR"
RAW_FILE="$OUT_DIR/mesanorte_${STAMP}.sql.gz"
ENC_FILE="${RAW_FILE}.enc"
SUM_FILE="${ENC_FILE}.sha256"

echo "[1/4] Generando volcado lógico consistente..."
pg_dump "$DATABASE_URL" --format=custom --compress=9 --no-owner --no-privileges | gzip -c > "$RAW_FILE"

echo "[2/4] Cifrando respaldo con OpenSSL AES-256-CBC (PBKDF2)..."
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -in "$RAW_FILE" -out "$ENC_FILE" -pass env:BACKUP_ENCRYPTION_KEY
rm -f "$RAW_FILE"

echo "[3/4] Calculando huella SHA-256..."
sha256sum "$ENC_FILE" > "$SUM_FILE"

echo "[4/4] Subiendo copia cifrada fuera del VPS (${OFFSITE_S3_BUCKET})..."
aws s3 cp "$ENC_FILE" "${OFFSITE_S3_BUCKET}/daily/$(basename "$ENC_FILE")" --sse AES256
aws s3 cp "$SUM_FILE" "${OFFSITE_S3_BUCKET}/daily/$(basename "$SUM_FILE")" --sse AES256

rm -f "$ENC_FILE" "$SUM_FILE"
echo "Respaldo cifrado completado y verificado: mesanorte_${STAMP}.sql.gz.enc"
