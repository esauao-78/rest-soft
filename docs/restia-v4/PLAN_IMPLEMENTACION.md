# Plan de Implementación Seguro · RESTIA 4.0 (Fase 58)

- **Versión base:** Commit `5854fe1` (`2026-12-23`)
- **Regla de oro:** Se implementa **una sola fase a la vez** y ninguna inicia sin autorización expresa del propietario.

---

## 1. Banderas comerciales V4 propuestas (`SAAS_MODULE_CATALOG`)

Todas nacerán **desactivadas por defecto** para clientes existentes y configurables por plan, organización y sucursal desde `/plataforma`:

- `lealtad.avanzada` (Fase 59)
- `lealtad.wallet` (Fase 60)
- `ia.pronostico` (Fase 61)
- `ia.planificacion` (Fase 62)
- `cadena.almacen_central` (Fase 63)
- `cadena.cocina_central` (Fase 64)
- `cadena.traspasos` (Fase 65)
- `menu.inteligente` (Fase 66)
- `menu.upsell_ab` (Fase 67)
- `ia.ejecutivo` (Fase 68)
- `ia.ejecutivo_whatsapp` (Fase 69)
- `operacion.cronometros_kds` (Fase 69A)
- `reparto.recepcion_seguimiento` (Fase 69B)
- `reparto.driver_gps` (Fase 69C–69D)
- `reparto.pin_entrega` (Fase 69E)
- `operacion.push` (Fase 69F)
- `reparto.asignacion_ia` (Fase 69G)
- `reparto.rutas_multi` (Fase 69H)
- `reparto.liquidacion` (Fase 69I)
- `experiencia.evaluacion_servicio` (Fase 69J)
- `ia.prediccion_tiempos` (Fase 69K)
- `operacion.perfiles_puesto` (Fase 69L)
- `operacion.mesero_visual` (Fase 69M)
- `operacion.kds_exclusivo` (Fase 69N)
- `operacion.limpieza` (Fase 69O)

---

## 2. Rutas recomendadas de ejecución (según prioridad del negocio)

Dado que `RESTIA_MAESTRO_V4.md` contempla tres caminos válidos tras aprobar la Fase 58, se presentan ordenados por **menor riesgo técnico y mayor valor inmediato en operación diaria**:

### Ruta Recomendada 1 · Operación en piso: Pantallas por puesto y limpieza (`69L → 69M → 69N → 69O`)
- **Por qué conviene empezar aquí:** Cero dependencias de APIs externas de pago; reutiliza al 100% Mesas, Catálogo, KDS, RH y Horarios ya operativos en producción. Impacto inmediato para meseros en tablet/celular, cocina/barra en monitor negro y control de limpieza.
- **Orden exacto:**
  1. `69L` · Perfiles operativos por empleado, redirección automática, cambio en tablet compartida y «Ver como este empleado».
  2. `69M` · Restia Meseros (`/mesero`): solo sus mesas, catálogo fotográfico táctil, borrador/rondas y bloqueo backend de acciones prohibidas.
  3. `69N` · Restia Kitchen y Restia Bar (`/cocina-kds`, `/barra-kds`): pantalla negra full-screen, alto contraste, sin precios ni menús administrativos.
  4. `69O` · Roles de limpieza (`/operacion/limpieza`): planificador, rotación automática, estado `en_limpieza` en mesas y supervisión.

### Ruta Recomendada 2 · Experiencia de entrega: Cronómetros y reparto (`69A → 69B → 69C → 69D → 69E–69K`)
- **Por qué destaca:** `CatalogProduct.prepTimeMinutes`, `KdsService` SSE y `/tienda?track=...` ya existen; `69A` y `69B` pueden salir rápido sin APIs externas.
- **Punto de decisión técnica en `69C`:** Requiere definir si se crea `apps/driver` (React Native / Expo para GPS real en segundo plano en Android/iOS) + activar Google Maps/Routes API con topes de cuota.

### Ruta Recomendada 3 · Secuencia estándar V4 (`59 → 60 → 61 → 62 → 63–65 → 66–67 → 68–69 → 70`)
- **Fidelización y menú (`59–60`, `66–67`):** Ideal para una sola sucursal; `59` amplía directamente `/mi-club` y `/operacion/clientes`. `60` depende de cuentas Apple Developer / Google Wallet para emisión pública.
- **Inteligencia y cadena (`61–62`, `63–65`, `68–69`):** `63–65` conviene dejarlas para cuando se opere almacén o cocina central multi-sucursal.

---

## 3. Riesgos principales y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Prueba preexistente en fallo (`Fase 28A: breakEvenMonthlyUnits`) | Ruido en CI/regresión | Corregir aserción/fórmula en el primer PR autorizado antes de sumar nuevas pruebas |
| Rastreo GPS en segundo plano en navegador móvil (69C) | iOS/Android suspenden GPS en pestañas web | Usar app nativa (`apps/driver` en Expo/React Native) para reparto real; nunca prometer rastreo continuo en pestaña web |
| Costos variables de Google Maps Routes API y LLMs (69C, 69H, 68) | Sobrecosto por sucursal | Cuotas por plan/sucursal, recálculo solo ante cambios relevantes y cálculos deterministas en backend |
| Concurrencia en canjes de puntos, PIN y reservas de lote | Doble canje o stock negativo | Claves de idempotencia + operaciones atómicas en servidor |
| Activación involuntaria en restaurantes actuales | Disrupción operativa | Banderas SaaS apagadas por defecto + reversión sin pérdida de datos |

---

## 4. Criterio de cierre de Fase 58

- [x] `RESTIA_MAESTRO_V4.md` y documentos previos leídos completamente.
- [x] Código fuente real (API, Web, Contratos, Migraciones) auditado sin asumir documentación previa.
- [x] Pruebas de referencia ejecutadas y documentadas en `REGRESION.md`.
- [x] Cero cambios a código funcional, base de datos o producción.
- [x] Documentos `ESTADO.md`, `MAPA.md`, `REGRESION.md` y `PLAN_IMPLEMENTACION.md` creados en `docs/restia-v4/`.
- [ ] **Esperando autorización expresa del propietario para iniciar la siguiente fase.**
