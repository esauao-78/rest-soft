# Guía de Despliegue Paso a Paso en EasyPanel · Mesa Norte (Fase 15)

Esta guía documenta el despliegue reproducible y seguro de **Mesa Norte** separando estrictamente **Desarrollo**, **Pruebas (Staging)** y **Producción**, con contenedores sin privilegios (`USER mesanorte`, UID 1001), red privada interna, copias cifradas fuera del VPS y procedimientos de recuperación.

> [!WARNING]
> **Riesgo de punto único de fallo (SPOF):** Un solo VPS puede interrumpir todo el servicio (caída de nodo, disco lleno o corte de red). Antes de operar múltiples restaurantes críticos en producción, planifica respaldo en almacenamiento externo (S3/R2), monitoreo externo independiente del VPS y ruta de migración a base de datos administrada o nodo secundario.

---

## 1. Separación de entornos

| Entorno | Proyecto EasyPanel | Dominios | Base de datos / Redis | Secretos |
|---|---|---|---|---|
| **Desarrollo** | Local (`docker-compose.yml`) | `localhost:3000` / `:4000` | Locales | `.env.development.example` |
| **Pruebas (Staging)** | `mesanorte-staging` | `pruebas.mesanorte.mx` / `api.pruebas.mesanorte.mx` | Instancia dedicada `mesanorte_staging` | `.env.staging.example` (sandbox) |
| **Producción** | `mesanorte-prod` | `app.mesanorte.mx` / `api.mesanorte.mx` | Instancia dedicada `mesanorte_prod` | `.env.production.example` (reales) |

Nunca reutilices `AUTH_TOKEN_SECRET`, `BACKUP_ENCRYPTION_KEY`, claves de Stripe/Mercado Pago ni bases de datos entre Pruebas y Producción.

---

## 2. Configuración paso a paso en EasyPanel

### Paso 1 · DNS y Dominios con HTTPS automático
1. En tu proveedor DNS (Cloudflare / Route53 / Namecheap) crea registros `A` apuntando a la IP del VPS:
   - `pruebas.mesanorte.mx` → IP del VPS de pruebas
   - `api.pruebas.mesanorte.mx` → IP del VPS de pruebas
2. En EasyPanel → Servicio → pestaña **Domains**:
   - Agrega el dominio correspondiente y activa **HTTPS (Let's Encrypt)** y redirección HTTP → HTTPS.
   - Verifica que `api.pruebas.mesanorte.mx` apunte al puerto interno `4000` y `pruebas.mesanorte.mx` al puerto `3000`.

### Paso 2 · Red privada interna (sin exponer Postgres ni Redis)
1. Crea los servicios `postgres` (`postgres:16-alpine`) y `redis` (`redis:7-alpine`) **sin asignar dominios ni puertos públicos**.
2. Usa únicamente nombres internos de red de EasyPanel (`mesanorte-staging_postgres:5432` y `mesanorte-staging_redis:6379`).
3. Configura persistencia mediante volúmenes dedicados:
   - `/var/lib/postgresql/data` (datos)
   - `/var/lib/postgresql/wal_archive` (archivos WAL para PITR)
   - `/data` en Redis (`--appendonly yes`)

### Paso 3 · Servicios de aplicación y límites de recursos
1. **API (`infra/docker/Dockerfile.api`)**
   - Límite sugerido en Staging: `1.0 vCPU` / `768 MB RAM`.
   - Comprobación de salud: `GET /api/v1/health/ready` cada 15 s (timeout 5 s).
   - Usuario sin privilegios: `mesanorte` (UID 1001) + `no-new-privileges:true`.
2. **Worker (`infra/docker/Dockerfile.worker`)**
   - Límite sugerido en Staging: `0.5 vCPU` / `384 MB RAM`.
   - Solo conectado a la red privada; procesa outbox con idempotencia y reintento seguro ante reinicios.
3. **Web (`infra/docker/Dockerfile.web`)**
   - Límite sugerido en Staging: `1.0 vCPU` / `768 MB RAM`.
   - Comprobación de salud: `GET /planes` cada 15 s.

### Paso 4 · Migraciones compatibles hacia atrás (Zero-Downtime)
1. Todas las migraciones en `packages/db/migrations/` siguen patrón **expand/contract** (solo columnas nullable o tablas nuevas antes de retirar columnas viejas).
2. Ejecuta migraciones como paso previo al cambio de versión (`prisma migrate deploy` o SQL idempotente) antes de conmutar el tráfico al nuevo contenedor.

---

## 3. Monitoreo externo y alertas sin datos personales (PII)

1. **Monitoreo externo (fuera del VPS):**
   - Configurar UptimeRobot / BetterStack / Cronitor monitoreando cada 60 s:
     - `https://api.pruebas.mesanorte.mx/api/v1/health/live` (disponibilidad del proceso)
     - `https://api.pruebas.mesanorte.mx/api/v1/health/ready` (dependencias: DB, Redis, Worker, Disco)
2. **Errores sin datos personales (PII scrubbing):**
   - El filtro global `ApiExceptionFilter` limpia automáticamente correos, teléfonos, RFCs y tokens antes de escribir cualquier traza de error (`[REDACTED_EMAIL]`, `[REDACTED_PHONE]`, `[REDACTED_RFC]`, `[REDACTED_TOKEN]`).
3. **Alertas operativas monitoreadas en `/plataforma/operaciones`:**
   - **Disco** (alerta preventiva > 75%, crítica > 85%)
   - **Colas Outbox** (eventos pendientes/fallidos o atraso > 60 s)
   - **Fallos de cobros / webhooks** (pagos rechazados o webhooks fallidos)
   - **Impresión térmica** (trabajos fallidos o agentes desconectados)

---

## 4. Objetivos de recuperación (RPO / RTO), PITR y copias cifradas

- **RPO objetivo (pérdida máxima de datos):** `≤ 15 minutos` (mediante archivado WAL / PITR).
- **RTO objetivo (tiempo máximo de recuperación):** `≤ 30 minutos` (restauración en base nueva + verificación de saldos + cambio de cadena de conexión).
- **Copias cifradas fuera del VPS:**
  - Ejecutar `infra/scripts/backup-encrypted.sh` diariamente (y antes de cada despliegue) hacia bucket S3 / Cloudflare R2 con cifrado AES-256 + verificación SHA-256.
- **Simulacro de restauración en base separada:**
  - Ejecutar `infra/scripts/restore-drill.sh` (o el botón **Ejecutar simulacro de restauración** en `/plataforma/operaciones`) y confirmar cuadre exacto de empresas, pedidos y saldos de caja (`0` diferencias).
- **Reversión de despliegue (Rollback):**
  - Mantener el tag/digest inmutable de la imagen anterior y ejecutar `infra/scripts/rollback-release.sh` (o desde `/plataforma/operaciones`) validando `/api/v1/health/ready`.
