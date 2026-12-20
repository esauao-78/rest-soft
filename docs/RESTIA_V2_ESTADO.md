# Estado de Ampliación · RESTIA V2 (Fases 17 a 32)

- **Última actualización:** 2026-12-19
- **Documento maestro V2:** [RESTIA_MAESTRO_V2.md](../RESTIA_MAESTRO_V2.md)
- **Historial previo (Fases 01–16, preservado sin sobrescribir):** [docs/ESTADO.md](./ESTADO.md)
- **Versión base auditada:** Commit `db25ea3` (rama `master` sincronizada con `origin/main` en `esauao-78/rest-soft`)
- **Fase activa:** **Fase 22 (Portal del Empleado PWA) completada**
- **Estado de la fase activa:** **Completada, probada y publicada en `origin/main`**
- **Siguiente paso propuesto:** `Apruebo 22. Inicia 23.` (Agente RH por WhatsApp) o `Inicia 28B.` (Ingeniería de menú con IA)

---

## Matriz de fases RESTIA V2 (17 a 32)

| Fase | Módulo / Alcance | Dependencias | Estado | Evidencia |
|---|---|---|---|---|
| **17A** | Auditoría técnica previa (sin cambios a código/BD) | Fases 01–16 aprobadas | **Aprobada** | [docs/restia-v2/17A.md](./restia-v2/17A.md) |
| **17B** | Catálogo modular V2, planes/complementos, expedientes RH y permisos | 17A aprobada | **Aprobada** | [docs/restia-v2/17B.md](./restia-v2/17B.md) |
| **18** | Reloj checador (quiosco tablet, PIN hash, QR 30s, modo offline) | 17B | **Aprobada** | [docs/restia-v2/18.md](./restia-v2/18.md) |
| **19** | Horarios laborales (turnos fijos, nocturnos, partidos, IA cobertura) | 17B, 18 | **Completada** | [docs/restia-v2/19.md](./restia-v2/19.md) |
| **20** | Incidencias, tolerancias, incapacidades y vacaciones | 17B, 18, 19 | **Completada** | [docs/restia-v2/20.md](./restia-v2/20.md) |
| **21A** | Prenómina y reparto determinista de propinas | 17B, 20, Caja POS | **Completada** | [docs/restia-v2/21.md](./restia-v2/21.md) |
| **21B** | Motor de nómina fiscal mexicana (ISR, IMSS, INFONAVIT, ISN, finiquito) | 21A + validación fiscal | **Completada (Sandbox)** | [docs/restia-v2/21.md](./restia-v2/21.md) |
| **21C** | CFDI de nómina 1.2, PAC pruebas, dispersión y conciliación SUA | 21B, Pagos/CFDI | **Completada (Sandbox)** | [docs/restia-v2/21.md](./restia-v2/21.md) |
| **22** | Portal del empleado PWA (verificación reforzada para recibos/bancos) | 17B, 18–21C | **Completada** | [docs/restia-v2/22.md](./restia-v2/22.md) |
| **23** | Agente RH por WhatsApp (reutilizando Evolution API / Cloud API) | 17B, 22, WhatsApp IA | Pendiente | — |
| **24** | Talento (vacantes, entrevistas, inducción, cursos, evaluaciones) | 17B | Pendiente | — |
| **25** | Checklists operativos (apertura, cierre, limpieza, seguridad) | 17B | Pendiente | — |
| **26** | Activos, mantenimiento preventivo/correctivo e higiene (QR equipo) | 17B | Pendiente | — |
| **27** | Compras avanzadas (solicitudes, cotizaciones, recepción parcial) | 17B, Inventario | Pendiente | — |
| **28A** | Recetas → Costeo avanzado y rentabilidad (escenarios, equilibrio) | 17B (adelantable) | **En revisión** | [docs/restia-v2/28A.md](./restia-v2/28A.md) |
| **28B** | Ingeniería de menú con IA (matriz popularidad vs contribución) | 28A, IA | Pendiente | — |
| **29** | Reputación (encuesta QR en ticket, quejas, Google Business Profile) | 17B, CRM | Pendiente | — |
| **30** | Pantalla pública de pedidos y quiosco autoservicio cliente | 17B, KDS, Pagos | Pendiente | — |
| **31** | Motor de automatizaciones (evento → condición → acción, anti-ciclos) | 17B, Outbox/Redis | Pendiente | — |
| **32** | Pruebas integrales E2E, piloto controlado y liberación | 17B–31 | Pendiente | — |

---

## Decisiones clave registradas en Fase 17A

1. **Preservación total de Fases 01–16:** Ningún archivo de código funcional, esquema SQL, volumen de datos ni configuración de producción fue alterado durante la auditoría 17A.
2. **Hallazgo crítico de persistencia (PostgreSQL + Redis vs JSON store actual):** El proyecto cuenta con 15 migraciones SQL PostgreSQL (`0001`–`0015`) y stack Docker Compose (PostgreSQL 16 + Redis 7), pero en runtime actual `apps/api` opera sobre `TenantStoreService` (JSON persistente en `/app/apps/api/.data/mesa-norte-store.json`) sin cliente `pg`/`ioredis` conectado todavía. En V2 se deberá mantener compatibilidad total con los datos existentes y habilitar gradualmente el puente a PostgreSQL + Redis (para caché de permisos, locks de checador, colas y nómina).
3. **Separación estricta de dominios:**
   - **Persona / Empleado operativo (`hr_people` + `hr_employments`)** separado de **Cuenta Clerk (`users` / `memberships`)**: un empleado operativo puede checar y usar portal sin requerir cuenta Clerk, y las membresías existentes se vinculan por `membership_id` sin duplicar personas.
   - **Turno laboral (`hr_work_shifts` / `hr_schedules`)** estrictamente separado de **Turno de caja (`cash_sessions` / `branch_operational_config.shifts`)**.
   - **Patrón / Registro Patronal (`hr_employers`)** separado de `organizations` y `branches` para soportar múltiples razones sociales / registros patronales en nómina mexicana.
4. **Seguridad de PIN:** El `pinCode` actual de meseros en `MemberRecord` se guarda en texto plano; para el Reloj Checador (Fase 18) y Portal del Empleado (Fase 22) es obligatorio almacenar únicamente hash resistente con sal (`scrypt`), bloqueo progresivo e independencia de sesiones sensibles.
5. **Estrategia de rama para Fase 17B+:** Antes de iniciar escritura de código en 17B se creará una rama local dedicada (`feat/restia-v2`) y respaldo previo de datos de prueba.
