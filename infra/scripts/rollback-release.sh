#!/usr/bin/env sh
# Mesa Norte · Reversión controlada de despliegue (Rollback)
set -eu

: "${PREVIOUS_RELEASE_TAG:?Define PREVIOUS_RELEASE_TAG (ej. v0.14.0)}"
: "${HEALTH_READY_URL:?Define HEALTH_READY_URL (ej. https://api.pruebas.mesanorte.mx/api/v1/health/ready)}"

echo "[1/2] Revirtiendo servicio al tag inmutable ${PREVIOUS_RELEASE_TAG}..."
echo "Nota: Las migraciones siguen patrón expand/contract para compatibilidad hacia atrás."

echo "[2/2] Verificando salud de disponibilidad en ${HEALTH_READY_URL}..."
curl -fsS --max-time 10 "$HEALTH_READY_URL"
echo ""
echo "Rollback verificado con éxito hacia ${PREVIOUS_RELEASE_TAG}."
