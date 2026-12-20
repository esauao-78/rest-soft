# Inventario Técnico Real · RESTIA (Auditoría Fase 33)

- **Commit auditado:** `ff79683` (`feat/restia-v2` / `origin/main`)
- **Fecha:** 2026-12-20
- **Metodología:** Inspección directa de archivos fuente, contratos, servicios NestJS, rutas Next.js, migraciones SQL y `package.json`. No se asumió ninguna funcionalidad por estar documentada.

---

## 1. Arquitectura y dependencias reales

| Capa | Tecnología real | Evidencia |
|---|---|---|
| **Monorepo** | `pnpm` workspaces (`packages/contracts`, `packages/db`, `apps/api`, `apps/web`, `apps/worker`, `apps/print-agent`) | `package.json`, `pnpm-workspace.yaml` |
| **Backend API** | NestJS + TypeScript (`apps/api/src/`), Vitest `3.1.3` + Supertest | `apps/api/src/app.module.ts`, `apps/api/package.json` |
| **Frontend Web** | Next.js `15.3.2` (App Router) + React + Tailwind CSS + Clerk middleware opcional | `apps/web/package.json`, `apps/web/src/middleware.ts` |
| **Persistencia en runtime** | `TenantStoreService` (JSON en disco `/app/apps/api/.data/mesa-norte-store.json` en volumen Docker `api-data`) | `apps/api/src/store/tenant-store.service.ts` |
| **Esquema SQL / Migraciones** | Migraciones `0014` a `0022` en `packages/db/migrations/` con políticas RLS por `organization_id` | **Nota:** `0001`–`0013` ya no están como carpetas separadas en `packages/db/migrations/`; solo existen `0014`–`0022`. |
| **Clientes DB/Caché instalados** | **`pg`, `ioredis`, `prisma`, `drizzle`, `resend`, `facturama`, `zernio` NO están instalados** en `package.json` | Verificación `package.json` de todos los paquetes |
| **Worker / Print Agent** | `apps/worker` (`outbox-dispatcher.test.ts`), `apps/print-agent` (`print-agent.test.ts`) | `apps/worker/src/`, `apps/print-agent/src/` |

---

## 2. Matriz real de módulos y fases (01–32)

| Área / Fase | Estado real | Archivos principales | Observaciones y brechas para V3 |
|---|---|---|---|
| **01–07 · POS, KDS, Caja, Impresión** | **Existente (completo)** | `orders.service.ts`, `kds.service.ts`, `cash.service.ts`, `printing.service.ts`, `/operacion/*` | Funcional y probado. Cualquier caída fiscal/IA/social debe seguir sin bloquear ventas. |
| **08 · Inventario y Recetas** | **Existente (completo)** | `inventory.service.ts`, `packages/contracts/src/inventory.ts`, `/administracion/inventario` | Incluye ingredientes con `% merma` ya integrada en `avgCostPerMajorUnitCents`, subrecetas sin ciclos, CPP, proveedores, compras con `De contado`/`A crédito` y eliminación/reversión. Falta póliza contable formal (V3 Fase 35). |
| **09 · Finanzas y Bancos** | **Existente (parcial vs contabilidad V3)** | `finance.service.ts` (`getOverview`, `createExpense`, `createArAp`, `settleArAp`, `transferInternal`, `importBankStatementCsv`, `exportReport`), `/administracion/finanzas` | Tiene P&L gerencial, flujo, cuentas bancarias, importación CSV y CxC/CxP básica. **NO** tiene catálogo de cuentas jerárquico, libro diario, mayor, partida doble, balanza ni cierres (V3 Fases 34–50). |
| **10 · CRM y Clientes** | **Existente (parcial vs V3)** | `crm.service.ts` (`upsertCustomer`, `importCustomersCsv`, `getCampaignAudience`, `applyLoyaltyEvent`, `createReservation`), `/operacion/clientes`, `/mi-club`, `/reservar` | Tiene clientes, puntos, tarjeta QR y reservas. **NO** tiene registro de consentimiento LFPDPPP por canal/finalidad, lista de exclusión/baja ni campañas de correo/WhatsApp masivas (V3 Fases 53–54). |
| **11 · Tienda y Reparto** | **Existente (completo)** | `commerce.service.ts`, `delivery-adapters.ts`, `/tienda`, `/carta-qr`, `/operacion/reparto` | Funcional con carrito detallado y tracking. |
| **12 · WhatsApp e IA** | **Existente (parcial vs V3)** | `ai-whatsapp.service.ts`, `llm-adapter.ts`, `/operacion/whatsapp-ia` | Tiene adaptadores Gemini/OpenAI/Anthropic/OpenRouter, Evolution API QR y 4 agentes internos. **NO** tiene campañas masivas, plantillas aprobadas, ventanas de servicio, estudio creativo ni publicación social (V3 Fases 54–56). |
| **13 · Pagos y CFDI 4.0** | **Parcial (Sandbox)** | `payments-cfdi.service.ts` (`stampIndividualCfdi`, `verifyPendingPacInvoice`, `cancelCfdi`, `substituteCfdi`, `previewGlobalCfdi`, `issueGlobalCfdi`, `lookupSelfInvoiceTicket`, `selfInvoiceByTicket`), `/administracion/pagos-cfdi`, `/facturar` | Contiene estructura de autofacturación por ticket token, factura global y timeout PAC. **Brechas críticas V3:** solo sandbox (`facturama_sandbox` / `sw_sapien_sandbox`), **sin** carga real de `.cer`/`.key`/contraseña CSD en UI/backend, **sin** libro de timbres por RFC/plan, **sin** importación XML/ZIP recibidos ni descarga SAT. |
| **14 · SaaS, Planes y Módulos** | **Existente (completo)** | `saas-billing.service.ts`, `packages/contracts/src/saas-billing.ts`, `/plataforma`, `/planes`, `/administracion/suscripcion` | Catálogo modular real de **30 módulos** (11 core + 19 V2) con dependencias, add-ons/excepciones (`SaasModuleEntitlement`) y bloqueo 403 en API. Listo para agregar los 14 permisos comerciales de V3. |
| **15 · Seguridad, Salud y Respaldos** | **Existente (simulado/local)** | `ops.service.ts`, `/plataforma/operaciones` | `/health/live`, `/health/ready`, respaldo cifrado, simulacro de restauración y rollback en memoria/disco. |
| **16 · Piloto** | **Existente** | `pilot.service.ts`, `/plataforma/piloto` | Flujo de piloto y prueba E2E de 10 pasos. |
| **17B · RH Base** | **Existente (completo)** | `hr.service.ts`, `/rh`, `0016` | Patrones (`HrEmployer`), Personas (`HrPerson`), Empleos (`HrEmployment`), PII AES-256-GCM, documentos con subida de archivo desde PC (≤4 MB) o enlace URL y eliminación auditada. |
| **18 · Reloj Checador** | **Existente (completo)** | `attendance.service.ts`, `/checador`, `0017` | PIN `scrypt`, bloqueo progresivo, QR dinámico 30s, modo offline deduplicado. |
| **19 · Horarios Laborales** | **Existente (completo)** | `hr-schedules.service.ts`, `0019` | Turnos nocturnos `22:00–06:00`, bloqueo de traslape entre sucursales, intercambios pendientes. |
| **20 · Incidencias y Vacaciones** | **Existente (completo)** | `hr-incidents.service.ts`, `0020` | Salida olvidada solo abre revisión, anti auto-aprobación, cancelación idempotente. |
| **21A/B/C · Prenómina, Propinas y Nómina MX** | **Existente (Sandbox)** | `hr-payroll.service.ts`, `0021` | Propinas deterministas al centavo, anticipos idempotentes, motor fiscal MX versionado (Sandbox), CFDI 1.2 sandbox con pre-consulta timeout, sustitución (1 UUID vigente), CSV dispersión, resumen SUA y conciliación de 1 gasto en Finanzas. |
| **22 · Portal del Empleado PWA** | **Existente (completo)** | `hr-portal.service.ts`, `/portal-empleado`, `HrPortalAdminTab.tsx`, `0022` | Step-Up OTP, bloqueo total en tablet compartida, aislamiento de recibos, logout limpio y entrega documental autorizada por baja laboral. |
| **23 · Agente RH WhatsApp** | **Ausente** | Solo clave `rh.whatsapp` en `saas-billing.ts` | Pendiente. |
| **24 · Talento e Inducción** | **Ausente** | Solo clave `rh.talento` en `saas-billing.ts` | Pendiente (cursos básicos existen dentro de Fase 22). |
| **25 · Checklists Operativos** | **Ausente** | Solo clave `operaciones.checklists` | Pendiente. |
| **26 · Activos e Higiene** | **Ausente** | Solo clave `operaciones.activos` | Base ideal para V3 Fases 40, 51 y 52 (cero migración de duplicados). |
| **27 · Compras Avanzadas** | **Ausente** | Solo clave `compras.avanzadas` | Pendiente (compras simples ya funcionan en `inventory.service.ts`). |
| **28A · Costeo y Rentabilidad** | **Existente (completo)** | `costing.service.ts`, `packages/contracts/src/costing.ts`, `/administracion/costeo`, `ProductEditorView.tsx`, `0018` | Escenarios Bajo/Base/Alto/Real, gastos fijos/variables/mixtos, desglose separado en tabla y en Detalles del producto, sincronización en vivo con recetas sin doble merma. Base directa para V3 Fase 46. |
| **28B · Ingeniería de Menú IA** | **Ausente** | Solo clave `menu.ia` | Pendiente. |
| **29 · Reputación y Reseñas** | **Ausente** | Solo clave `reputacion` | Pendiente. |
| **30 · Pantalla Pública y Quiosco** | **Ausente** | Solo claves `pantalla.pedidos`, `autoservicio` | Pendiente. |
| **31 · Motor de Automatizaciones** | **Ausente** | Solo clave `automatizaciones` | Pendiente. |

---

## 3. Diagnóstico de integraciones externas (Meta, Zernio, Facturama, Resend)

| Proveedor | Estado en código | Permisos / Tokens / Bloqueos reales |
|---|---|---|
| **Facturama Multiemisor** | **Simulado (`facturama_sandbox`)** | Sin SDK ni cliente HTTP real. No se encontraron credenciales reales. Falta UI de carga segura `.cer`/`.key`/contraseña y documentación de contrato/API vigente. |
| **Descarga SAT (Anexo 24 / CFDI recibidos)** | **Ausente** | Sin conector ni parser XML/ZIP. |
| **Resend Broadcasts (Correo masivo)** | **Ausente** | Paquete `resend` no instalado; sin subdominio promocional ni manejo de rebotes/bajas. |
| **WhatsApp (Evolution API / Cloud API)** | **Parcial (adaptador QR existente)** | Existe configuración en `ai-whatsapp.service.ts` para atención inbound. Sin módulo de campañas/plantillas aprobadas/ventanas de servicio. |
| **Zernio (Publicación social)** | **Ausente** | Sin referencias ni adaptador en el repositorio. |
| **Meta Graph API (FB/IG social)** | **Ausente / No verificable** | No existen referencias a `graph.facebook.com`, permisos de publicación (`pages_manage_posts`, `instagram_content_publish`) ni tokens sociales en el código. No se expusieron secretos. |

---

## 4. Diagrama de integración propuesto (RESTIA V3 sobre base actual)

```mermaid
flowchart LR
  subgraph CORE["Núcleo existente (01-28A)"]
    POS["POS / Caja / KDS"]
    INV["Inventario y Recetas"]
    COST["Costeo 28A"]
    HR["RH y Nómina MX 17B-22"]
    FIN["Finanzas Gerenciales"]
    CRM["CRM / Mi Club"]
    WA["WhatsApp / IA"]
  end

  subgraph V3A["Etapa I · Contabilidad y Fiscal"]
    ENT["Entidades Fiscales (RFC)<br/>reusa HrEmployer"]
    LEDGER["Motor Contable<br/>Pólizas / Diario / Mayor"]
    FAC["Facturama Multiemisor<br/>CSD / Timbres / Autofactura"]
    SAT["Anexo 24 / XML Recibidos"]
  end

  subgraph V3B["Etapa II · Equipos"]
    EQ["Equipos / QR / Mantenimiento"]
    ACT["Activos y Depreciación (40)"]
  end

  subgraph V3C["Etapa III · Marketing"]
    CONS["CRM Consentimiento (LFPDPPP)"]
    CAMP["Email (Resend) + WA Campañas"]
    STUDIO["Estudio Creativo IA"]
    PUB["Zernio / Meta Publicación"]
  end

  POS --> LEDGER
  POS --> FAC
  INV --> LEDGER
  COST --> LEDGER
  HR --> LEDGER
  HR --> FAC
  FIN --> LEDGER
  ENT --> LEDGER
  ENT --> FAC
  LEDGER --> SAT
  EQ <--> ACT
  ACT --> LEDGER
  CRM --> CONS
  CONS --> CAMP
  INV --> STUDIO
  STUDIO --> PUB
```
