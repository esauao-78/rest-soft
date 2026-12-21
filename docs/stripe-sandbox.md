# Restia y Stripe en el entorno de pruebas

## Activación local

Usa una base de datos de desarrollo con empresas de prueba. Los eventos válidos modifican la licencia local. El adaptador se desactiva en producción. La autorización OAuth de Codex no proporciona credenciales al proceso de NestJS.

1. Instala las dependencias del monorepo con `pnpm install --frozen-lockfile`. Usa Node 20 o superior y pnpm 10.34.9.
2. En [Stripe CLI](https://docs.stripe.com/stripe-cli/use-cli), autentícate con `stripe login` y selecciona el entorno de prueba de Restia. Mantén abierta esta terminal en modo de prueba.

```powershell
stripe listen --events invoice.paid,invoice.payment_failed,customer.subscription.created,customer.subscription.updated,customer.subscription.deleted --forward-to http://localhost:4000/api/v1/webhooks/stripe
```

3. Inyecta en el entorno privado de la API `STRIPE_SECRET_KEY` (clave sk_test_ de Restia) y `STRIPE_WEBHOOK_SECRET` (whsec_ de ese listener). No copies secretos al repositorio, a la web, al chat ni al historial de comandos. No uses las claves del formulario de configuración global para esta integración.
4. Configura el resto de variables de la API como en este ejemplo de PowerShell. El identificador de portal corresponde al sandbox de Restia.

```powershell
$env:RESTIA_STRIPE_SANDBOX = 'true'
$env:RESTIA_STRIPE_WEB_ORIGIN = 'http://localhost:3000'
$env:RESTIA_STRIPE_TAX = 'true'
$env:RESTIA_STRIPE_PORTAL_CONFIG = 'bpc_1UoxNWIqZGT2mJBR1NPynES9'
pnpm dev:api
```

5. En otra terminal sin secretos, ejecuta `pnpm dev`. Entra como propietario en http://localhost:3000/administracion/suscripcion.

## Comprobación manual

- Elige el plan, sucursales y cupón antes de iniciar Checkout. La cuota es mensual, en MXN, y se inicia al pagar aunque reste prueba local. El importe ya incluye el descuento recurrente. Stripe Tax parte del neto y calcula según la dirección y la configuración fiscal del sandbox. La cifra de IVA local es una estimación. Con RESTIA_STRIPE_TAX=false se cobra el total local con IVA incluido.
- Completa Checkout con un [método de prueba](https://docs.stripe.com/testing). Actualiza la vista al recibir el webhook. Comprueba la factura en el portal y la renovación en Restia. Si abandonas Checkout, reanúdalo o descártalo desde la misma pantalla.
- El portal permite actualizar métodos de pago, consultar facturas de suscripción y cancelar al final del periodo. No reemplaza el timbrado CFDI. No se han implementado facturas manuales.
- Vincula el restaurante de prueba mediante Connect. Cuando la capacidad de tarjeta esté activa, prueba un cargo directo de 20 MXN. Verifica el pago en la cuenta conectada. Esta prueba no genera pedidos ni ventas de caja. El alta supone México. El cobro de pedidos reales, la conciliación y los reembolsos quedan fuera de este flujo.
- La ruta firmada recibe solo eventos de la plataforma. El simulador local se deshabilita con el sandbox activo. No publiques el servicio local ni envíes eventos de producción.

## Verificación automatizada

Ejecuta `pnpm --filter @mesa-norte/api test` y `pnpm --filter @mesa-norte/api typecheck`, además de `pnpm --filter @mesa-norte/web typecheck` en un entorno de pruebas aislado sin credenciales reales. Las pruebas del SDK usan respuestas simuladas y firmas efímeras.
