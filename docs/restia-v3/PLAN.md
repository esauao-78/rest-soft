# Plan de Integración Compatible · RESTIA V3 (Fase 33)

- **Principio rector:** Evolucionar RESTIA sin reconstruir, reutilizando `TenantStoreService`, `SAAS_MODULE_CATALOG`, `HrEmployer`, `FinanceService`, `PaymentsCfdiService`, `CrmService`, `AiWhatsappService` y `CostingService`.
- **Estado de todas las nuevas funciones:** Apagadas por defecto, activables por plan, empresa y sucursal desde `/plataforma`.

---

## 1. Catálogo de permisos comerciales V3 a agregar en `SAAS_MODULE_CATALOG`

Se agregarán de forma aditiva en `packages/contracts/src/saas-billing.ts` sin alterar las tarifas ni los 30 módulos existentes:

| Clave V3 | Categoría | Dependencias sugeridas |
|---|---|---|
| `contabilidad.asistida` | `contabilidad` | `finanzas` |
| `contabilidad.integral` | `contabilidad` | `contabilidad.asistida` |
| `contabilidad.sat` | `contabilidad` | `contabilidad.integral` |
| `contabilidad.ia` | `contabilidad` | `contabilidad.asistida` |
| `contabilidad.despacho` | `contabilidad` | `contabilidad.integral` |
| `fiscal.facturama` | `fiscal` | `caja` |
| `fiscal.autofactura` | `fiscal` | `fiscal.facturama` |
| `fiscal.descarga` | `fiscal` | `contabilidad.integral` |
| `equipos.mantenimiento` | `operaciones` | `[]` (reutiliza `operaciones.activos`) |
| `marketing.crm` | `marketing` | `crm` |
| `marketing.email` | `marketing` | `marketing.crm` |
| `marketing.whatsapp` | `marketing` | `marketing.crm`, `whatsapp_ia` |
| `marketing.creativo` | `marketing` | `marketing.crm` |
| `marketing.social` | `marketing` | `marketing.creativo` |

---

## 2. Riesgos principales y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| **Runtime JSON vs PostgreSQL/Redis** | Alto para partida doble atómica, concurrencia de timbres y cierres | Diseñar contratos y migraciones SQL aditivas (`0023+`) con RLS desde Fase 34; usar locks y validación atómica en `AccountingService` para pruebas unitarias/integración. |
| **Confusión entre Finanzas gerenciales y Contabilidad fiscal** | Alto | Mantener Finanzas (`/administracion/finanzas`) como análisis de gestión y crear Contabilidad (`/administracion/contabilidad`) con libros oficiales por entidad fiscal (RFC) sin duplicar gastos ni tickets. |
| **Doble contabilización (venta + CFDI, compra + consumo)** | Crítico | Clave estable de idempotencia por `(organizationId, entityId, operation, originId, version)`. El CFDI de una venta ya contabilizada adjunta evidencia sin repetir el ingreso. |
| **Exposición de CSD `.cer`/`.key` y contraseñas** | Crítico | Subida solo por endpoint autenticado con MFA/step-up, cifrado AES-256-GCM en servidor (o paso directo al PAC cuando el PAC custodia), cero exposición en respuestas/logs/navegador. |
| **Bloqueo del POS por caída externa (PAC/IA/Redes)** | Alto | Toda operación externa usa outbox/cola desacoplada; la venta ordinaria en POS nunca depende de la respuesta de Facturama, Zernio, Meta o Resend. |
| **Envíos o publicaciones accidentales** | Crítico | Modo simulación/sandbox obligatorio en desarrollo y pruebas. Primera activación real requiere autorización explícita por canal y ámbito. |

---

## 3. Saldos iniciales requeridos (para Fase 34)

Para iniciar la operación contable real sin recontabilizar históricos:
- Fecha de corte de apertura (`openingCutoffDate`).
- Saldos iniciales por entidad fiscal (RFC): caja, bancos, terminales/delivery por liquidar, clientes (CxC), inventarios (alimentos, bebidas, empaques), activos fijos y depreciación acumulada, proveedores (CxP), propinas por pagar, impuestos pendientes, nómina por pagar y capital contable.
- Validación estricta: `Total Cargos = Total Abonos` (rechaza descuadre de `$0.01`).

---

## 4. Diferencias de esquema y plan de migración aditiva

- Las migraciones SQL actuales presentes en el repo son `0014`–`0022`.
- En V3 se agregarán migraciones secuenciales aditivas `0023+` (sin modificar ni borrar columnas/tablas existentes), todas con `organization_id`, `entity_id` (cuando aplique) y políticas RLS.
- En runtime JSON (`TenantStoreService`), cada nueva colección se inicializa como opcional (`?? {}`) garantizando 100% de compatibilidad con `mesa-norte-store.json` existente.

---

## 5. Estrategia de recuperación y reversión

- Cada fase se desarrolla en rama aislada con respaldo previo de datos de prueba.
- Reversión preferente mediante **bandera de módulo apagada** en `/plataforma` + rollback al commit anterior en Git/EasyPanel.
- Registros ya contabilizados nunca se borran: se corrigen mediante **póliza de reversión/contrapartida auditada**.

---

## 6. Secuencia recomendada

1. **Ruta ordinaria:** `33` → `34` (Catálogo y apertura) → `35` (Pólizas) → `36` (Diario/Mayor/Auxiliares) → `37A–D` (Facturama Multiemisor, QR, Timbres, XML recibidos) → `38–50` (Bancos, Cartera, Activos, Balanza, Estados Financieros, Impuestos, Anexo 24, Despachos, IA, Cierres) → `51–52` (Equipos y Mantenimiento) → `53–57` (CRM LFPDPPP, Email/WA, Estudio Creativo, Zernio/Meta, Analítica y Piloto).
2. **Atajo opcional:** Si lo deseas, podemos adelantar `51–52` (Equipos y Mantenimiento) o `37A` (CSD `.cer`/`.key` y Facturama Sandbox) justo después de aprobar Fase 33.
