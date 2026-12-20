# Línea Base y Pruebas de Regresión · RESTIA V3 (Fase 33)

- **Fecha de ejecución:** 2026-12-20
- **Commit base:** `ff79683` (`feat/restia-v2` / `origin/main`)
- **Entorno:** Windows PowerShell 5.1, pruebas aisladas en memoria/sandbox (sin conexión a producción, sin cargos, sin envíos reales).

---

## 1. Comandos ejecutados y resultados reales

| Comando | Resultado | Detalle |
|---|---|---|
| `pnpm typecheck` | **OK (6/6 paquetes)** | `packages/contracts`, `packages/db`, `apps/api`, `apps/web`, `apps/worker`, `apps/print-agent` sin errores TS. |
| `pnpm lint` | **OK (0 errores, 1 warning previo)** | Warning preexistente no bloqueante en `apps/web/src/components/floor/AuthenticatedFloorShell.tsx:138` (`useEffect` missing dep `router`). |
| `pnpm test` | **OK (35/35 pruebas)** | `apps/api`: **24/24** (4.63 s); `apps/web`: **9/9** (5.56 s); `apps/worker`: **1/1**; `apps/print-agent`: **1/1**. |

---

## 2. Cobertura verificada en la suite automatizada actual

- **Aislamiento multiempresa, roles y revocación (Fase 02):** Verificado en pruebas.
- **Catálogo CSV, modificadores y plano (Fase 03):** Verificado en pruebas.
- **Pedidos, congelación de precio, traslado y concurrencia (Fase 04):** Verificado en pruebas.
- **KDS cocina/barra y cancelación (Fase 05):** Verificado en pruebas.
- **Caja, cobro mixto, arqueo ciego y propina fuera de ventas (Fase 06):** Verificado en pruebas.
- **Impresión ESC/POS y reconexión offline (Fase 07):** Verificado en pruebas.
- **Inventario, recetas, mermas, última porción, CPP (Fase 08):** Verificado en pruebas.
- **Finanzas, flujo, bancos y CxC/CxP (Fase 09):** Verificado en pruebas.
- **CRM y reservas (Fase 10):** Verificado en pruebas.
- **Tienda pública, Carta QR y reparto (Fase 11):** Verificado en pruebas.
- **WhatsApp IA y 4 agentes internos (Fase 12):** Verificado en pruebas (simulado).
- **Mercado Pago sandbox y CFDI 4.0 sandbox (Fase 13):** Verificado en pruebas (simulado).
- **Suscripciones SaaS y MFA `/plataforma` (Fase 14):** Verificado en pruebas.
- **Seguridad, salud, respaldo cifrado, carga 10x5 y rollback (Fase 15):** Verificado en pruebas (simulado).
- **Piloto y cuadre de 10 pasos (Fase 16):** Verificado en pruebas (simulado).
- **RH Base, catálogo modular y bloqueo 403 (Fase 17B):** Verificado en pruebas.
- **Reloj checador PIN/QR 30s/offline (Fase 18):** Verificado en pruebas.
- **Horarios nocturnos, traslapes, vacaciones, propinas deterministas, CFDI 1.2 sandbox (Fases 19–21):** Verificado en pruebas.
- **Portal del empleado PWA, step-up OTP, bloqueo tablet compartida y baja documental (Fase 22):** Verificado en pruebas.
- **Costeo avanzado Caso A / Caso B ponderado / cero impacto en Finanzas (Fase 28A):** Verificado en pruebas.

---

## 3. Fallos previos y elementos NO verificables en esta fase

- **Warning previo en ESLint:** `AuthenticatedFloorShell.tsx:138` (no crítico, se conserva intacto por alcance de auditoría).
- **No verificable en runtime aislado (marcado como pendiente):**
  1. Integración viva contra PostgreSQL 16 y Redis 7 (no hay `pg`/`ioredis` en `package.json`).
  2. Permisos reales de la App Meta (Facebook/Instagram), cuenta de Zernio, Resend Broadcasts y Facturama Multiemisor real.
  3. Compilación de migraciones `0014`–`0022` contra una instancia real de PostgreSQL (solo inspeccionadas estáticamente).
  4. Pruebas E2E en navegador móvil/tablet/desktop (`390×844`, `1024×768`, `1440×900`) — no ejecutadas en esta auditoría de solo lectura.
