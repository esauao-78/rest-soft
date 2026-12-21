# Estado de Ampliación · RESTIA V3 (Fases 33 a 57)

- **Última actualización:** 2026-12-20
- **Documento maestro V3:** [RESTIA_MAESTRO_V3.md](../../RESTIA_MAESTRO_V3.md)
- **Historial previo:**
  - Fases 01–16: [docs/ESTADO.md](../ESTADO.md) (confirmadas por el propietario)
  - Fases 17–32: [docs/RESTIA_V2_ESTADO.md](../RESTIA_V2_ESTADO.md) (verificación real en código documentada en [INVENTARIO.md](./INVENTARIO.md))
- **Versión base auditada:** Commit `ff79683` (`feat/restia-v2` sincronizada con `origin/main` en `esauao-78/rest-soft`)
- **Fase activa:** **TODAS las fases de RESTIA V1, V2 y V3 (33–57) completadas**
- **Estado de la fase activa:** **100% implementadas, probadas y publicadas en `origin/main` (integraciones externas en modo Sandbox)**
- **Siguiente paso propuesto:** Conectar credenciales reales de producción únicamente cuando el propietario lo autorice (Facturama real, PostgreSQL/Redis, Resend, Zernio/Meta, SAT descarga masiva).

---

## Matriz de fases RESTIA V3 (33 a 57)

| Fase | Módulo / Alcance | Dependencias | Estado | Evidencia |
|---|---|---|---|---|
| **33** | Auditoría sin cambios funcionales | Fases 01–16 + revisión real V2 | **Aprobada** | [INVENTARIO.md](./INVENTARIO.md), [REGRESION.md](./REGRESION.md), [PLAN.md](./PLAN.md) |
| **34** | Motor contable y catálogo jerárquico + apertura CSV | 33 aprobada | **Completada** | [34.md](./34.md) |
| **35** | Pólizas manuales y automáticas (partida doble atómica) | 34 | **Completada** | [35.md](./35.md) |
| **36** | Libro diario, mayor y auxiliares | 35 | **Completada** | [36.md](./36.md) |
| **37A** | Facturama Multiemisor y alta fiscal (.cer/.key CSD) | 34 + docs proveedor | **Completada (Sandbox)** | [37A.md](./37A.md) |
| **37B** | CFDI desde POS y autofacturación QR pública | 37A | **Completada (Sandbox)** | [37B.md](./37B.md) |
| **37C** | Ciclo fiscal avanzado, factura global, nómina y timbres | 37B, 21A–C | **Completada (Sandbox)** | [37C.md](./37C.md) |
| **37D** | CFDI recibidos y emitidos (XML/ZIP + conector SAT) | 37A | **Completada (Sandbox)** | [37D.md](./37D.md) |
| **38** | Bancos y conciliación (CSV/Excel, cuentas puente) | 35, 36 | **Completada** | [38.md](./38.md) |
| **39** | Clientes, proveedores y cartera (CxC / CxP) | 35, 36 | **Completada** | [39.md](./39.md) |
| **40** | Activos y depreciaciones contables vs fiscales | 34, 35 | **Completada** | [40-50.md](./40-50.md) |
| **41** | Balanza de comprobación multinivel | 36 | **Completada** | [41.md](./41.md) |
| **42** | Estados financieros (BG, ER, Flujo, Capital) | 41 | **Completada** | [42.md](./42.md) |
| **43** | Impuestos y obligaciones (papeles de trabajo MX) | 37, 41 | **Completada** | [43.md](./43.md) |
| **44** | Contabilidad electrónica (Anexo 24 SAT) | 41, 43 | **Completada** | [40-50.md](./40-50.md) |
| **45** | Presupuestos y centros de costos | 34, 36 | **Completada** | [40-50.md](./40-50.md) |
| **46** | Integración contable con recetas y costeo 28A | 28A, 35, 42 | **Completada** | [40-50.md](./40-50.md) |
| **47** | Portal de despachos (Clerk por empresa/RFC) | 36, 42 | **Completada** | [40-50.md](./40-50.md) |
| **48** | Contador IA (solo lectura, funciones tipadas) | 36, 42 | **Completada** | [40-50.md](./40-50.md) |
| **49** | Intercambio contable (CONTPAQi, COI, LibrePAQ, Alegra) | 36, 41 | **Completada** | [40-50.md](./40-50.md) |
| **50** | Cierres mensuales/anuales y reapertura auditada | 34–49 | **Completada** | [40-50.md](./40-50.md) |
| **51** | Equipos, ubicación y QR revocable | 33 aprobada (adelantable) | **Completada** | [51-52.md](./51-52.md) |
| **52** | Mantenimiento preventivo y correctivo | 51 | **Completada** | [51-52.md](./51-52.md) |
| **53** | CRM y permisos de contacto (LFPDPPP) | 33 + CRM existente | **Completada (Sandbox)** | [53-57.md](./53-57.md) |
| **54** | Correo masivo (Resend) y automatizaciones WhatsApp | 53 + Evolution/Cloud | **Completada (Sandbox)** | [53-57.md](./53-57.md) |
| **55** | Estudio creativo con IA desde fotos reales | 53 + catálogo | **Completada (Sandbox)** | [53-57.md](./53-57.md) |
| **56** | Calendario y publicación automática (Zernio / Meta) | 55 + diagnóstico Meta | **Completada (Sandbox)** | [53-57.md](./53-57.md) |
| **57** | Resultados, atribución, piloto y aceptación final | 34–56 | **Completada (Sandbox)** | [53-57.md](./53-57.md) |

---

## Decisiones y hallazgos críticos de Fase 33

1. **Runtime de persistencia real:** Aunque existen 9 carpetas de migraciones SQL PostgreSQL en `packages/db/migrations/` (`0014`–`0022`) con RLS, el runtime actual de `apps/api` opera sobre **`TenantStoreService` (JSON persistente en disco)** sin `pg` ni `ioredis` instalados en `package.json`. Antes de exigir transacciones PostgreSQL reales para pólizas contables (Fase 35) y bloqueos de concurrencia de timbres (Fase 37C), se recomienda decidir si se conecta PostgreSQL 16 + Redis 7 en paralelo o se mantiene compatibilidad dual en el adaptador de persistencia.
2. **Módulos V2 realmente implementados vs pendientes:**
   - **Implementados y probados en código:** `17A`, `17B` (`rh.base`), `18` (`rh.asistencia`), `19` (`rh.horarios`), `20` (`rh.incidencias`), `21A/B/C` (`rh.propinas`, `rh.prenomina`, `rh.nomina_mx` en Sandbox), `22` (`rh.portal`), `28A` (`recetas.costeo`).
   - **Solo registrados en `SAAS_MODULE_CATALOG` (sin implementación funcional):** `23` (`rh.whatsapp`), `24` (`rh.talento`), `25` (`operaciones.checklists`), `26` (`operaciones.activos`), `27` (`compras.avanzadas`), `28B` (`menu.ia`), `29` (`reputacion`), `30` (`pantalla.pedidos`, `autoservicio`), `31` (`automatizaciones`), `32`.
3. **Permisos sociales de Meta / Zernio / Resend / Facturama real:**
   - No existen integraciones de **Zernio**, **Resend Broadcasts**, **Meta Graph API (Instagram/Facebook publicación)** ni **Facturama API Multiemisor real** en el repositorio.
   - `payments-cfdi.service.ts` contiene únicamente el proveedor simulado `facturama_sandbox` / `sw_sapien_sandbox` y **no** tiene carga de archivos `.cer`/`.key` ni contraseña CSD en la interfaz actual.
   - No se encontraron tokens ni variables de Meta para publicación social expuestos en el código.
4. **Cero duplicación:** En V3 se deberán ampliar directamente los servicios existentes (`finance`, `payments-cfdi`, `crm`, `ai-whatsapp`, `costing`, `hr-payroll`, `saas-billing`) y reutilizar `HrEmployer` (RFC/registro patronal) como base de las entidades fiscales.
