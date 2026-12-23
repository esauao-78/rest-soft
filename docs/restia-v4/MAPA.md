# Mapa Técnico de Compatibilidad y Reutilización · RESTIA 4.0 (Fase 58)

- **Versión base auditada:** Commit `5854fe1` (`2026-12-23`)
- **Principio rector:** Reutilizar 100% de módulos, contratos, servicios y pantallas existentes; cero duplicación de clientes, productos, pedidos, empleados, inventario o caja.

---

## 1. Inventario real del sistema actual (verificado en código)

| Dominio | Servicios Backend (`apps/api/src/`) | Rutas Frontend (`apps/web/src/app/`) | Contratos (`packages/contracts/src/`) | Estado |
|---|---|---|---|---|
| **Identidad, Clerk, Roles y Permisos** | `auth/auth.service.ts`, `store/tenant-store.service.ts` | `/acceso`, `/configuracion/equipo` | `identity.ts` | Completo (ampliar en 69L) |
| **Multiempresa, Planes y Superadmin** | `saas/saas-billing.service.ts`, `ops/ops.service.ts`, `pilot/pilot.service.ts` | `/plataforma`, `/plataforma/operaciones`, `/plataforma/piloto`, `/planes`, `/administracion/suscripcion` | `saas-billing.ts`, `ops.ts`, `pilot.ts` | Completo (agregar banderas V4) |
| **POS, Mesas, Pedidos y Comandas** | `orders/orders.service.ts`, `printing/printing.service.ts` | `/operacion/mesas`, `/operacion/pedidos`, `/operacion/impresion`, `/operacion/qr-mesas` | `orders.ts`, `printing.ts` | Completo (ampliar en 69M, 69O) |
| **Catálogo, Extras y Costeo** | `costing/costing.service.ts` | `/administracion/productos`, `/administracion/costeo` | `catalog.ts`, `costing.ts` | Completo (`prepTimeMinutes` ya existe) |
| **Cocina KDS y Tiempo Real (SSE)** | `kds/kds.service.ts` (RxJS `Subject` + `outboxEvents`) | `/operacion/cocina` | `kds.ts` | Parcial para V4 (faltan timers UTC 69A y vista negra 69N) |
| **Caja, Pagos, CFDI y Facturama** | `cash/cash.service.ts`, `payments-cfdi/*` | `/operacion/caja`, `/administracion/pagos-cfdi`, `/facturar` | `cash.ts`, `payments-cfdi.ts`, `facturama-csd.ts`, `fiscal-cycle.ts`, `cfdi-vault.ts` | Completo (Sandbox fiscal) |
| **Inventario, Recetas y Compras** | `inventory/inventory.service.ts`, `v2/v2-modules.service.ts` | `/administracion/inventario`, `/administracion/modulos-v2` | `inventory.ts`, `v2-modules.ts` | Completo básico (ampliar lotes/central en 63–65) |
| **CRM, Fidelización, Promos y PWA** | `crm/crm.service.ts`, `commerce/commerce.service.ts` | `/operacion/clientes`, `/mi-club`, `/operacion/escanear-qr`, `/reservar` | `crm.ts`, `commerce.ts` | Parcial para V4 (ampliar en 59–60) |
| **Tienda en línea y Reparto básico** | `commerce/commerce.service.ts` | `/tienda`, `/carta-qr`, `/operacion/reparto` | `commerce.ts` | Parcial para V4 (ampliar en 66–67, 69B–69K) |
| **Finanzas y Contabilidad V3** | `finance/finance.service.ts`, `accounting/*` (6 servicios) | `/administracion/finanzas`, `/administracion/contabilidad` | `finance.ts`, `accounting.ts`, `bank-reconciliation.ts`, `portfolio.ts`, `tax-workpapers.ts`, `v3-accounting-suite.ts` | Completo |
| **RH, Checador, Horarios, Nómina y Portal** | `hr/hr.service.ts`, `attendance.service.ts`, `hr-schedules.service.ts`, `hr-incidents.service.ts`, `hr-payroll.service.ts`, `hr-portal.service.ts` | `/rh`, `/checador`, `/portal-empleado` | `hr.ts`, `attendance.ts`, `hr-schedules.ts`, `hr-incidents.ts`, `hr-payroll.ts`, `hr-portal.ts` | Completo (reutilizar en 62, 69L, 69O) |
| **Equipos y Mantenimiento** | `equipment/equipment.service.ts` | `/operacion/equipos` | `equipment.ts` | Completo (enlazar incidencias en 69O) |
| **WhatsApp e IA** | `ai/ai-whatsapp.service.ts` | `/operacion/whatsapp-ia` | `ai-whatsapp.ts` | Completo (reutilizar en 68–69) |
| **Persistencia PostgreSQL + Redis** | `store/postgres-redis.service.ts` | `GET /api/v1/health/infra` | — | Conectado (`pg` + `ioredis` verificados en producción) |

---

## 2. Mapa fase por fase (59 a 70) · Reutilización, brechas y tablas propuestas

| Fase | Rutas / Servicios existentes a reutilizar | Brecha técnica exacta | Nuevas tablas SQL aditivas propuestas (`0034+`) |
|---|---|---|---|
| **59 · Fidelización** | `crm.service.ts`, `cash.service.ts`, `commerce.service.ts`, `/operacion/clientes`, `/mi-club` | Sellos digitales, niveles automáticos, vencimiento de puntos, reserva atómica en cobro, recálculo en devolución parcial, versionado de reglas | `loyalty_program_versions`, `loyalty_stamps`, `loyalty_tiers`, `loyalty_reservations` |
| **60 · Wallets** | `/mi-club` (QR estándar ya activo), `crm.service.ts` | Referencia QR opaca revocable, adaptador Apple Wallet (`.pkpass` + APNs), adaptador Google Wallet (Issuer/Class/Object), alertas de caducidad de certificados | `wallet_passes`, `wallet_pass_tokens`, `wallet_sync_jobs` |
| **61 · Pronóstico IA** | `orders.service.ts`, `costing.service.ts`, `inventory.service.ts` | Series por producto/sucursal/canal/franja, detección de agotamiento (demanda censurada), validación temporal (MAE, WAPE, sesgo), instantáneas | `demand_forecasts`, `demand_forecast_lines`, `demand_calendar_events` |
| **62 · Planificación** | `inventory.service.ts`, `hr-schedules.service.ts`, `finance.service.ts`, `v2-modules.service.ts` | Explosión de recetas/subrecetas desde pronóstico, sugerencias de compra con empaque/seguridad, sugerencias de turnos y flujo de efectivo con aprobación | `planning_recommendations`, `planning_approvals` |
| **63 · Almacén central** | `inventory.service.ts`, `v2-modules.service.ts` (compras) | Separar ubicación física vs sucursal vs propietario fiscal (RFC), solicitudes consolidadas, stock central, cotizaciones y recepciones parciales | `warehouses`, `stock_lots`, `replenishment_requests`, `central_purchase_consolidations` |
| **64 · Cocina central** | `inventory.service.ts` (subrecetas sin ciclos) | Órdenes de producción por lote, versión de receta, rendimiento esperado vs real, caducidad, cuarentena, etiquetas y costo por lote sin doble descuento | `production_orders`, `production_lots`, `production_lot_consumptions` |
| **65 · Traspasos y retiro** | `inventory.service.ts` (`transferStock`) | Estados solicitud → reserva FEFO → despacho → tránsito → recepción/diferencias, validación entre RFC distintos, simulacro de retiro de lote en cascada | `inventory_transfers`, `inventory_transfer_lines`, `lot_recall_events` |
| **66 · Menú inteligente** | `/tienda`, `/mi-club`, `/operacion/qr-mesas`, `commerce.service.ts` | Motor de filtrado (stock, horario, capacidad KDS, bloqueos) + ranking por afinidad/contribución, modo anónimo, fallback automático a carta estándar | `smart_menu_rules`, `menu_recommendation_events` |
| **67 · Venta complementaria** | `ProductExtrasModal.tsx`, `commerce.service.ts`, `costing.service.ts` | Sugerencias en carrito sin auto-agregar, cálculo de contribución real («margen sin verificar» si falta costo), experimentos A/B con muestra mínima | `upsell_rules`, `menu_experiments`, `menu_experiment_assignments` |
| **68 · Asistente ejecutivo** | `finance.service.ts`, `accounting-suite-v3.service.ts`, `ai-whatsapp.service.ts` | Vista «Resumen ejecutivo» web/móvil, funciones tipadas solo lectura multi-módulo, citas de fuente/corte/desfase, top 3 incidencias por impacto | `executive_briefings`, `executive_query_logs` |
| **69 · Asistente WhatsApp** | `ai-whatsapp.service.ts` (Evolution/Cloud API) | Vinculación verificada desde sesión Restia, verificación de permisos por consulta, borradores con aprobación auditada en Restia (sin pagos/fiscal por chat) | `whatsapp_executive_links`, `action_approval_drafts` |
| **69A · Cronómetros KDS** | `CatalogProduct.prepTimeMinutes`, `kds.service.ts` (SSE), `/operacion/cocina` | `startedAtUtc`, `expectedEndAtUtc`, duración vigente por partida/estación, barra descendente sincronizada al reloj del servidor, retraso creciente, 1 alerta por umbral | Columnas aditivas en `kds_tickets` / `kds_ticket_items` + `kds_timer_alerts` |
| **69B · Seguimiento y recepción** | `/tienda?track=...`, `/operacion/reparto`, `commerce.service.ts` | Estados 5 pasos sincronizados con 69A, enlace privado revocable, panel `/operacion/recepcion` con traspaso físico `Entregar al repartidor` atómico | `delivery_dispatches`, `order_tracking_tokens` (ampliación) |
| **69C · Restia Driver + Maps** | `commerce.service.ts` (`OwnDriverRecord`, `DeliveryAssignmentRecord`) | App móvil nativa (React Native / Expo `apps/driver`) con GPS en segundo plano solo durante viaje activo, Google Maps + Routes API en servidor, borrado de puntos al cerrar | `driver_trip_sessions`, `driver_last_locations` (TTL corto) |
| **69D · Confirmación entrega** | `commerce.service.ts` | Cierre manual exclusivo del repartidor asignado, cola offline con idempotencia, incidencias (no localizado/rechazado/reasignación), separado de cobro | `delivery_incidents`, `delivery_completion_logs` |
| **69E · PIN de entrega** | `commerce.service.ts` | PIN aleatorio 4 dígitos (con ceros iniciales) generado en servidor al despachar, validación atómica (máx. 5 intentos), excepción solo por supervisor | `delivery_pin_challenges` (hash + intentos + vigencia) |
| **69F · Push y bandeja** | `kds.service.ts` (`WaiterNotification`, `outboxEvents`) | Registro de tokens FCM / Web Push por dispositivo, preferencias de servicio (no marketing), deduplicación por transición y supresión de obsoletos | `push_device_tokens`, `notification_inbox`, `notification_deliveries` |
| **69G · Asignación inteligente** | `commerce.service.ts`, `hr-schedules.service.ts` | Scoring de candidatos (turno, capacidad, zona, carga, ETA sin GPS en reposo), oferta con expiración, aceptación atómica y fallback manual | `dispatch_recommendations`, `dispatch_offers` |
| **69H · Rutas multi-parada** | `commerce.service.ts` + Routes API | Modelo Ruta → Paradas ordenadas, privacidad estricta por tramo (solo destinatario actual ve marcador), revocación individual al entregar cada parada | `delivery_routes`, `delivery_route_stops` |
| **69I · Liquidación repartidores** | `cash.service.ts`, `accounting.service.ts` | Turno/fondo de repartidor, efectivo esperado, conteo ciego, propinas y comisiones separadas, remesas, diferencias justificadas y aprobación independiente | `driver_cash_sessions`, `driver_settlements`, `driver_remittances` |
| **69J · Evaluación servicio** | `crm.service.ts`, `v2-modules.service.ts` (`reputacion`) | Encuesta privada 1–5 post-entrega (comida, presentación, puntualidad, reparto), apertura automática de caso ante nota baja (1–2) sin sanción automática | `order_service_reviews`, `service_recovery_cases` |
| **69K · Predicción tiempos IA** | `kds.service.ts`, `commerce.service.ts` | Separación cola/preparación/despacho/traslado, evaluación en modo sombra (MAE/sesgo), activación por sucursal con fallback al tiempo manual de 69A | `prep_time_predictions`, `prep_time_model_metrics` |
| **69L · Perfiles operativos** | `hr.service.ts`, `auth.service.ts`, `attendance.service.ts` | Perfil operativo en alta/edición de empleado, redirección automática por perfil, «Ver como este empleado», cambio seguro de empleado en tablet compartida | `employee_operational_profiles`, `device_session_switches` |
| **69M · Restia Meseros** | `FloorWorkspace.tsx`, `orders.service.ts`, `ProductExtrasModal.tsx` | Ruta dedicada `/mesero` sin menús administrativos, mesas por zona, catálogo fotográfico táctil, comanda borrador/enviada, bloqueo estricto en backend | Reutiliza `orders` y `floor` + permisos estrictos en `auth.service.ts` |
| **69N · Restia Kitchen / Bar** | `/operacion/cocina`, `kds.service.ts` | Ruta dedicada `/cocina-kds` y `/barra-kds` en fondo negro full-screen, alto contraste, sin precios ni clientes, alerta sonora única por ronda | Reutiliza `kds_tickets` + filtros por estación autorizada |
| **69O · Roles de limpieza** | `hr-schedules.service.ts`, `v2-modules.service.ts` (checklists), `equipment.service.ts`, `FloorWorkspace.tsx` | Planificador diario/semanal/mensual, rotación automática justa, estado `en_limpieza` opcional en mesas al cobrar/liberar, QR de área y supervisión | `cleaning_templates`, `cleaning_schedules`, `cleaning_tasks`, `cleaning_evidences` |

---

## 3. APIs externas necesarias y servicios con costo adicional

| Servicio externo | Fases que lo requieren | Tipo de costo | Estrategia en desarrollo/piloto |
|---|---|---|---|
| **Apple Developer Program** (Certificado Pass Type ID + APNs) | 60 (Apple Wallet), 69C/69F (iOS) | Anual USD (\$99/año) | Adaptador sandbox hasta contar con cuenta titular del cliente |
| **Google Wallet API** (Issuer ID + Publishing Access) | 60 (Google Wallet) | Sin cuota fija por pase (requiere aprobación de publicación) | Cuentas de prueba Google Wallet en sandbox |
| **Google Maps Platform** (Maps SDK Mobile + Routes API) | 69C, 69H | Por uso (cargas de mapa + llamadas Routes API) | Cuotas, topes por sucursal y adaptador de prueba sin llamadas reales hasta autorización |
| **Firebase Cloud Messaging (FCM)** | 69F (Push móvil) | Gratuito (Spark/Blaze por uso auxiliar) | Bandeja interna + Web Push/simulador en pruebas |
| **WhatsApp Business / Cloud API / Evolution API** | 69 (Asistente ejecutivo WA) | Conversaciones Meta (Cloud API) o servidor propio (Evolution) | Modo prueba sin envíos reales |
| **Proveedores LLM (OpenAI / Anthropic / Gemini / OpenRouter)** | 61 (opcional), 68, 69 | Por token consumido | Cálculos deterministas en backend; IA solo para redacción/priorización con cuota por plan |
| **App Store / Google Play** (si se distribuye `apps/driver` nativa) | 69C | \$99/año Apple + \$25 único Google | Pruebas internas (TestFlight / Internal Testing) antes de publicación |
