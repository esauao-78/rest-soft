# Plan de Piloto Escalonado en Mazatlán y Salida Comercial (Fase 16)

## 1. Objetivo y Alcance
Validar **Mesa Norte** en operación real controlada con **3 a 5 restaurantes voluntarios de Mazatlán** antes de abrir la comercialización pública, asegurando cero diferencias contables sin explicar, cero fugas entre empresas y plan de contingencia probado.

> [!CAUTION]
> **Compuerta obligatoria:** Ningún restaurante pasa a operación real ni se publica en producción sin **autorización expresa por escrito** del dueño del proyecto y del restaurante participante.

---

## 2. Restaurantes Voluntarios del Piloto (Cohorte Mazatlán)

| # | Restaurante Voluntario | Giro / Perfil | Sucursales | Etapa Inicial | Responsable de Soporte |
|---|---|---|---|---|---|
| 1 | Mariscos Brisa del Puerto | Servicio en mesa + terraza + domicilio | 2 | Ensayo con datos | Equipo Mesa Norte (L1/L2) |
| 2 | Taquería El Malecón | Alta rotación mostrador + mesa + envío | 1 | Alta asistida | Equipo Mesa Norte (L1) |
| 3 | Café Olas Altas | Cafetería + modificadores + carta QR | 1 | Alta asistida | Equipo Mesa Norte (L1) |
| 4 | Sushi Pacífico Sur | Cocina fría/caliente (KDS) + plataformas | 1 | Alta asistida | Equipo Mesa Norte (L2) |

---

## 3. Fases del Piloto por Restaurante

### Etapa A · Alta Asistida e Importación de Carta (Días 1–2)
1. Creación de empresa y sucursal con límites y zona horaria `America/Mazatlan`.
2. Importación masiva de carta por CSV (`/administracion/productos`) con precios Mesa/Domicilio y % automático de Plataformas.
3. Carga de insumos, mermas, recetas principales y configuración de salas/mesas.
4. Alta de usuarios por rol con PIN individual.

### Etapa B · Capacitación y Ensayo con Datos de Prueba (Días 3–4)
1. Capacitación práctica de 60 minutos por rol (Meseros, Caja, Cocina, Gerencia) usando [MANUALES_POR_ROL.md](./MANUALES_POR_ROL.md).
2. Ejecución obligatoria del **Simulacro Integral de 10 pasos**:
   - Apertura de caja → Pedido mixto → Preparación KDS → Desconexión simulada → Reimpresión → Descuento → Cobro → Reembolso → Factura CFDI sandbox → Cierre ciego.
3. Cuadre contra hoja de control independiente (`$0.00` diferencia sin explicar).

### Etapa C · Turno Supervisado en Vivo con Plan de Contingencia (Día 5)
- **Requisito previo:** Autorización expresa registrada en `/plataforma/piloto`.
- Soporte presencial/remoto dedicado durante todo el turno.
- **Plan de contingencia activo:** Comandas en papel foliadas + calculadora/hoja de respaldo en caja + procedimiento manual de cocina ante caída de internet o impresora.

### Etapa D · Evaluación y Decisión de Lanzamiento
- Comparación total de ventas, descuentos, propinas, reembolsos, inventario y CFDI contra registros independientes del restaurante.
- **Criterios de aprobación (Go / No-Go):**
  - `0` diferencias monetarias sin explicar.
  - `0` fugas de datos entre empresas.
  - `0` incidencias críticas abiertas.
  - Revisión legal/fiscal aprobada de los documentos en [LEGAL_Y_POLITICAS_BORRADOR.md](./LEGAL_Y_POLITICAS_BORRADOR.md).
