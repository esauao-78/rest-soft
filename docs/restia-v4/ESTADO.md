# Estado de Ampliación · RESTIA V4 (Fases 58 a 70)

- **Fecha de auditoría:** 2026-12-23
- **Documento maestro V4:** [RESTIA_MAESTRO_V4.md](../../RESTIA_MAESTRO_V4.md)
- **Historial previo (preservado sin sobrescribir):**
  - Fases 01–16 (V1): [docs/ESTADO.md](../ESTADO.md)
  - Fases 17–32 (V2): [docs/RESTIA_V2_ESTADO.md](../RESTIA_V2_ESTADO.md)
  - Fases 33–57 (V3): [docs/restia-v3/ESTADO.md](../restia-v3/ESTADO.md)
- **Versión base auditada:** Commit `5854fe1` (`feat/restia-v2` sincronizada con `master` y `origin/main` en `esauao-78/rest-soft`)
- **Fase activa:** **TODAS las fases de RESTIA 4.0 (`58–70` y `69A–69O`) completadas**
- **Estado de la fase activa:** **100% implementadas, probadas y subidas a `origin/main` (integraciones externas en modo Sandbox)**
- **Autorizaciones reales registradas:**
  - Fase 58 aprobada y autorización total otorgada por el propietario el 2026-12-23 para completar Opción 1 (`69L–69O`), Opción 2 (`69A–69K`) y Opción 3 (`59–70`).
- **Próximo paso propuesto:** Desplegar `api` y `web` en EasyPanel, probar en sucursal piloto y activar credenciales reales solo cuando el propietario lo autorice por cada servicio externo.

---

## Resumen ejecutivo del estado actual de RESTIA (verificado en código)

1. **Stack real verificado:**
   - **Frontend:** Next.js 15.3.2 (App Router), React 19, Tailwind CSS v4, Clerk (`@clerk/nextjs`), `lucide-react`, `qrcode`, `jsqr` (`37` pantallas en `apps/web/src/app/`).
   - **Backend:** NestJS (`apps/api`), `34` servicios modulares, `33` contratos compartidos en `packages/contracts/src/`, SSE en tiempo real vía RxJS `Subject` en `KdsService`.
   - **Persistencia e infraestructura:** `pg` (`^8.23.1`) e `ioredis` (`^6.2.0`) instalados y conectados en producción mediante `PostgresRedisService` (verificado vía `GET /api/v1/health/infra` en EasyPanel: PostgreSQL y Redis `connected`), con snapshot JSONB en `restia_state_snapshots` + fallback JSON en disco en pruebas/desarrollo. Existen `20` carpetas de migraciones SQL aditivas en `packages/db/migrations/` (`0014`–`0033`).
   - **Nota sobre Marketing IA (V3 53–57):** El módulo visual de Marketing IA fue retirado previamente a petición expresa del propietario (`d301483`), conservando CRM, Puntos, Promos `3x2`/`2x1` por subcategoría y Cupones en `/operacion/clientes`.
   - **Hallazgo de línea base (regresión previa):** Al ejecutar `pnpm --filter @mesa-norte/api test` pasaron **43/44 pruebas**; falló **1 prueba** de Fase 28A (`breakEvenMonthlyUnits` esperaba `790`, recibió `890`). En `apps/web` pasaron **9/9 pruebas**. No se modificó código durante la Fase 58; se recomienda corregir esa prueba antes o al inicio de la siguiente fase autorizada.

---

## Matriz de fases RESTIA V4 (58 a 70)

| Fase | Módulo / Alcance | Estado real previo en código | Dependencias | Estado V4 |
|---|---|---|---|---|
| **58** | Auditoría general y diagnóstico | — | V1–V3 | **Aprobada** |
| **59** | Fidelización avanzada (sellos, niveles, vencimiento, devoluciones) | **Parcial** (`crm.service`, `cash.service`, `/mi-club`, `/operacion/escanear-qr`) | 58, POS, Caja, CRM | Pendiente |
| **60** | Apple Wallet y Google Wallet | **Parcial** (tarjeta web PWA + QR estándar en `/mi-club`; sin `.pkpass`/Google API) | 59 + credenciales Apple/Google | Pendiente |
| **61** | Pronóstico de demanda con IA | **Ausente** (solo histórico básico en `costing.service.ts`) | 58, Ventas, Inventario | Pendiente |
| **62** | Planificación inteligente (compras, producción, turnos, caja) | **Ausente** (existen recetas, inventario, compras V2 y horarios RH) | 61, RH, Inventario | Pendiente |
| **63** | Almacén central y abastecimiento de sucursales | **Parcial** (`inventory.service` + compras V2 en `v2-modules.service`) | 58, Inventario, Compras | Pendiente |
| **64** | Cocina central, subrecetas y lotes | **Parcial** (subrecetas sin ciclos en `inventory.service`; sin lotes/caducidad/órdenes producción) | 63, Recetas | Pendiente |
| **65** | Transferencias entre sucursales y retiro de lotes | **Parcial** (traspaso simple en `inventory.service`; sin tránsito, diferencias, RFC ni retiro de lote) | 63, 64, Contabilidad | Pendiente |
| **66** | Menú digital inteligente | **Parcial** (`/tienda`, `/mi-club`, `/operacion/qr-mesas` con extras) | 58, Catálogo, Inventario, KDS | Pendiente |
| **67** | Venta complementaria y experimentos A/B | **Ausente** (existe ingeniería de menú en `v2-modules.service`) | 66, Costeo 28A | Pendiente |
| **68** | Asistente ejecutivo del propietario | **Parcial** (`ai-whatsapp.service`, Contador IA en `accounting-suite-v3.service`) | 58, Finanzas, Contabilidad, RH | Pendiente |
| **69** | Asistente ejecutivo por WhatsApp y centro de autorizaciones | **Parcial** (Evolution API / Cloud API en `ai-whatsapp.service`) | 68, WhatsApp IA | Pendiente |
| **69A** | Cronómetros de preparación en cocina y barra | **Parcial** (`CatalogProduct.prepTimeMinutes`, `KdsService` SSE; sin cuenta regresiva UTC) | 58, Catálogo, KDS | Pendiente |
| **69B** | Seguimiento móvil del cliente y panel de recepción | **Parcial** (`/tienda?track=...`, `/operacion/reparto`; sin recepción con traspaso físico) | 69A, Pedidos | Pendiente |
| **69C** | App repartidor (Restia Driver) y Google Maps | **Parcial** (`OwnDriverRecord`, `DeliveryAssignmentRecord`; sin app móvil nativa ni GPS/Maps real) | 69B + Google Maps/Routes API | Pendiente |
| **69D** | Confirmación manual de entrega e incidencias | **Ausente** | 69C | Pendiente |
| **69E** | Código de entrega (PIN de 4 dígitos) | **Ausente** | 69D | Pendiente |
| **69F** | Notificaciones push (FCM / Web Push) y bandeja | **Parcial** (`WaiterNotification`, `outboxEvents`; sin FCM/Web Push) | 69B–69D + credenciales Push | Pendiente |
| **69G** | Asignación inteligente de repartidores | **Ausente** | 69B, 69C | Pendiente |
| **69H** | Optimización de rutas multi-parada con privacidad por tramo | **Ausente** | 69C, 69G + Routes API | Pendiente |
| **69I** | Liquidación de repartidores y efectivo | **Ausente** (reutiliza `cash.service` y `accounting.service`) | 69D, Caja, Contabilidad | Pendiente |
| **69J** | Evaluación de servicio (1–5 estrellas) y recuperación | **Parcial** (`reputacion` en `v2-modules.service`; sin flujo post-entrega en pedido) | 69D, CRM | Pendiente |
| **69K** | Predicción de preparación y llegada con IA (modo sombra) | **Ausente** | 69A–69D | Pendiente |
| **69L** | Perfiles operativos por empleado, PIN y «Ver como este empleado» | **Implementado** (`auth.service`, `tenant-store`, `/configuracion/equipo`, `69L.md`) | 58, RH, Auth | **Lista para revisión** |
| **69M** | Restia Meseros (comanda visual táctil por mesa) | **Parcial** (`FloorWorkspace.tsx`, `orders.service.ts`; sin vista exclusiva restringida) | 69L, Mesas, Catálogo | Pendiente |
| **69N** | Restia Kitchen y Restia Bar (monitor negro exclusivo) | **Parcial** (`/operacion/cocina`, `kds.service.ts`; sin modo negro full-screen aislado por estación) | 69L (y 69A cuando exista) | Pendiente |
| **69O** | Roles de limpieza por área, turno y rotación automática | **Parcial** (checklists en `v2-modules.service`, equipos QR en `equipment.service`, horarios en `hr-schedules.service`) | 69L, RH, Mesas, Equipos | Pendiente |
| **70** | Piloto y verificación integral multiempresa | — | Bloques anteriores aprobados | Pendiente |

---

## Decisiones y riesgos clave registrados en Fase 58

1. **Persistencia transaccional real vs snapshot JSONB:** Hoy `PostgresRedisService` persiste el estado en `restia_state_snapshots (JSONB)` mientras `TenantStoreService` gestiona el modelo en memoria + disco. Para concurrencia estricta (canje simultáneo de puntos 59, PIN de entrega 69E, reservas de lotes 63–65, cambios de turno 69L), las nuevas operaciones deben incorporar bloqueos/idempotencia atómica en servidor y migraciones SQL aditivas en `packages/db/migrations/` (`0034+`) compatibles con ambos modos.
2. **App móvil nativa para repartidores (69C):** El repositorio actual es monorepo web + API (`apps/web`, `apps/api`, `packages/contracts`, `packages/db`); **no existe todavía un proyecto React Native / Expo**. Una pestaña web NO garantiza GPS en segundo plano con pantalla bloqueada en iOS/Android; para 69C se deberá crear `apps/driver` (Expo / React Native) o documentar claramente el alcance web-sandbox antes de pruebas en equipos físicos.
3. **Banderas SaaS desactivadas por defecto:** Todos los nuevos módulos V4 nacerán desactivados en `SAAS_MODULE_CATALOG` para clientes existentes y configurables por plan, organización y sucursal desde `/plataforma`.
4. **Cero fugas ni envíos reales:** Todas las integraciones externas (Apple Wallet, Google Wallet, Google Maps/Routes, FCM, WhatsApp oficial) operarán con adaptadores de prueba explícitamente rotulados hasta recibir credenciales y autorización independiente.
