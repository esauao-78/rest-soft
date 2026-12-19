# Estado del Proyecto · Mesa Norte (Plataforma SaaS para Restaurantes de México)

Última actualización: 2026-12-18
Documento maestro de referencia: [MAESTRO_RESTAURANTES.md](../MAESTRO_RESTAURANTES.md)

## Resumen de avance

- **Fase activa:** Fase 16 · Piloto y salida comercial (todas las fases completadas)
- **Estado de la fase activa:** **Aprobada · Publicada en GitHub para despliegue en EasyPanel**
- **Última instrucción de aprobación registrada:** `ya quedo quiero que este todo en produccion y poder ya subir a mi vps para tenerlo en produccion` / `haz git push ... https://github.com/esauao-78/rest-soft` (2026-12-19)
- **Próximo paso autorizado:** Configurar secretos reales y dominios HTTPS directamente en EasyPanel para el despliegue en VPS.

## Matriz de las 16 fases

| Fase | Nombre | Dependencias | Estado | Reporte |
|---|---|---|---|---|
| 01 | Prototipo navegable del salón | Ninguna | **Aprobada** | [docs/fases/01.md](./fases/01.md) |
| 02 | Identidad, datos y aislamiento | Fase 01 aprobada | **Aprobada** | [docs/fases/02.md](./fases/02.md) |
| 03 | Catálogo, salón y configuración | Fase 02 aprobada | **Aprobada** | [docs/fases/03.md](./fases/03.md) |
| 04 | Pedidos y comandas persistentes | Fase 03 aprobada | **Aprobada** | [docs/fases/04.md](./fases/04.md) |
| 05 | Cocina en tiempo real (KDS) | Fase 04 aprobada | **Aprobada** | [docs/fases/05.md](./fases/05.md) |
| 06 | Caja y control de ventas | Fase 04 aprobada | **Aprobada** | [docs/fases/06.md](./fases/06.md) |
| 07 | Impresión y contingencias | Fases 05 y 06 aprobadas | **Aprobada** | [docs/fases/07.md](./fases/07.md) |
| 08 | Recetas, proveedores e inventario | Fase 06 aprobada | **Aprobada** | [docs/fases/08.md](./fases/08.md) |
| 09 | Gastos, finanzas y reportes | Fases 06 y 08 aprobadas | **Aprobada** | [docs/fases/09.md](./fases/09.md) |
| 10 | Clientes, fidelización y reservas | Fase 04 aprobada | **Aprobada** | [docs/fases/10.md](./fases/10.md) |
| 11 | Tienda, QR y reparto | Fases 03, 04 y 10 aprobadas | **Aprobada** | [docs/fases/11.md](./fases/11.md) |
| 12 | WhatsApp y agentes de IA | Fases 04, 10 y 11 aprobadas | **Aprobada** | [docs/fases/12.md](./fases/12.md) |
| 13 | Pagos del restaurante y CFDI | Fase 06 aprobada | **Aprobada** | [docs/fases/13.md](./fases/13.md) |
| 14 | Suscripciones y panel del propietario SaaS | Fases 02 y 13 aprobadas | **Aprobada** | [docs/fases/14.md](./fases/14.md) |
| 15 | Seguridad, despliegue de prueba y recuperación | Fases 01–14 aprobadas | **Aprobada** | [docs/fases/15.md](./fases/15.md) |
| 16 | Piloto y salida comercial | Fase 15 aprobada | **Aprobada** | [docs/fases/16.md](./fases/16.md) |

## Decisiones técnicas registradas

1. **Monorepo `pnpm` + TypeScript estricto:** Se inicializó `pnpm-workspace.yaml` con `apps/web` (Next.js 15.3.2, React 19, Tailwind CSS v4, Lucide React) y `packages/contracts` (tipos compartidos, interfaz `FloorDataSource` y manejo monetario en centavos MXN enteros).
2. **Identidad visual propia «Mesa Norte»:** Paleta `#F6F7F9` (fondo), `#FFFFFF` (superficies), `#162A32` (texto principal), `#103D40` (navegación verde petróleo) y `#BD400D` (CTA naranja tostado con texto blanco). Estados de mesa con color, icono y texto explícito.
3. **Fuente de datos local intercambiable:** `LocalDemoDataSource` persiste cambios en `localStorage` (`mesa-norte:floor:demo:v1`) e implementa `FloorDataSource`, lista para sustituirse en Fase 02 por la API REST `/api/v1` sin reescribir la UI.
4. **Cero enlaces muertos:** La navegación solo expone las funciones activas de la Fase 01 (`Mesas`, `Guía rápida`, `Restablecer demo`). No hay indicadores ficticios de sincronización ni simulación de cobros.
5. **Entorno local y comandos raíz:** Expuestos `pnpm dev`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:e2e` y `pnpm build`. Se incluyó `.env.example` sin secretos y Git local inicializado sin publicación remota.
6. **Ajustes solicitados en revisión de Fase 01:**
   - **Plano en cuadrícula compacta e interactiva:** celdas compactas (`96 px`) con formas reales (**Cuadrada** y **Redonda**) y tamaños (`Chica`, `Mediana`, `Grande`). Al seleccionar cualquier cuadro vacío (`+`) se crea una nueva mesa; el modo **«Editar plano»** permite editar o eliminar mesas libres.
   - **Creación de nuevas salas (`+ Nueva sala`):** permite agregar salas personalizadas (ej. `Barra`, `Salón VIP`, `Jardín`) que abren inmediatamente con su cuadrícula vacía lista para crear mesas cuadradas o redondas, y eliminar salas personalizadas vacías.
   - **Panel de pedidos ampliado con Descuento, Cupón y Promociones:** panel derecho ampliado a `460 px` (`500 px` en `2xl`) con soporte para descuentos por porcentaje o monto fijo, cupones de demostración (`BRISA10`, `MAZATLAN50`, `VIP15`) y promociones rápidas (`Hora Feliz`, `Cumpleañero`, `Promo Mariscos`), recalculando subtotal, descuento, total y saldo en centavos MXN enteros. Todo persiste en `localStorage` y se restaura con **«Restablecer demo»**.

## Errores encontrados y solucionados (Fase 01)

1. **Node v26 + jsdom `localStorage` en Vitest:** Node 26 expone un stub experimental de `localStorage` que rompe `window.localStorage.clear()` en jsdom. Solucionado agregando un polyfill en memoria en `apps/web/src/test/setup.ts`.
2. **Selector ambiguo de `role="dialog"` en prueba de React Testing Library:** En jsdom (sin media queries CSS), los contenedores responsivos coexistían con el modal de confirmación. Solucionado usando `getByRole('dialog', { name: /Restablecer demostración/i })`.
3. **Ajustes visuales detectados en prueba de navegador:**
   - Corregido texto en estado vacío de búsqueda entre zonas (decía «botón azul» cuando el botón de acción es naranja tostado).
   - Ajustado el buscador en móvil (`390×844`) a ancho completo para evitar recorte del placeholder.
   - Ocultado el badge de turno en el encabezado por debajo de `xl` para evitar compresión en tablet (`1024×768`).

## Funcionalidades pendientes (previas a publicación comercial real)

- Revisión legal y fiscal profesional de los borradores en `docs/piloto/LEGAL_Y_POLITICAS_BORRADOR.md`.
- Credenciales reales autorizadas de Clerk, Stripe Billing (producción), Mercado Pago (producción), PAC CFDI + CSD reales, WhatsApp Cloud API / Evolution API y OpenAI / Gemini; prueba física con impresora térmica; despliegue en VPS EasyPanel (PostgreSQL 16 + Redis 7 + migraciones `0001`–`0015` + bucket S3/R2 externo) y prueba sostenida de 15 minutos antes de activar restaurantes reales.
