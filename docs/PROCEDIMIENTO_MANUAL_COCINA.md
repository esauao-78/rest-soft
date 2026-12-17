# Procedimiento Manual para Cocina y Barra en Contingencia sin Internet

Este procedimiento aplica cuando la sucursal pierde conectividad a internet y opera temporalmente en **modo contingencia offline** (Mesa Norte · Fase 07).

## 1. Declaración de contingencia
1. El gerente o cajero principal confirma el estado **`Modo sin internet`** en `/operacion/impresion`.
2. Se avisa verbalmente a **Salón, Cocina y Barra** que las comandas digitales no viajarán al KDS mientras dure el corte.
3. Ningún mesero debe asumir que un pedido con etiqueta **`Pendiente de envío — NO enviado a cocina`** llegó a cocina.

## 2. Captura de pedidos y comandas físicas foliadas
1. Utilizar el block de comandas físicas foliadas con copia carbón (mantener al menos 2 blocks de respaldo en caja).
2. Anotar: **folio físico**, **hora**, **mesa o canal**, **mesero**, **platillos/bebidas**, **modificadores/alergias** y **ronda**.
3. Entregar original en la estación correspondiente (**Cocina** o **Barra**) y conservar copia en **Caja**.
4. Capturar los pedidos en el equipo autorizado dentro de `/operacion/impresion` → **Contingencia Offline (IndexedDB)** para mantener respaldo local con `Idempotency-Key`.

## 3. Política de caja en contingencia
- **Un solo dispositivo autorizado:** únicamente el equipo Windows registrado como `authorizedCashDeviceId` (por defecto `CAJA-WIN-PRINCIPAL`) puede cobrar en contingencia.
- **Solo efectivo:** está estrictamente prohibido simular aprobaciones de tarjeta bancaria sin conexión. Si una terminal externa independiente tiene datos móviles propios, se registra como pago manual con folio una vez restablecida la conexión.

## 4. Reconexión y conciliación
1. Al regresar el servicio de internet, pulsar **Sincronizar con servidor** en `/operacion/impresion` → **Contingencia Offline**.
2. Verificar que cada operación cambie de *Pendiente de envío* a **Sincronizado** con su folio definitivo (el uso de `Idempotency-Key` garantiza que reintentar nunca duplica pedidos).
3. Conciliar las comandas físicas ya entregadas marcándolas directamente como entregadas para evitar preparar platillos dos veces.
4. Confirmar cualquier trabajo de impresión en **`Estado incierto (verificar papel)`** revisando físicamente la impresora antes de emitir una reimpresión marcada (`*** REIMPRESION #N ***`).

## 5. Nota sobre coordinación multi-dispositivo sin internet
Si en el futuro una sucursal requiere sincronización sin internet entre múltiples tablets/meseros a través de red local (LAN), se implementará y probará como **subentrega independiente con servicio local de red** antes de ofrecer esa capacidad en operación real.
