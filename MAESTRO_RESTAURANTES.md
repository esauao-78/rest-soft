# Plataforma para restaurantes de México
## Documento maestro y prompt ejecutable para Antigravity · v1

Actúa como responsable de ingeniería, diseño de producto y pruebas. Construye una aplicación SaaS multiempresa, con una o varias sucursales por negocio. Conversa en español de México y explica cómo probar cada entrega a una persona sin experiencia técnica. Tu primera tarea es implementar y demostrar únicamente la fase 01. Lee el documento completo antes de escribir código. No te limites a devolver un plan.

## 1. Cómo trabajar conmigo

1. Inspecciona el proyecto y sus instrucciones. Conserva el trabajo existente. Si está vacío, inicializa Git local y el proyecto mínimo. No publiques el repositorio, contrates servicios, envíes mensajes reales, cobres dinero, borres datos ni despliegues en el VPS sin permiso expreso para esa acción.
2. Crea docs/ESTADO.md con las 16 fases, dependencias, fase activa, decisiones, pendientes, última instrucción de aprobación y próximo paso. Mantén este documento maestro en la raíz. Al reanudar, consulta ambos y verifica el estado real del código. Una fase aprobada es requisito de la siguiente. Nunca interpretes silencio o pruebas verdes como aprobación.
3. Implementa un solo número por entrega. Dentro de esa fase realiza tareas pequeñas y verifica cada cambio. Conserva el contrato de las fases previas. Si una dependencia no está disponible, avanza con lo independiente, documenta lo pendiente y distingue una simulación de una integración comprobada. No pidas credenciales para la fase 01.
4. Ejecuta instalación reproducible, análisis estático, tipos, pruebas unitarias, integración y navegador según corresponda, y compilación de producción. Corrige errores y repite. Registra comandos, entorno, resultados reales y capturas con datos ficticios en docs/fases/NN.md. Nunca marques como ejecutada una prueba omitida.
5. Deja una URL local funcional cuando el entorno lo permita. Indica cómo reiniciar desde cero sin perder datos. Entrega una guía de 3 a 7 pasos con lo que debo ver, un caso de error y cómo regresar al estado inicial. Incluye cambios, limitaciones, costo externo si aplica y reversión. Termina en «Lista para revisión» o «Bloqueada» y detente.
6. Solo cuando escriba «Apruebo fase NN. Inicia fase MM» registra la aprobación y ejecuta la siguiente fase consecutiva. Si pido cambios, mantente en la fase actual y vuelve a probar. Si una fase es demasiado grande, divide su ejecución en entregas internas sin saltarte su revisión final. La aprobación del desarrollo nunca autoriza producción.

## 2. Diseño de producto

Usa como referencia funcional https://fu.do/es-mx/ y https://fu.do/es-mx/tu-gestion/ y las capturas si están disponibles. Crea una identidad original. No dependas de tener acceso a Fudo para desarrollar. Usa «Mesa Norte» como nombre temporal configurable. El primer usuario es un mesero con una tablet durante la hora pico. Prioriza que vea qué mesa necesita atención, qué se pidió y qué acción sigue.

### Pantalla principal en escritorio

- Abre en /operacion/mesas. Encabezado de 64 px con sucursal, turno, caja, conectividad, ayuda y usuario. Muestra una sola advertencia compacta si falta abrir caja. El asistente inicial se puede retomar sin tapar la operación.
- Barra lateral de 224 px plegable a 72 px. Agrupa Operación (Mesas, Mostrador, Domicilio, Reservas, Cocina), Administración (Ventas, Caja, Productos, Inventario, Compras, Gastos, Finanzas, Clientes, Proveedores, Reportes), Canales (Tienda, Carta QR, WhatsApp) y Configuración. No muestres módulos futuros con enlaces muertos. Ofrece acceso solo a funciones habilitadas y permitidas.
- Centro flexible con pestañas de canal, selector Salón/Terraza, buscador por número, filtros por estado y recuentos calculados. Alterna entre plano y lista. En operación las posiciones son fijas. Arrastrar para mover mesas solo estará disponible en el editor con permisos.
- Panel derecho de 360 px. Antes de seleccionar, muestra mesas que requieren atención. Al seleccionar, muestra número, personas, responsable, tiempo, productos, modificadores, subtotal, descuentos, propina separada, total y saldo. Acción principal fija al pie según el estado. Mantén el contexto al cerrar.
- Evita pestañas truncadas y desplazamiento horizontal de toda la página. Los filtros avanzados se abren bajo demanda. En reportes usa encabezados fijos, columnas configurables, filtros persistentes por sucursal, exportaciones y panel de detalle. Si no hay datos, indica el siguiente paso.

### Estilo y dispositivos

| Elemento | Decisión inicial |
|---|---|
| Fondo, superficies, texto | #F6F7F9, #FFFFFF, #162A32 |
| Navegación y acción principal | Verde petróleo #103D40 y naranja tostado #BD400D con texto blanco |
| Tipografía | Inter o alternativa local de sistema. Cuerpo 16 px, datos secundarios 14 px, números tabulares |
| Componentes | Espaciado de 8 px, radios de 12 px, bordes discretos, iconos Lucide con texto, controles táctiles de al menos 44 px |
| Estados de mesa | Libre en verde, ocupada en azul, reservada en violeta, cuenta solicitada en ámbar. Acompaña cada color con icono y texto |
| Tablet | Barra plegada y detalle en panel superpuesto que conserva selección y scroll |
| Celular | Lista de mesas por defecto, navegación inferior, detalle a pantalla completa, botón principal al alcance del pulgar |
| Cocina | Pantalla completa oscura, texto grande, tiempos y alertas visuales, sonido configurable |

Comprueba contraste WCAG AA, teclado, foco visible, lector de pantalla, reducción de movimiento, carga, vacío, error, reintento y desconexión. Prueba 1440×900, 1024×768 y 390×844. En la primera entrega incluye capturas de las tres vistas. Una mesa debe poder localizarse y abrirse con un toque si ya está visible.

## 3. Decisiones técnicas transversales

- Monorepo pnpm con TypeScript estricto. apps/web en Next.js, Tailwind y componentes accesibles. apps/api en NestJS como monolito modular. apps/worker para procesos asíncronos. packages/ui, contracts y db compartidos. Incorpora cada parte al necesitarla. Usa versiones estables compatibles, verifica documentación oficial antes de integrar y fija versiones y archivo lock.
- PostgreSQL y Prisma con migraciones SQL revisadas para restricciones y seguridad por fila. Redis y BullMQ para tareas reintentables. Socket.IO para actualizaciones. R2 o almacenamiento compatible S3 para archivos privados mediante enlaces temporales. Docker Compose local y despliegue documentado para EasyPanel en VPS. CI con base de datos efímera y pruebas Playwright.
- Expón comandos raíz pnpm dev, lint, typecheck, test, test:e2e y build mediante scripts de pnpm. Añade db:migrate y db:seed al incorporar datos. Documenta puertos, requisitos, Windows y Docker. Incluye .env.example con valores vacíos, ignora secretos. Sin claves reales en navegador, Git, logs ni capturas.
- Convenciones REST /api/v1 con OpenAPI, paginación, filtros, validación del servidor, códigos de error en español y requestId. Deriva la empresa de la sesión validada. Verifica que la sucursal pertenezca a la empresa y que el usuario tenga acceso. Nunca confíes en precio, rol o empresa enviados por el navegador.
- Guarda dinero en centavos MXN enteros y cantidades de insumos en decimal exacto con unidad base. Define redondeo por concepto y reparto determinista de centavos. Guarda fecha UTC y día operativo por zona IANA de sucursal, inicialmente America/Mazatlan. Prueba un turno que atraviese medianoche.
- Para comandos críticos usa Idempotency-Key, restricción única por empresa y operación, huella de solicitud y respuesta persistida. Misma clave y contenido devuelve el resultado original. Misma clave con contenido diferente devuelve conflicto. Usa transacciones, control de versión y bloqueo donde sea necesario. Dos meseros no pueden sobrescribirse silenciosamente.
- Registra eventos de salida en la misma transacción del cambio. El worker los entrega con reintentos, deduplicación, trazabilidad y cola de fallos. El socket notifica. Tras reconectar, consulta el estado persistido. Aísla salas, cachés, archivos, búsquedas y trabajos por empresa y sucursal.

## 4. Plan de construcción y pruebas de aceptación

Cada fase hereda las pruebas anteriores. Convierte cada caso descrito en prueba automatizada cuando sea posible y proporciona también la prueba manual. Los datos de ejemplo son ficticios.

### Fase 01 · Prototipo navegable del salón

Construye la interfaz real en Next.js con una fuente de datos local intercambiable y distintivo «Demostración». Usa restaurante Brisa del Puerto, sucursal Centro. Crea 12 mesas, 1–8 en Salón y 9–12 en Terraza. Libres 1, 2, 5, 7, 9 y 12. Ocupadas 3, 6 y 10. Reservadas 4 y 11. Cuenta solicitada 8. Muestra capacidad, personas, minutos y total cuando corresponda. En mesa 3 carga dos California a $150 cada uno, uno sin aguacate, y un refresco a $35. Genera ejemplos coherentes para las demás.

Permite alternar zona, buscar, filtrar, cambiar vista, abrir una mesa libre con número de personas, agregar o quitar productos de borrador, editar notas y solicitar cuenta de demostración. Conserva cambios al recargar en el mismo dispositivo y ofrece «Restablecer demo» con confirmación. No implementes cobros, backend ni conexiones externas. No muestres indicadores ficticios de sincronización real.

**Prueba guiada.** Ver 6 libres en todo el local y 4 en Salón. Buscar 10 desde Salón debe permitir ir a Terraza. Abrir la 3 y comprobar $335. Añadir un refresco deja $370. Recargar y comprobar persistencia. Impedir abrir una mesa con cero personas. Restablecer devuelve $335. Probar móvil sin recortes y teclado sin ratón. Detente para revisión visual.

### Fase 02 · Identidad, datos y aislamiento

Añade API, PostgreSQL, migraciones, Clerk Organizations, invitaciones, selector de sucursal, roles y auditoría. Una organización corresponde a una empresa. Implementa alta guiada con datos, horarios, zonas, mesas y progreso recuperable. Sustituye la demo por datos persistentes en rutas autenticadas. Mantén demo aislada de producción y sin importar automáticamente sus pedidos. Crea dos empresas de prueba con mesas del mismo número.

**Prueba.** Un mesero de A no puede listar, leer ni cambiar datos de B aunque seleccione un identificador ajeno. El cambio de sucursal limpia datos previos. El gerente revoca acceso y la siguiente operación queda denegada. Si falta Clerk, usa un adaptador local limitado a pruebas y señala la verificación real pendiente.

### Fase 03 · Catálogo, salón y configuración

Implementa categorías, variantes, precios por sucursal y canal, combos, extras obligatorios u opcionales, favoritos, fotografías, disponibilidad e importación CSV con vista previa y errores por fila. Editor visual de zonas y mesas con capacidad, forma, posición, modo táctil y alternativa por teclado. Configura cajas, turnos y áreas de preparación.

**Prueba.** Importar tres productos con una fila inválida, corregir y repetir sin duplicar. Un extra de $15 convierte un rollo de $150 en $165. Rechazar exceso de extras y mesa repetida en la misma zona. Guardar plano y comprobarlo desde otro dispositivo.

### Fase 04 · Pedidos y comandas persistentes

Implementa mesas, mostrador, express, para llevar y domicilio manual. Alta de comensales, notas por línea, envío por rondas, traslado y unión de mesas, división por persona o producto, cliente opcional, cancelaciones autorizadas y motivo. Guarda precio y descripción al ordenar. Distingue estado de mesa, elaboración y pago. Congela líneas enviadas y registra correcciones como movimientos relacionados.

**Prueba.** Reproducir el pedido de $335 y cambiar el precio del catálogo sin afectar la cuenta. Trasladarlo a mesa 5 y liberar la 3. Reenviar la misma ronda dos veces genera una sola comanda. Dos dispositivos editando la misma versión reciben actualización o conflicto explícito.

### Fase 05 · Cocina en tiempo real

Añade Redis, worker, eventos y KDS por estación. Separa barra y cocina, con pendientes, en preparación, listo, entregado y cancelado. Temporizadores desde hora de servidor, alertas configurables, filtros por canal, historial y avisos al mesero. Una nueva ronda no reimprime ni vuelve a preparar líneas anteriores.

**Prueba.** Abrir mesero, cocina y barra. Enviar dos rollos y un refresco. Cada estación ve su parte. El pedido completo se marca listo al finalizar ambas. Desconectar, cancelar una línea con permiso y reconectar sin perder el cambio ni duplicar pedidos.

### Fase 06 · Caja y control de ventas

Implementa apertura, arqueo ciego, ingresos, retiros, gastos de caja, cierres simultáneos de cajas distintas, diferencias, historial, ticket, descuentos, propina voluntaria, pagos parciales y mixtos, cambio y reembolsos. Permite registrar tarjeta externa manualmente con referencia y distinguirla de una confirmación automática. No proceses tarjetas reales. Un cierre confirmado solo se corrige mediante movimientos auditados.

**Prueba.** Abrir con $1,000. Cobrar $335 con $200 en efectivo y $135 en tarjeta externa, sin propina. Retirar $50. Esperado físico $1,150. Declarar $1,140 deja diferencia de −$10. Impedir doble cobro y cierre duplicado. Dividir $100 entre tres produce $33.34, $33.33 y $33.33. Verificar que la propina no incremente las ventas.

### Fase 07 · Impresión y contingencias

Crea un agente local de impresión para Windows con emparejamiento seguro, impresoras permitidas, cola persistente y plantillas ESC/POS de 58 y 80 mm. Configura copias para caja, cocina y barra, reimpresión marcada y estado incierto ante falta de confirmación. Añade PWA e IndexedDB con operaciones pendientes identificadas, sincronización y resolución de conflictos. En contingencia limita la caja a un dispositivo autorizado y efectivo según política. Documenta un procedimiento manual para cocina. Si se requiere coordinación sin internet entre varios dispositivos, implementa y prueba un servicio local de red como subentrega independiente antes de ofrecer esa capacidad.

**Prueba.** Cortar internet, capturar dos pedidos, recargar y reconectar dos veces. Deben quedar exactamente dos. Señalar lo pendiente sin aparentar envío a cocina. Probar impresora desconectada, reinicio y reimpresión. Registrar modelos físicos comprobados. No simular aprobación bancaria sin conexión.

### Fase 08 · Recetas, proveedores e inventario

Crea ingredientes, conversiones kg/g y L/ml, subrecetas sin ciclos, rendimientos, fichas técnicas, costo promedio ponderado, conteos, mínimos, mermas, compras, devoluciones, traspasos y saldos de proveedores. Reserva al confirmar y consume una vez al iniciar preparación. Para artículos sin preparación consume al entregar. Cancelar antes libera reserva. Después exige clasificar recuperación o merma. La compra actualiza existencias y costo sin duplicar gastos.

**Prueba.** Con 1 kg de arroz y 150 g por rollo, dos rollos dejan 700 g disponibles. Repetir el evento no descuenta otra vez. Si se cancela uno ya preparado y se registra merma, el saldo físico sigue en 700 g. Validar concurrencia por la última porción y alertas.

### Fase 09 · Gastos, finanzas y reportes

Incluye categorías y vencimientos, comprobantes privados, gastos recurrentes, cuentas por cobrar y pagar, bancos, transferencias internas, comisiones, liquidaciones, conciliación por archivo, movimientos no operativos, flujo realizado y previsto y estado de resultados gerencial. Separa costo vendido de compras. Reportes por canal, turno, mesero, producto, mesa, descuentos, auditoría, cocina, inventario y sucursal. Añade reservas y WhatsApp al existir esos módulos. Exporta CSV, Excel y PDF con filtros, protegiendo las celdas contra fórmulas introducidas por datos externos.

**Prueba.** En un caso sin impuestos ni propinas, venta $180, costo vendido $45 y gasto $20 producen margen bruto $135 y resultado operativo $115. Un traspaso interno de $100 no cambia utilidad. Importar dos veces el mismo estado no duplica movimientos. Comparar exportaciones con transacciones originales.

### Fase 10 · Clientes, fidelización y reservas

Incluye directorio, importación, grupos, frecuencia, última compra, preferencias, crédito, puntos, cupones, consentimiento por canal y baja. Reservas manuales y portal web con fecha local, aforo, duración, zona, mesas, observaciones, lista de espera, confirmación, recordatorios, cancelación, llegada y ausencia. Bloquea reservas incompatibles de manera transaccional.

**Prueba.** Dos solicitudes simultáneas por la última mesa en la misma franja dejan una confirmación. Cancelarla devuelve disponibilidad. Al llegar se vincula la cuenta. Un reembolso revierte puntos una sola vez y un usuario dado de baja queda fuera de campañas.

### Fase 11 · Tienda, QR y reparto

Tienda por subdominio con marca propia y dominio opcional verificado. Menú móvil, búsqueda, fotos, extras, carrito, promociones, horarios, pedidos programados, recolección, entrega, zonas, mínimos, tarifas y seguimiento mediante enlace protegido. Carta QR por mesa con sesión rotatoria, validación del personal y opción de pedir la cuenta. Gestión de repartidores propios y asignación. Diseña adaptadores separados para Uber Direct, Uber Eats, DiDi Food y Rappi. Activa cada conector solo al verificar acceso, cobertura y pruebas autorizadas.

**Prueba.** Un QR caducado no añade pedidos a nuevos comensales. Una dirección fuera de cobertura ofrece recoger. Recalcula precio y disponibilidad en servidor al confirmar. Un pedido aceptado llega una sola vez a cocina y aparece en ventas con su canal.

### Fase 12 · WhatsApp y agentes de IA

Integra Evolution API con WhatsApp Cloud API oficial. Verifica versión, condiciones de licencia, avisos de uso y requisitos del proveedor antes de distribuir. Configura por restaurante número, secretos cifrados, horarios, personalidad, presupuesto y límites. Incluye bandeja de conversaciones, notas de voz, pausa del bot, derivación humana y métricas. Usa OpenAI o Gemini mediante adaptador. Procesa eventos autenticados, deduplicados y ordenados por conversación. Implementa cada agente con pruebas propias.

| Agente | Alcance autorizado |
|---|---|
| Recepción | Resolver dudas, consultar catálogo, cotizar envío, preparar carrito, pedir confirmación explícita, crear pedido o reserva y consultar estado |
| Gerencia | Indicadores verificados, resumen diario y recomendaciones para un propietario autenticado |
| Compras | Pronóstico, comparación de proveedores, extracción de XML/PDF/foto y borrador sujeto a revisión |
| Marketing | Segmentos, propuestas, cumpleaños y recuperación de carrito con consentimiento, límites y aprobación previa |
| Auditoría | Alertas por descuentos, anulaciones, faltantes y diferencias con evidencia para revisión humana |

Permite solo herramientas tipadas y autorizadas. La IA no ejecuta SQL ni calcula el importe final. Valida disponibilidad, horarios y precios en servidor. No aceptes un mensaje o captura como prueba de pago. No asegures ausencia de alérgenos sin información comprobada. Verifica identidad para consultas privadas. Registra costos y minimiza datos enviados al modelo. Si falla el proveedor, deriva a una persona.

**Prueba.** Simula por audio «Dos California, uno sin aguacate, y un refresco». El resumen marca $335 antes de envío. Sin confirmación no hay pedido. Dos entregas del mismo mensaje de confirmación producen uno. Agotar el producto antes de confirmar obliga a recotizar. Un comensal que pregunta ventas internas recibe una negativa. Al tomar el control un humano, el bot deja de responder.

### Fase 13 · Pagos del restaurante y CFDI

Conecta Mercado Pago en sandbox por comercio para enlaces, tienda y QR. Añade terminal física solo con modelo, contrato y API compatibles. Usa flujo alojado por proveedor sin guardar datos de tarjeta. Comprueba firma, referencia, moneda, importe, comercio y estado consultado al proveedor. Gestiona pagos pendientes, fallidos, contracargos, reembolsos y conciliación. El retorno del navegador por sí solo nunca liquida una cuenta.

Integra un PAC autorizado para México en entorno de pruebas. Verifica requisitos vigentes antes de implementar CFDI, certificados por contribuyente, datos fiscales, XML/PDF, autofacturación por ticket protegido, cancelación, sustitución y factura global sin duplicidad. Separa facturas del restaurante a comensales y las del SaaS a restaurantes. Protege certificados y documenta su rotación. Requiere validación fiscal previa al uso real.

**Prueba.** Procesar webhook repetido y fuera de orden, importe distinto y pago pendiente. Un solo pago válido impacta caja. Ante tiempo de espera del PAC, consultar estado antes de reintentar. Comprobar un único folio fiscal válido de pruebas y que el ticket facturado quede excluido de la global.

### Fase 14 · Suscripciones y panel del propietario del SaaS

Crea landing comercial, registro autoservicio, prueba configurable de 14 días, Stripe Billing en modo de prueba, portal de cliente, planes versionados, cupones, cambios, prorrateo explícito, reintentos, periodo de gracia, cancelación, exportación y reactivación. Configura permisos de módulos en backend por plan y sucursal. Mide IA, mensajes y timbres. Nunca interrumpas el cierre de ventas activas por impago. Documenta política de acceso posterior y conservación de datos.

Valores iniciales editables en MXN mensuales por sucursal antes de IVA. Básico $399 con POS, mesas, caja, QR e inventario simple. Profesional $799 agrega KDS, recetas, finanzas, tienda, reservas y CRM. Premium IA $1,499 agrega agentes sujetos a cuotas configurables. No publiques precios ni actives excedentes automáticos sin aprobación.

Panel /plataforma separado con MFA, restaurantes, sucursales, planes, consumo, cobros, soporte, salud de integraciones, ingresos recurrentes, bajas y margen estimado. Accesos de soporte temporales y auditados. Nunca concedas acceso global al dueño de un restaurante.

**Prueba.** Simular alta, expiración, renovación, impago en turno activo, recuperación, cambio de plan y cancelación. Dos sucursales profesionales sin descuentos suman $1,598 antes de IVA. Un webhook duplicado no duplica licencias. Un plan básico no accede a endpoints premium aunque escriba la URL.

### Fase 15 · Seguridad, despliegue de prueba y recuperación

Prepara contenedores reproducibles sin privilegios innecesarios, redes privadas, HTTPS, DNS, dominios, persistencia, migraciones compatibles, límites de recursos y comprobaciones de salud. Documenta EasyPanel paso a paso. Separa desarrollo, pruebas y producción. Añade monitoreo externo, errores sin datos personales, alertas de disco, colas, fallos de cobros e impresión. Incluye restauración a un punto en el tiempo, copias cifradas fuera del VPS, simulacro de restauración y reversión de despliegue. Define objetivos de recuperación y mide resultados. Un solo VPS puede interrumpir todo el servicio.

**Prueba.** En entorno de pruebas autorizado, restaurar en base separada y cuadrar saldos. Simular reinicio del worker y desconexión de Redis. Probar 10 empresas ficticias con 5 operadores concurrentes cada una durante 15 minutos. Registrar hardware, latencias p95, errores, pérdidas y duplicados. Objetivo provisional de p95 inferior a 800 ms en acciones internas del POS y cero pedidos perdidos o duplicados. No extrapoles capacidad comercial sin medición.

### Fase 16 · Piloto y salida comercial

Prepara alta asistida, importación de cartas, manuales por rol, soporte, capacitación, aviso de privacidad, términos, políticas de facturación, cancelación y tratamiento de datos para revisión profesional. Diseña piloto escalonado con 3–5 restaurantes voluntarios de Mazatlán. Inicia con datos de ensayo y después un turno supervisado con plan de contingencia. Documenta incidencias y responsables. Solicita autorización expresa antes de cada activación real.

**Prueba.** Ejecutar apertura, pedido mixto, preparación, desconexión, reimpresión, descuento, cobro, reembolso, factura y cierre. Comparar con registros independientes. Verificar que no existan diferencias sin explicar, fugas entre empresas ni fallos críticos abiertos. Presentar recomendación de lanzamiento o lista de bloqueos. Detenerse antes de publicar.

## 5. Modelo lógico y contratos mínimos

Materializa las tablas al llegar a cada fase. Mantén diagrama entidad-relación, diccionario, claves, índices y migraciones en docs/datos. Incluye identificador, alcance, fechas y versión donde corresponda.

| Dominio | Relaciones e invariantes |
|---|---|
| Empresa | organizations → branches → areas → dining_tables. memberships vincula usuario y organización. branch_roles delimita sucursal. Unicidad por organización externa y número dentro de zona |
| Catálogo | products → variants, modifier_groups → options, price_lists → prices. Relaciona canal, sucursal y vigencia sin ambigüedad |
| Servicio | table_sessions → orders → order_items → item_modifiers. Una sesión activa por mesa. kitchen_tickets enlaza ronda y estación. Índice por sucursal, estado y fecha |
| Dinero | registers → shifts → cash_movements. Un turno abierto por caja. payments → allocations distribuye importes entre líneas. refunds referencia pago original. No borrar movimientos históricos |
| Insumos | ingredients, units, recipes, recipe_items, lots, stock_movements, suppliers, purchases y purchase_items. Movimientos firmados con origen único y reversión vinculada |
| Administración | expenses, accounts, ledger_entries, receivables, payables, settlements y reconciliations. Toda transferencia interna tiene contrapartida |
| Clientes | customers, addresses, consents, loyalty_entries, reservations, reservation_tables, delivery_zones, deliveries. Protege datos personales y evita solapamiento de reservas |
| Integraciones | provider_connections, conversations, messages, agent_runs, usage_events, invoices, webhook_inbox, outbox, print_jobs y audit_log. Identificador externo único por proveedor y cuenta |
| SaaS | plans, plan_versions, entitlements, subscriptions, subscription_items, billing_events y support_access. Separar administración global de operación de restaurantes |

Usa claves foráneas compuestas por empresa e identificador para impedir referencias cruzadas. Aplica RLS con rol de aplicación sin privilegio de omisión y contexto local a cada transacción. Verifica reutilización de conexiones entre empresas. Restringe también los procesos de fondo. Registra actor, motivo, sucursal, instante y cambios sensibles sin guardar secretos.

### Permisos iniciales

- Dueño del restaurante gestiona sus sucursales, usuarios y suscripción. Gerente opera solo las asignadas y autoriza excepciones.
- Mesero toma pedidos y solicita cuenta. Cajero abre turno y cobra. Reembolsos y anulaciones posteriores a envío requieren permiso y motivo.
- Cocina solo ve preparación y actualiza partidas. Almacén administra insumos y compras. Contabilidad consulta finanzas y gestiona comprobantes. Repartidor solo accede a entregas asignadas.
- Cliente público usa catálogo publicado y su propio pedido mediante token limitado. Administrador SaaS gestiona licencias desde un ámbito separado. Deniega por defecto.

### Contratos de referencia bajo /api/v1

| Operación | Garantía |
|---|---|
| GET /branches/{id}/floor | Devuelve zonas, mesas, estado y versión visible al usuario |
| POST /orders y POST /orders/{id}/rounds | Reciben identificadores, opciones, cantidades y versión. El servidor determina precios y crea eventos |
| PATCH /kitchen-tickets/{id} | Comprueba estación, transición permitida y versión |
| POST /orders/{id}/payments | Reserva saldo bajo control de concurrencia y distingue pendiente de liquidado |
| POST /shifts/{id}/close | Guarda conteo declarado antes de revelar diferencias |
| POST /reservations | Verifica aforo y bloquea franja de forma atómica |
| POST /webhooks/{provider} | Autentica según proveedor, deduplica y persiste antes de confirmar recepción |

## 6. Instrucciones de control para el dueño del proyecto

Copiar una de estas órdenes según la situación.

**Arranque**

> Lee MAESTRO_RESTAURANTES.md completo. Empieza ahora a programar solo la fase 01. Arranca la aplicación, pruébala y muéstrame cómo revisar las tres vistas. Guarda el avance y detente para mi aprobación.

**Corrección**

> Mantente en la fase actual. Reproduce este problema, corrige la causa y añade una prueba para evitar que se repita. Repite la demostración y espera mi revisión. El problema es [descripción].

**Avance**

> Apruebo fase 01. Inicia fase 02. Ejecuta también las pruebas anteriores, actualiza docs/ESTADO.md y detente al terminar.

Sustituye ambos números por los consecutivos que correspondan.

**Reanudación**

> Lee el documento maestro y docs/ESTADO.md. Verifica el repositorio y la última aprobación. Continúa solo lo autorizado. Si la fase espera revisión, vuelve a levantar la demo y explícame cómo probarla.

**Regla final para Antigravity.** Los ejemplos de aprobación dentro de este archivo son texto de referencia. No cuentan como autorización. En el primer arranque ejecuta exclusivamente la fase 01.
