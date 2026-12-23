# Línea Base de Regresión y Estrategia de Pruebas · RESTIA 4.0 (Fase 58)

- **Fecha de ejecución:** 2026-12-23
- **Commit auditado:** `5854fe1` (`feat/restia-v2` / `origin/main`)
- **Entorno:** Pruebas automatizadas aisladas (`NODE_ENV=test` / Vitest, sin tocar base de datos ni servicios de producción)

---

## 1. Resultados reales de la línea base (Fase 58)

| Paquete | Comando ejecutado | Resultado | Detalle |
|---|---|---|---|
| `@mesa-norte/contracts` | `pnpm --filter @mesa-norte/contracts test` | **PASS** | `contracts ok` |
| `@mesa-norte/api` | `pnpm --filter @mesa-norte/api test` | **43 PASS / 1 FAIL (44 total)** | `stripe-sandbox.test.ts` (6/6 PASS); `api.integration.test.ts` (37/38 PASS, 1 FAIL en Fase 28A) |
| `@mesa-norte/web` | `pnpm --filter @mesa-norte/web test` | **9 PASS / 0 FAIL** | `floor-actions.test.ts` (6/6 PASS); `FloorWorkspace.test.tsx` (3/3 PASS) |

### Hallazgo preexistente documentado (no modificado en Fase 58)
- **Archivo:** `apps/api/src/api.integration.test.ts:2649`
- **Prueba:** `Fase 28A: Caso A exacto (60/100/150 u/día, equilibrio 790 u...)`
- **Error:** `AssertionError: expected 890 to be 790` en `casoA.body.scenarios.base.breakEvenMonthlyUnits`.
- **Causa probable:** Ajuste posterior al cálculo de merma/variables en costeo avanzado (`packages/contracts/src/costing.ts`).
- **Acción recomendada:** Revisar y reconciliar esta aserción de Fase 28A antes de iniciar pruebas de Fase 61/67 o al arrancar la primera fase autorizada, para recuperar `44/44` en verde.

---

## 2. Matriz obligatoria de regresión para cada fase de V4

Antes y después de cada fase autorizada se ejecutará el siguiente paquete mínimo de control:

1. **Compilación y tipos:**
   - `pnpm --filter @mesa-norte/contracts build`
   - `pnpm --filter @mesa-norte/api typecheck`
   - `pnpm --filter @mesa-norte/web typecheck`
   - `pnpm --filter @mesa-norte/web lint`
2. **Pruebas automatizadas:**
   - `pnpm --filter @mesa-norte/api test` (aislamiento multiempresa A vs B, roles y revocación, POS, KDS, Caja, Inventario, Finanzas, Contabilidad, CFDI, RH, Costeo).
   - `pnpm --filter @mesa-norte/web test` (salón de mesas y flujo operativo).
3. **Verificación visual multi-dispositivo (en fases con UI):**
   - Escritorio (`1440×900`), tablet (`1024×768`) y celular (`390×844`).
   - Prueba con bandera de módulo **apagada** (cero impacto en clientes existentes) y **encendida**.
   - Prueba de error de red / servicio externo caído (POS nunca se bloquea).

---

## 3. Estrategia de migraciones seguras y recuperación (Rollback)

1. **Migraciones estrictamente aditivas:**
   - Numeración secuencial en `packages/db/migrations/` a partir de `0034_*`.
   - Solo `CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` con valores `NULL` o `DEFAULT` seguros, e índices por `(organization_id, branch_id, ...)`.
   - Prohibido `DROP TABLE`, `DROP COLUMN` o `TRUNCATE` sobre datos existentes.
2. **Aislamiento por bandera comercial (`SAAS_MODULE_CATALOG`):**
   - Cada módulo V4 nace desactivado para organizaciones existentes.
   - Si una fase presenta incidencia en piloto, se desactiva instantáneamente su bandera por sucursal u organización desde `/plataforma`, preservando saldos, pedidos, historial y evidencia.
3. **Reversión de código:**
   - Cada fase se desarrolla en rama aislada o commit atómico verificable con `git revert <commit>` sin pérdida de datos previos.
   - Respaldo previo del snapshot/BD antes de aplicar cualquier migración en entorno de pruebas.
