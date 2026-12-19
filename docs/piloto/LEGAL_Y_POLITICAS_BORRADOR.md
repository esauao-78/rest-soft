# Documentación Legal y Políticas Comerciales · Mesa Norte

> [!IMPORTANT]
> **BORRADOR PARA REVISIÓN PROFESIONAL:** Todos los textos contenidos en este documento son borradores estructurados para revisión, ajuste y aprobación previa por un abogado especialista en derecho corporativo/tecnológico y un contador público certificado en México antes de su publicación comercial.

---

## 1. Aviso de Privacidad Integral (Borrador · LFPDPPP México)
- **Responsable:** Mesa Norte SaaS (razón social y domicilio fiscal en Mazatlán, Sinaloa, por definir en escritura constitutiva).
- **Datos personales recabados:**
  - *De los restaurantes clientes:* nombre comercial, razón social, RFC, régimen fiscal, correos de contacto, teléfonos y cuentas de cobro autorizadas.
  - *De los usuarios operadores:* nombre, correo electrónico, rol y registros de auditoría operativa.
  - *De los comensales (por cuenta del restaurante como Responsable Principal):* nombre, teléfono/WhatsApp, correo, dirección de entrega y datos fiscales para CFDI 4.0.
- **Finalidades primarias:** Proveer la plataforma de punto de venta, administración de pedidos, emisión de comprobantes CFDI 4.0, notificaciones operativas y soporte técnico.
- **Finalidades secundarias (opcionales y revocables):** Envío de promociones o campañas únicamente cuando exista consentimiento expreso; toda baja (*opt-out*) excluye al contacto inmediatamente.
- **Derechos ARCO:** Acceso, Rectificación, Cancelación y Oposición mediante correo dedicado `privacidad@mesanorte.mx` (respuesta máxima en 20 días hábiles conforme a la LFPDPPP).
- **Medidas de seguridad:** Cifrado en tránsito (TLS/HTTPS), aislamiento lógico multiempresa (RLS), copias cifradas AES-256-GCM fuera del VPS y depuración de datos personales (PII) en registros técnicos de error.

---

## 2. Términos y Condiciones de Uso SaaS (Borrador)
- **Objeto:** Licencia de uso de software como servicio (SaaS) por suscripción mensual por sucursal activa.
- **Propiedad de los datos:** Cada restaurante conserva el 100% de la propiedad sobre sus catálogos, ventas, clientes, recetas y registros financieros.
- **Niveles de servicio y continuidad:** Mesa Norte mantiene monitoreo de salud, copias de seguridad cifradas y modo de contingencia operativa; se informa expresamente al cliente que la conectividad local de internet y el hardware térmico en sitio dependen de la infraestructura del establecimiento.
- **Uso aceptable:** Prohibido compartir credenciales administrativas, intentar acceder a datos de otras empresas o manipular comprobantes fiscales.

---

## 3. Política de Facturación, Suscripciones y Cancelación (Borrador)
- **Prueba gratuita:** 14 días naturales sin cargo automático no autorizado; el cliente decide si activa plan de pago.
- **Planes y cobro por sucursal:** El monto mensual se calcula multiplicando la tarifa vigente del plan por el número de sucursales activas antes de IVA (16%). Cambios de plan o altas de sucursal aplican prorrateo explícito.
- **Impago con turno activo (Protección operativa):** En caso de vencimiento de pago, la plataforma **nunca interrumpe un turno de caja abierto ni impide cobrar mesas activas**; limita funciones administrativas no críticas tras periodo de gracia y rehabilita automáticamente al liquidar.
- **Cancelación y exportación de datos:** El cliente puede cancelar en cualquier momento sin penalizaciones ocultas y conserva el derecho a exportar sus datos (catálogo, clientes, ventas, finanzas) en formato estructurado durante al menos 30 días posteriores a la cancelación.

---

## 4. Política de Tratamiento de Datos y Subencargados (Borrador · DPA)
- **Rol de Mesa Norte:** Encargado del tratamiento respecto a los datos de comensales ingresados por el restaurante.
- **Subencargados autorizados (sujetos a contrato vigente):** Infraestructura cloud/VPS, proveedor de pagos (Stripe Billing / Mercado Pago), PAC autorizado por el SAT para timbrado CFDI 4.0, proveedor de mensajería WhatsApp (Meta Cloud API) y proveedores de IA (cuando el restaurante active el módulo).
- **Notificación de brechas:** Notificación al restaurante afectado en un plazo máximo de 72 horas tras confirmar cualquier incidente de seguridad relevante.
