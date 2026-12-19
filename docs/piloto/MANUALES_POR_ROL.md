# Manuales Operativos por Rol y Guía de Capacitación · Mesa Norte

Este documento sirve como guía rápida de capacitación para cada perfil durante el piloto en Mazatlán (3–5 restaurantes voluntarios).

---

## 1. Dueño del Restaurante (`owner`)
- **Alcance:** Acceso total a todas sus sucursales, finanzas, equipo, suscripción y configuración.
- **Tareas clave:**
  1. Revisar alta guiada en `/configuracion/alta-guiada` (sucursal, zonas, mesas, catálogo, equipo).
  2. Configurar usuarios, roles y **PIN de autorización individual** en `/configuracion/equipo`.
  3. Validar catálogo, recetas, mermas y márgenes en `/administracion/productos` y `/administracion/inventario`.
  4. Consultar rentabilidad neta (descontando promociones y COGS) y mapa de calor de mesas en `/administracion/finanzas`.
  5. Gestionar suscripción y sucursales contratadas en `/administracion/suscripcion`.

## 2. Gerente de Sucursal (`manager`)
- **Alcance:** Operación diaria de las sucursales asignadas y autorización de excepciones.
- **Tareas clave:**
  1. Autorizar con PIN anulaciones posteriores a envío, descuentos excepcionales y reembolsos.
  2. Supervisar tiempos de cocina (KDS) y alertas de impresión/contingencia en `/operacion/impresion`.
  3. Revisar arqueo ciego de cierre de caja y cuadrar diferencias contra efectivo/voucher físico.

## 3. Mesero (`waiter`)
- **Alcance:** Toma de pedidos en salón, envío de rondas a cocina y solicitud de cuenta.
- **Tareas clave:**
  1. Abrir mesa desde `/operacion/mesas`, asignar comensales y capturar productos con modificadores/extras.
  2. Enviar ronda a cocina (las líneas quedan congeladas con precio del instante).
  3. Usar etiquetas de venta (`VIP`, `Cumpleaños`, `Sin picante`) cuando aplique.
  4. Solicitar precuenta o dividir cuenta por personas/productos sin alterar precios.

## 4. Cajero (`cashier`)
- **Alcance:** Apertura de turno, cobros parciales/mixtos, propinas, descuentos autorizados y cierre ciego.
- **Tareas clave:**
  1. Abrir turno con fondo inicial en `/operacion/caja`.
  2. Cobrar cuentas completas, pagos mixtos (efectivo + tarjeta) o **cierre parcial por productos**.
  3. Vincular cliente para acumular puntos y aplicar descuento automático si corresponde.
  4. Realizar cierre ciego declarando efectivo contado antes de ver la diferencia esperada.

## 5. Cocina / Barra (`kitchen`)
- **Alcance:** Pantalla KDS (`/operacion/cocina`) sin precios visibles.
- **Tareas clave:**
  1. Avanzar comandas por estación: `Recibido → En preparación → Listo → Entregado`.
  2. Ante corte de red o fallo de impresora térmica, activar el procedimiento manual ([PROCEDIMIENTO_MANUAL_COCINA.md](../PROCEDIMIENTO_MANUAL_COCINA.md)).

## 6. Almacén (`inventory`)
- **Alcance:** Insumos, mermas, proveedores, compras, conteo físico y traspasos (`/administracion/inventario`).
- **Tareas clave:**
  1. Registrar compras de proveedores (actualizan existencias y costo promedio ponderado automáticamente).
  2. Registrar mermas y conteos físicos semanales comparando contra el consumo teórico de recetas.

## 7. Contabilidad (`accounting`)
- **Alcance:** Estado de resultados, bancos, conciliación y facturación CFDI 4.0 (`/administracion/finanzas`, `/administracion/pagos-cfdi`).
- **Tareas clave:**
  1. Conciliar movimientos bancarios y gastos con fecha de vencimiento.
  2. Emitir CFDI 4.0 individuales, atender autofacturación (`/facturar`) y generar Factura Global mensual excluyendo tickets ya facturados.

## 8. Repartidor (`driver`)
- **Alcance:** Entregas asignadas en `/operacion/reparto`.
- **Tareas clave:**
  1. Confirmar salida a reparto y entrega en domicilio del cliente con dirección y teléfono verificados.
