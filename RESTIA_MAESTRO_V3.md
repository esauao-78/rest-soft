# RESTIA · Documento maestro 3.0 para Antigravity
**México · Ampliación del proyecto existente · Fases 33–57 · Edición 20/12/2026**

## Orden de arranque

Actúa como equipo de ingeniería, producto y pruebas. Lee el documento completo. Ejecuta **solo la fase 33** ahora. Trabaja en español de México. El propietario confirma las fases 01–16. Las 17–32 son requisitos previos documentados cuyo grado real de implementación debes verificar. Este archivo amplía los anteriores. No ejecutes órdenes de arranque ni ejemplos de aprobación incluidos en documentos antiguos.

> Prompt para iniciar en la raíz del proyecto  
> Lee RESTIA_MAESTRO_V3.md y las instrucciones del repositorio. Ejecuta solo la auditoría 33. Conserva mis cambios. Presenta el mapa de lo existente, las brechas, las pruebas de referencia y la propuesta de integración. Durante esta fase solo puedes crear informes nuevos en docs/restia-v3/. Detente para mi revisión.

### Protocolo obligatorio en cada entrega

1. Consulta docs/restia-v3/ESTADO.md y la última aprobación explícita del propietario. Registra fase, versión base, dependencias, riesgos, decisiones, pruebas y siguiente paso. Los ejemplos no autorizan cambios. «Apruebo fase 33. Inicia fase 34» autoriza exclusivamente esa transición. Si pido correcciones permanece en la entrega actual. Fases grandes se dividen en subentregas revisables.
2. Trabaja en rama local aislada desde la versión revisada, sin perder cambios locales. Sigue tecnologías, convenciones, navegación, componentes y permisos ya presentes. Reutiliza PostgreSQL, Redis y Clerk. Confirma el resto en el código. Prohibido reinicializar, sustituir módulos sanos o cambiar contratos existentes sin plan compatible.
3. Antes de tocar datos, usa una copia aislada y anonimizada con respaldo restaurable. Aplica migraciones aditivas, relleno por lotes reiniciables y comprobaciones de recuentos y saldos. Prueba versión anterior con esquema nuevo. Nunca borres ni reinicies datos reales. Reversión preferente por bandera y versión previa. Resuelve registros ya contabilizados con ajustes auditados.
4. Entrega cada función apagada por defecto y activable por plan, empresa y sucursal. Primero simulación, después sandbox y piloto autorizado. Ninguna aprobación técnica permite desplegar, contratar, timbrar, presentar declaraciones, importar datos reales, enviar mensajes o publicar contenido real. Pide autorización específica antes de la primera activación real de cada canal y ámbito. Las automatizaciones posteriores solo pueden actuar dentro de las reglas expresamente habilitadas.
5. Ejecuta pruebas de la fase y regresiones con comandos reales del repositorio. Comprueba tipos, lint, unitarias, migraciones, integración con PostgreSQL, navegador, compilación y restauración cuando corresponda. Repite con bandera apagada. Incluye roles, aislamiento, concurrencia, reintentos, errores y vistas 390×844, 1024×768 y 1440×900. Usa exclusivamente datos ficticios y servicios aislados.
6. Registra en docs/restia-v3/NN.md el cambio, archivos, migraciones, comandos, evidencia, resultados reales, comparativo con la línea base, URL de prueba, guía manual de 3–7 pasos, limitaciones y reversión. Etiqueta «simulado», «verificado en pruebas» o «pendiente». Un simulador no certifica la integración. Ante una regresión introducida, corrígela o revierte el cambio antes de avanzar. Termina con «Lista para revisión» o «Bloqueada» y detente.

## Diseño común

- Conserva una sola navegación. Finanzas ofrece análisis de gestión. Contabilidad presenta libros y periodos. Comparte datos y enlaces de origen. Facturación permanece accesible desde POS. Equipos vive en Operación. Marketing abre el CRM existente. No dupliques clientes, gastos, pagos, activos, empleados ni conectores.
- Empresa de Restia → entidades fiscales por RFC → sucursales asignadas por vigencia → centros de costos. Un RFC puede agrupar sucursales. Dentro de cada empresa lleva un libro independiente por entidad. Separa la facturación de las licencias de Restia de la de cada restaurante y sus nóminas. No compartas acceso por coincidencia de RFC entre clientes.
- Valida sesión, rol, sucursal, entidad y módulo en API, archivos, consultas, sockets, caché y workers. Emplea políticas por fila y referencias compuestas cuando sean compatibles. Dinero en decimal exacto o centavos según contrato, precisión fiscal separada, reglas de redondeo versionadas. Almacena UTC, fecha de operación local y fecha contable diferenciadas.
- Amplía permisos existentes. Cajero solicita factura de su venta. Contador prepara y revisa. Autorizador aprueba ajustes, cierres y cancelaciones. Técnico gestiona órdenes asignadas. Marketing accede solo a contactos y recursos permitidos. Gerente autoriza ofertas y automatización. Superadministrador gestiona licencias sin acceso global implícito a contenido privado. Aplica MFA para acciones sensibles y registra actor, fecha, motivo y valores previos y nuevos sin secretos.
- Catálogo propuesto de permisos comerciales: contabilidad.asistida, contabilidad.integral, contabilidad.sat, contabilidad.ia, contabilidad.despacho, fiscal.facturama, fiscal.autofactura, fiscal.descarga, equipos.mantenimiento, marketing.crm, marketing.email, marketing.whatsapp, marketing.creativo y marketing.social. Reutiliza equivalentes de V2. Configura dependencias, cuotas, excedentes, vencimiento y modo de consulta histórica. No alteres planes vigentes ni fijes precios sin aprobación.
- Eventos después de confirmar la transacción mediante bandeja de salida persistente. Bandeja de entrada deduplicada para notificaciones. Clave estable por empresa, entidad, operación, origen y versión. Protege contra peticiones simultáneas con restricciones únicas. Si el proveedor pudo aceptar una solicitud y no respondió, consulta su estado antes de reenviar. Si no puede verificarse, deriva a revisión. Conserva identificadores externos. Redis coordina colas, PostgreSQL conserva el historial. Una caída del servicio fiscal, IA o redes nunca detiene una venta ordinaria.
- Adaptadores separados para Facturama, descarga SAT, correo, WhatsApp, imágenes, Zernio y Meta. Credenciales solo de servidor en gestor de secretos, por entorno y alcance. Verifica autenticidad de eventos según proveedor. Usa archivos privados, acceso temporal y bitácoras sin datos sensibles. Presupuestos de uso por cliente, límites, reintentos con espera, alertas, cola de fallos y pausa de emergencia por módulo.

## Etapa I · Diagnóstico, contabilidad y facturación

### 33 · Auditoría sin cambios funcionales

Inspecciona repositorio, instrucciones, esquema, migraciones, dependencias, pruebas y contratos. Solo informes nuevos. No conectes producción ni ejecutes scripts con efectos laterales. Usa pruebas aisladas disponibles o señala bloqueo. Documenta versiones, archivos y rutas con evidencia. Busca especialmente fases 08, 09, 12–15, 21, 26, 27, 28, 29 y 31. No presupongas que una especificación equivale a código.

**Aceptación.** Entrega ESTADO.md, INVENTARIO.md, REGRESION.md y PLAN.md con matriz existente/parcial/ausente, diagrama de integraciones, saldos iniciales requeridos, diferencias de esquemas, plan de migración, recuperación y pruebas. Verifica login, cambio de sucursal, ticket, comanda, pago parcial, inventario, corte, gastos, reportes, facturación, nómina, CRM y suscripciones según existan. Identifica permisos reales de la app Meta sin exponer tokens. Expón fallos previos y qué no pudiste verificar. Detente.

### 34 · Motor contable y catálogo

Dos modalidades comerciales sobre un motor. Asistida genera propuestas revisables y exportables. Integral añade libros, cierres y herramientas fiscales. Crea ejercicios, periodos, monedas, entidades, series, centros, catálogo jerárquico editable y equivalencias SAT versionadas. Plantilla para caja, bancos, terminales y delivery por liquidar, clientes, inventarios de alimentos, bebidas y empaques, activos, depreciación, impuestos pendientes y efectivamente cobrados o pagados, proveedores, propinas, nómina, capital, ventas, devoluciones, costo de venta, merma, comisiones y gastos. Importa saldos de apertura desde CSV con vista previa, fecha de corte, auxiliares y validación. A partir de esa fecha evita recontabilizar históricos incluidos en apertura.

**Prueba.** Apertura con banco $60,000 e inventario $40,000 contra capital $100,000. Rechaza descuadre de $0.01, cuenta inactiva, duplicado, otro RFC o periodo cerrado. No publiques estados completos sin apertura y cobertura verificadas.

### 35 · Pólizas manuales y automáticas

Tipos apertura, ingreso, egreso, diario, ajuste, reversión y cierre. Estados borrador, pendiente, aprobado, contabilizado y revertido. Partida doble por entidad y moneda funcional, con líneas, referencia al origen, UUID cuando exista, soporte y regla utilizada. Contabilizar de forma atómica. Inmutabilidad posterior. Una corrección crea contrapartida vinculada. Reglas por vigencia y operación con simulador. Si falta configuración, enviar a bandeja de excepciones. La IA solo sugiere.

| Evento | Tratamiento propuesto para validar con el contador |
|---|---|
| Venta cobrada | Cargo a caja o cuenta por liquidar. Abonos a ventas e impuesto correspondiente. Separar propinas como obligación según política |
| Salida de insumos | Cargo a costo de venta y abono a inventario al reconocer el costo, enlazando consumo previo sin descontarlo otra vez |
| Compra a crédito | Inventario o gasto e impuestos aplicables contra proveedor. Liquidación y reclasificación al pagar |
| Terminal o delivery | Conciliar bruto, depósitos, comisiones, impuestos, devoluciones y diferencias contra cuenta puente |
| Nómina | Sueldos, cargas patronales, netos por pagar, retenciones y obligaciones por separado. El pago cancela el pasivo |
| Transferencia interna | Traspaso entre cuentas, sin ingreso duplicado |
| CFDI de venta ya registrada | Adjuntar evidencia a la operación. No volver a reconocer ingreso |

**Prueba.** Caso ficticio con tasa de prueba de 16%. Una venta en efectivo de $1,160 acredita $1,000 a ventas y $160 a IVA. Consumo de $350 contra inventario. Repetir evento, descargar XML y emitir global no duplica ingresos. Probar reembolso parcial, propina y cobro posterior. Configura tasas según producto y operación.

### 36 · Libro diario, mayor y auxiliares

Filtros por fecha, póliza, tercero, cuenta, UUID, sucursal y centro. Saldos inicial, cargos, abonos y final según naturaleza. Desde cada total navegar hasta línea, póliza, ticket y evidencia. Exportar PDF, Excel y CSV sin fórmulas inyectadas. **Prueba.** Conciliar mayor con diario y auxiliares. Las pólizas pendientes no afectan saldo oficial.

### 37A · Facturama Multiemisor y alta fiscal

Usa API Multiemisor de Facturama, también llamada API Lite. Verifica contrato, ambiente, condiciones de uso comercial, cobertura, gestión de folios y capacidades vigentes. No presupongas reventa ni servicios adicionales incluidos. Encapsula métodos para alta y renovación de CSD, emitir, consultar, obtener PDF/XML, cancelar y verificar estado. Documenta versión, ruta oficial y errores de cada operación antes de codificar.

Formulario por entidad con RFC, razón social, régimen, CP fiscal, establecimiento, CP de expedición por sucursal, series, folios, correo y logotipo. Solicita CSD .cer, .key y contraseña por canal protegido con autorización reforzada. No pedir e.firma para emitir con CSD. Valida correspondencia, vigencia y ambiente. Transfiere al proveedor desde backend sin persistir archivos ni contraseña cuando este los custodia. Redacta también respuestas de consulta, trazas y errores. Muestra vigencia, estado, alertas y renovación.

**Prueba.** Dos RFC de prueba, dos sucursales de uno de ellos, certificados cruzados, vencidos y contraseña errónea. Verifica aislamiento, selección de lugar de expedición y ausencia de secretos en navegador tras la carga, logs y base de datos.

### 37B · CFDI desde POS y autofactura

Crea panel fiscal, historial, receptor, catálogos SAT, unidad, clave de producto, objeto de impuesto, base, descuentos, traslados y retenciones, método y forma de pago y uso de CFDI. Recalcula con datos de venta. Verifica versión vigente de CFDI y reglas del emisor. Estados solicitado, en proceso, timbrado, rechazado, incierto, cancelación pendiente, cancelado y sustituido. Guarda UUID, XML original, PDF y acuses. Permite reenvío y descarga sin retimbrar.

Imprime QR con token aleatorio sin datos personales, vigencia configurable y mecanismo de asistencia. Portal público con marca, sin registro obligatorio, validación de ticket y datos fiscales necesarios. Correo opcional para entrega. Protege consultas y descargas, limita intentos y evita revelar otros tickets. Bloquea concurrencia entre caja, portal y global. Un fallo externo deja una solicitud rastreable.

**Prueba.** POS y QR solicitan simultáneamente la misma venta. Solo una emisión. Simula timeout tras aceptación, recuperación, ticket ajeno, token vencido y reenvío. Comprueba que timbrar no vuelve a cobrar.

### 37C · Ciclo fiscal avanzado, nómina y timbres

Agrega factura global con previsualización de operaciones elegibles, periodicidad, periodo y exclusiones. Si un ticket ya está en una global, deriva al flujo de corrección fiscal validado. Incluye notas de crédito, pagos parciales y complementos, motivos de cancelación, aceptación cuando corresponda, seguimiento, sustitución y documentos relacionados. Distingue cancelar CFDI, devolver dinero y revertir contabilidad. Reutiliza RH 21A–C para nómina, si existe. Facturama timbra los datos autorizados. Nunca infieras que calcula retenciones o cuotas.

Superadministrador gestiona saldo proveedor, asignación por RFC y plan, recargas, costo y precio configurables, consumos, reservas, liberación, caducidad y alertas. Libro de movimientos conciliable con proveedor. No cobrar reintentos. Registrar folios comerciales separadamente de series fiscales. Si no hay API de saldo documentada, importar estado y marcar fecha de conciliación.

**Prueba.** Diez tickets, tres ya facturados, solo siete elegibles si cumplen condiciones. Complementos de $600 y $400 liquidan una operación de $1,000. Rechazo, cancelación pendiente, sustitución y recibo de nómina de prueba. Dos trabajadores compiten por un timbre disponible sin sobregiro. Validar casos con especialista antes de producción.

### 37D · CFDI recibidos y emitidos

Importación XML y ZIP acotada, validación segura sin entidades externas, deduplicación por entidad y UUID, verificación de emisor, receptor, estado y relaciones. Conector separado para descarga autorizada mediante SAT o proveedor compatible. Validar credenciales específicas y consentimiento para esa función antes de habilitarla. Solicitud, consulta, recuperación por lotes, conciliación y reanudación. No asumir que Facturama Multiemisor cubre descarga masiva externa. Clasifica por proveedor y concepto, coteja orden, recepción, factura y pago. Bandeja de diferencias y aprobación humana.

**Prueba.** XML repetido, CFDI ajeno, cancelado y compra previamente recibida. No duplicar inventario, gasto ni IVA. Un XML faltante queda pendiente.

### 38 · Bancos y conciliación

Importar CSV y Excel con mapeo y saldos. PDF solo con extracción comprobada y revisión. Conciliar uno a uno, agrupados y parciales por fecha, importe, referencia y tercero. Mantener pendientes sin forzar coincidencias. **Prueba.** Una liquidación bruta de $1,000, cargo total documentado de $30 y depósito de $970 dejan cuenta puente en cero. Importar dos veces no duplica el banco. Dos candidatos iguales exigen revisión.

### 39 · Clientes, proveedores y cartera

Reutiliza cuentas por cobrar y pagar, anticipos, notas de crédito, parcialidades, límites, vencimientos, antigüedad, estados de cuenta y alertas. Distingue deuda de documentos fiscales. **Prueba.** Crédito de $3,000 menos pago de $1,200 y nota de $300 deja $1,500. Un pago no aplicado permanece identificable.

### 40 · Activos y depreciaciones

Usa un identificador común con equipos. Alta, propiedad o arrendamiento, capitalización, fecha de uso, costo, valor residual, método, vida útil, traslado, baja y venta. Separa depreciación contable de deducción fiscal. Parámetros aprobados por contador. **Prueba.** Equipo de $60,000 sin residual a 60 meses lineales genera $1,000 por mes completo una sola vez. No depreciar después de baja. Equipo arrendado en mantenimiento no se capitaliza automáticamente.

### 41 · Balanza

Construye saldos iniciales, cargos, abonos y finales por cuenta y nivel, sin sumar padres dos veces. Comparar periodos, detectar anomalías y conciliar auxiliares. **Prueba.** Con apertura de 34 y solo la venta de 35, inventario $39,650, caja $1,160, bancos $60,000. Sumas de movimientos deudores y acreedores del caso de venta iguales a $1,510 por lado.

### 42 · Estados financieros

Balance general, resultados, flujo de efectivo y cambios en capital con comparativos y detalle. Etiqueta preliminar o revisado con responsable, fecha y cobertura. Distingue resultado de flujo, transferencias de ingresos y consolidación gerencial de libros fiscales separados. **Prueba.** En el caso de 41 activo $100,810 = pasivo $160 + capital inicial $100,000 + resultado $650. El efectivo aumenta $1,160. Verifica PDF y Excel.

### 43 · Impuestos y obligaciones

Papeles de trabajo por RFC, régimen, entidad federativa y vigencia. IVA por cobrar, cobrado, pendiente y acreditable, ISR, retenciones, cuotas, INFONAVIT, impuesto estatal, DIOT y calendario según aplicabilidad. Trazabilidad de pagos y ajustes. Nunca declarar con datos incompletos. **Prueba.** Caso de crédito con pago parcial aprobado por contador. Mostrar diferencias y fuente. Si falta regla vigente, bloquear cálculo definitivo.

### 44 · Contabilidad electrónica

Genera catálogo, balanza, pólizas, auxiliares de cuentas y folios cuando corresponda. Versiona equivalencias, XSD, nombres, empaquetado, reglas y ejercicio aplicables según SAT y Anexo 24 vigente. Validación local, reporte de errores y exportación. No presentar automáticamente. **Prueba.** Fixture válido e inválido, falta de código, periodo equivocado y folio relacionado. Guardar versión y evidencia de validación.

### 45 · Presupuestos y centros

Presupuesto por mes, sucursal, área y cuenta con versiones y desviaciones absolutas y porcentuales. Repartir gastos compartidos mediante bases documentadas. **Prueba.** $10,000 al 60/40 da $6,000 y $4,000 sin duplicar el gasto. Si presupuesto es cero mostrar diferencia absoluta.

### 46 · Integración con recetas

Reutiliza 28A–B cuando exista. Alterna supuestos, histórico y proyección. Vincula costos de ingredientes, nómina devengada, servicios, renta, depreciación y comisiones. Evita contar la misma compra como gasto y consumo. Excluye conceptos ya incluidos. Presenta costo de alimentos y bebidas, costo laboral, costo primo, EBITDA con conciliación, márgenes y equilibrio por mezcla, canal y sucursal. Mostrar fórmula, cobertura y fecha. **Prueba.** $75,000 fijos / 2,500 unidades = $30. Con variable $55 y venta neta $150, margen asignado 43.33%. Recalcular no genera póliza.

### 47 · Portal de despachos

Usa invitación Clerk por empresa y RFC, permisos y vencimiento. Tablero de cierres, solicitudes privadas, revisión, ajustes y exportación. Nunca combinar datos de clientes no autorizados. **Prueba.** Contador con dos empresas, revocar una y confirmar pérdida inmediata de acceso incluso por URL directa y trabajos pendientes.

### 48 · Contador IA

Consultas de solo lectura mediante funciones tipadas con permisos. Resumen de liquidez, rentabilidad, vencimientos y excepciones. Cada cifra indica fuente, fecha y si es preliminar. Sin SQL libre, secretos, pagos, cambios contables ni declaraciones. WhatsApp solo con vinculación segura y enlace al portal para detalle sensible. **Prueba.** Contrastar resultado $650 con el mayor. Bloquear pregunta sobre otro restaurante y reconocer datos incompletos.

### 49 · Intercambio contable

Plantillas CSV, Excel, XML y mapeos para CONTPAQi, Aspel COI, LibrePAQ y Alegra. Validar cada versión con archivo aceptado en sistema destino antes de anunciar compatibilidad. **Prueba.** Conciliar cuentas, importes y folios tras exportación y reimportación en entorno aislado. No prometer API sin autorización comprobada.

### 50 · Cierres

Lista de control de banco, caja, inventario, CFDI, impuestos, nómina, cartera, depreciación y pendientes. Cierre mensual, anual y apertura siguiente con bloqueo concurrente. Reapertura excepcional con motivo, doble autorización y nueva versión de reportes. **Prueba.** No permitir contabilizar en periodo cerrado. Reintentar cierre no duplica saldos. Ensayar recuperación completa y obtener validación profesional antes de liberar contabilidad integral.

## Etapa II · Mantenimiento de equipos como módulo independiente

### 51 · Equipos, ubicación y QR

Primero inspecciona V2 fase 26 y fase 40. Si hay datos, enlázalos por identificador y revisa duplicados de serie o etiqueta antes de migrar. Crea menú propio con tablero, inventario, ficha, calendario, órdenes, técnicos, proveedores, refacciones, garantías, documentos y reportes. Incluye refrigeradores, freidoras, hornos, campanas, aires, terminales, redes e impresoras. Soporta equipos sin activo contable y viceversa.

Ficha con foto, código interno, serie, marca, modelo, sucursal, ubicación, responsable, proveedor, compra, garantía, manuales, criticidad, contador de horas o ciclos, historial y estado. Estados disponible, requiere revisión, fuera de servicio, en reparación y retirado. QR revocable abre vista limitada para reportar falla con evidencia. Expediente y costos requieren sesión.

**Prueba.** Escanear un equipo en móvil, registrar avería, adjuntar foto, asignar responsable y verificar que otra sucursal no lo consulta. Traslado conserva historial. QR revocado no revela datos.

### 52 · Mantenimiento preventivo y correctivo

Plan por tiempo, horas o ciclos, recordatorios, calendario, garantía y escalamiento por criticidad. Orden con folio, diagnóstico, prioridad, técnico, plazo, cotización, aprobación por monto, mano de obra, piezas, evidencia antes/después, verificación y firma de cierre. Flujo reportada → asignada → autorizada → ejecución → verificación → cerrada, con espera de piezas y reapertura. Solo personal autorizado devuelve equipo a servicio. Para equipo crítico, alertar al responsable y ofrecer pausar productos afectados según procedimiento aprobado.

Integra checklist, repuestos, compras y proveedor, una sola salida de piezas y factura conciliada. Diferencia reparación de mejora capitalizable mediante aprobación contable. Mide costo por equipo, horas detenido, tiempo medio de reparación, tiempo entre fallas y cumplimiento preventivo. Sugiere reparar o sustituir con datos y supuestos, sin compras automáticas.

**Prueba.** Simula refrigerador detenido de 10:00 a 14:00, dos piezas de $150 y servicio externo de $700. Resultado 4 horas y $1,000 de costo operativo de mantenimiento. Registrar factura no duplica los $700. Dos ejecuciones del programador crean una orden por vencimiento. Próxima visita calculada y auditable.

## Etapa III · CRM, campañas y estudio creativo

### 53 · CRM y permisos de contacto

Integra V1 fase 10 y V2 fases 29 y 31. Utiliza ficha única dentro de cada negocio con historial de pedidos, reservas, canal, preferencias declaradas, puntos, cupones, visitas y gasto. Normaliza teléfono y correo, ofrece revisión de coincidencias y no fusiones entre empresas. Importación CSV con reporte de errores y fuente. Audiencias dinámicas por recencia, frecuencia, valor, sucursal, cumpleaños, productos y clientes inactivos. Mantén lista de exclusión por canal y restaurante.

Registra permiso por finalidad, canal, origen, fecha, versión del aviso y revocación. Comprar, facturar, reservar o subir una lista no implica autorización promocional. Nunca reutilices datos fiscales, de nómina o RH para segmentación. Habilita preferencias, baja sencilla, retención y solicitudes de privacidad. Valida requisitos mexicanos y contratos vigentes antes de producción.

**Prueba.** De 100 correos únicos con 20 sin autorización y 5 bajas distintas, quedan 75 elegibles. Una baja posterior a programar reduce el envío a 74. Reimportar no reactiva bajas.

### 54 · Correo masivo y automatizaciones por WhatsApp

Implementa adaptadores. Para correo evalúa Resend Broadcasts o proveedor con aislamiento, dominios y reputación por cliente. Verifica las condiciones de envío para terceros. Separa subdominio promocional de recibos transaccionales. Comprueba SPF, DKIM y DMARC. Editor con plantillas de marca, variables con valores de respaldo, versión texto, vista móvil, prueba interna, remitente verificado, preferencias y baja en un clic. Procesa entregas, rebotes permanentes, quejas y bajas. Si proveedor no permite aislamiento seguro, separar cuentas o bloquear el alta.

WhatsApp mediante canal oficial ya configurado en Evolution API o integración oficial equivalente. Exige permiso, plantillas aprobadas cuando corresponda, control de ventana de servicio, bajas por respuesta, transferencia humana y límites de calidad. Distingue recordatorio operativo de promoción. Nunca realizar envío masivo por sesión web.

Constructor de campañas: objetivo → audiencia → canal → plantilla → horario local → cantidad y costo previsto → revisión → prueba → ejecución gradual → reporte. Eventos de bienvenida, cumpleaños, primera compra, carrito abandonado, recuperación a 30 días, lealtad y encuesta. Cancelar si el cliente compró antes del envío. Control multicanal de frecuencia, horarios de silencio, idempotencia, listas de prueba, cuotas y pausa inmediata. Si se delega programación, sincroniza exclusiones y comprueba cancelación en proveedor antes de afirmar que se detuvo.

**Prueba.** En transporte simulado, una persona cumple dos flujos y recibe como máximo el límite definido. Verificar baja entre lotes, compra tardía, plantilla rechazada, rebote y evento repetido. Cero mensajes externos reales.

### 55 · Estudio creativo con IA desde fotografías reales

Distingue biblioteca privada, borradores y recursos aprobados. Permite tomar foto móvil, subir archivo o elegir una imagen existente del catálogo. Registra derechos de uso, versión, producto y sucursal. Conserva el original intacto. Elimina metadatos innecesarios y excluye fotos sin autorización, personas identificables sin permiso y documentos. Configura identidad por restaurante con logotipo, paleta, tipografías, tono, términos prohibidos, canales y CTA.

Flujo «Crear promoción»:
1. Seleccionar producto o usar tarea semanal. Consultar POS, precios, stock, fechas, tiendas, horarios, costo y margen mínimo. Sugerir candidatos disponibles con buena contribución y baja exposición. Rechazar promociones inexistentes.
2. Seleccionar objetivo, público, oferta autorizada, vigencia, presupuesto y destino. Enviar a proveedor de edición de imágenes que acepte foto de referencia. Mantener porción, ingredientes, presentación y apariencia real. Mejorar iluminación o fondo. Si no es posible preservar el platillo, usar foto original con plantilla. No publicar imágenes engañosas.
3. Generar variaciones 1:1, 4:5 y 9:16 con zonas seguras, según capacidades actuales del destino. Añadir precio, logo y fechas con composición determinista tras generar la imagen. Comprobar que textos no se corten. Incluir alternativa sin texto y descripción accesible.
4. Generar tres textos de venta por canal con tono local, titular, descripción, CTA, enlaces etiquetados y etiquetas relevantes. Prohibir reseñas ficticias, afirmaciones de salud, ingredientes o descuentos inventados. Separar datos verificables del texto creativo. Guardar versión de plantilla, modelo, costo y aprobador.
5. Presentar original y versiones lado a lado. Permitir editar texto, regenerar una variante, descargar, guardar, programar y rechazar. Los cambios materiales invalidan aprobación. Fijar tope mensual en MXN y por generación. Si excede la cuota, guardar borrador y avisar.

**Prueba.** Foto de ejemplo autorizada de California a $150 en sucursal Centro. Producir anuncio sin descuento. Texto aceptable «¿Antojo de sushi? Pide tu California por $150 en nuestra sucursal Centro». Rechazar 2×1 inventado, imagen con ingrediente agregado y precio distinto. Al agotarse el producto cancelar promoción pendiente. Simular error del modelo y conservar original.

### 56 · Calendario y publicación automática mediante Zernio o Meta

Una sola interfaz para conectar cuentas, consultar capacidades, validar contenido, programar, publicar, consultar estado, cancelar y obtener métricas disponibles. Un único proveedor activo por cuenta y publicación. Jamás enviar automáticamente por el otro tras un timeout. Separar por restaurante, cuenta y destino. Publicaciones orgánicas únicamente. Publicidad pagada requiere presupuesto y autorización independientes.

- **Zernio.** Opción inicial para varias redes. Verifica la versión actual del API, perfiles separados por cliente, cuentas conectadas, autorización delegada, límites, plan, formatos, costos y condiciones para SaaS. Documenta con prueba la programación, consulta de estados y cancelación. No presupongas que todas las redes aceptan el mismo formato.
- **App Meta existente.** Reutiliza la app del propietario si el diagnóstico lo permite. Verifica tipo de app, modo, inicio de sesión, permisos vigentes por producto, cuentas profesionales de Instagram y páginas de Facebook, revisión, requisitos de negocio y autorización de cada restaurante. No asumir que tener una app o permisos de WhatsApp habilita publicación social. Gestiona expiración y revocación sin guardar tokens en cliente. Si falta acceso, entrega lista exacta de pendientes y mantén el canal desconectado.
- **Programación.** Un único reloj responsable por envío. Para promociones dependientes de stock, programa en Restia y entrega al proveedor al vencer, tras revalidar. Para contenido estable puede delegarse la agenda si permite consultar y cancelar. Guarda fecha local, zona, UTC, versión, destino, identificador externo y enlace final. Eventos verificados o consulta periódica. Diferencia publicado, programado y aceptado por proveedor.
- **Control.** Modo borrador predeterminado, aprobación manual o autopublicación activada expresamente por administrador por marca, plantilla, producto, canal y vigencia. Configura horarios, máximo semanal, días excluidos y topes de gasto. Validación final de precio, existencias, vigencia, derechos, plan, credenciales y pausas justo antes de entregar. Si algo cambió, detener y solicitar revisión. Tras publicar, alertar de ofertas desactualizadas y gestionar retiro autorizado cuando exista soporte.
- **Trazabilidad.** Flujo borrador → revisión o regla autorizada → programada → procesando → publicada, parcial, incierta, fallida o cancelada. Guarda resultado por red. Si falla solo una, reintenta exclusivamente ese destino tras reconciliar. En caso incierto nunca dupliques. Calendario mensual y semanal, previsualización por red y pausa global por restaurante.

**Prueba.** Programar dos destinos ficticios. Facebook acepta e Instagram falla. Recuperar solo Instagram y comprobar una publicación por destino. Probar token revocado, evento repetido, cambio de precio, sucursal equivocada, ausencia de permisos y pausa antes de envío. No usar cuentas reales durante estas pruebas.

### 57 · Resultados, piloto y aceptación final

Conecta campañas con tickets mediante cupón único, QR o enlace UTM. Métricas por canal: entrega, rebotes, bajas, clics, reservas, pedidos, ventas netas, costos de envío e IA, contribución atribuida y margen. Configura ventana y modelo de atribución, evita asignar el mismo ticket completo a dos campañas y descuenta devoluciones. No confundir atribución con venta incremental. Ofrece grupo de control opcional. Presenta datos no disponibles como tales. Alerta si una campaña vende más pero reduce contribución.

**Prueba integral.** Restaurantes ficticios A y B, A con dos sucursales. Una campaña de A genera diez pedidos de $150 netos con costo variable de $55 cada uno y costo de campaña de $200. Sin devoluciones, ventas atribuidas $1,500 y contribución tras campaña $750 antes de costos fijos. Repetir evento no altera resultados. B no ve la campaña. Simular pedido, comanda, pago, CFDI, inventario, póliza, banco, cierre y consulta del contador. Ensayar orden de reparación, baja de suscriptor y caída del proveedor social en paralelo sin afectar POS.

**Liberación.** Entregar manuales por rol, contratos de datos, tabla de costos por proveedor, límites, alertas, evidencia fiscal, pruebas de carga comparables con fase 33, respaldo restaurado, reversión ensayada y lista de pendientes. Piloto opcional por módulo en una sucursal autorizada. Primero modo sombra con comparación contra registros de control. Cero duplicados o cruces de empresa, cero descuadres y ninguna regresión crítica. No activar módulos fiscales sin revisión contable independiente. No activar campañas ni publicaciones reales durante la validación técnica.

## Dependencias y prioridades

La ruta ordinaria es 33 → 34–36 → 37A–D → 38–50 → 51–52 → 53–57. Si el propietario lo pide, se pueden adelantar 51–52 tras 33 reutilizando activos existentes, y 53–56 tras confirmar clientes, permisos, catálogo, cuotas y colas. Deja las integraciones aún ausentes como pendientes explícitos con contratos simulados. La fase 57 espera las anteriores. Si algo ya funciona, demuestra equivalencia y cubre brechas sin reescribirlo.

## Referencias oficiales para actualizar antes de implementar

Consulta las versiones vigentes para el ejercicio y el ambiente elegido. Registra URL, fecha, versión, límites y comprobación en docs/restia-v3/PROVEEDORES.md. No fijes tarifas, rutas o permisos de memoria.

- [Facturama Multiemisor · creación de CFDI y navegación a CSD, global y nómina](https://facturama.mx/docs/es/api-lite/crear-cfdi) · [Sandbox](https://apisandbox.facturama.mx/) · [Modalidades y costos](https://api.facturama.mx/)
- [SAT · Anexo 24 de la RMF 2026](https://www.sat.gob.mx/minisitio/NormatividadRMFyRGCE/documentos2026/rmf/anexos/Anexo_24_RMF2026-13012026.pdf) · [Recuperación de comprobantes](https://wwwmat.sat.gob.mx/consultas/42968/consulta-y-recuperacion-de-comprobantes-%28nuevo%29)
- [Protección de datos personales en México](https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf) · [Política de WhatsApp Business](https://business.whatsapp.com/policy)
- [Resend Broadcasts](https://resend.com/docs/api-reference/broadcasts/create-broadcast) · [Zernio](https://docs.zernio.com/) · [Meta para desarrolladores](https://developers.facebook.com/docs/)

**Al abrir este archivo por primera vez, empieza y termina en la fase 33.**
