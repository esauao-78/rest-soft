# Restia · Documento maestro 2.0 para Antigravity
## Ampliación de la aplicación existente · México · Fases 17 a 32

Actúa como responsable de desarrollo, producto, experiencia de usuario y pruebas. Comunícate en español de México. El propietario confirma que terminó las fases 01–16 y que Restia usa PostgreSQL, Clerk y Redis, con varias empresas y sucursales. Conserva la aplicación, la marca, los datos y los planes actuales. La primera instrucción es ejecutar únicamente la revisión 17A. No reinicies la fase 01 aunque el documento anterior incluya ese ejemplo.

### Contrato de trabajo

- Lee las instrucciones del repositorio, el documento anterior si existe y el historial de avance. Registra las ampliaciones en docs/RESTIA_V2_ESTADO.md, sin sobrescribir aprobaciones previas. Incluye versión base, alcance, dependencias, decisiones, evidencia, pendientes y siguiente paso.
- Trabaja en rama local separada. Antes de cualquier migración prepara respaldo y reversión en una copia de pruebas. Conserva las interfaces anteriores y añade cambios compatibles. Si detectas trabajo del usuario, presérvalo. Nada de producción, contratación, mensajes reales, timbrado real, transferencias o altas oficiales sin autorización separada.
- Ejecuta una fase o subfase por vez. Termina con demostración, URL si procede, pasos de prueba manual, resultados esperados y observados, capturas ficticias, regresiones, limitaciones y cómo revertir. Guarda la evidencia en docs/restia-v2/NN.md. Detente hasta recibir «Apruebo [fase]. Inicia [siguiente]». Las frases del documento son ejemplos, nunca aprobación.
- Si faltan credenciales, usa adaptadores simulados rotulados en desarrollo y registra la comprobación pendiente. Nunca declares validado un servicio externo a partir de una simulación. No pidas secretos en el chat. Si una prueba falla, repárala y repite antes de solicitar revisión.
- En toda fase ejecuta los comandos reales del proyecto para tipos, lint, pruebas, integración, navegador y build según aplique. Conserva una batería de regresión para sesión, sucursales, pedido, cocina, cobro, corte, inventario y suscripción. Comprueba 390, 1024 y 1440 px, teclado y errores de red. El backend determina importes, alcance y permisos.

## 17A · Auditoría previa. Primer punto de revisión

Inspecciona el repositorio sin modificar código de negocio, esquemas, infraestructura ni datos. Solo escribe informes nuevos. Identifica rutas, roles, modelos, UI, pruebas, integraciones, servicios activos y dependencias reales. No imprimas secretos. Ejecuta las pruebas existentes solo con datos aislados. Entrega:

1. Matriz de las 16 fases previas con evidencia por ruta o archivo y estado verificado, parcial o sin verificar.
2. Mapa de reutilización de usuarios, empleados, turnos, pagos, propinas, productos, recetas, costos, gastos, inventario, reportes, WhatsApp y suscripciones. Distingue turno laboral de turno de caja.
3. Propuesta de migraciones aditivas, riesgos, recuperación, dependencias y pantallas. Identifica cómo vincular empleados ya existentes sin duplicar personas o perder historial.
4. Línea base de pruebas y propuesta visual para RH, checador y pestaña de rentabilidad. Señala qué puede ejecutarse sin proveedores externos. Detente aquí.

## 17B · Planes, expedientes y permisos

Amplía el catálogo de módulos del superadministrador. Permite asignar cada módulo a varios planes, como complemento o excepción por empresa y sucursal con fecha de vencimiento, límites y registro de cambios. Reutiliza el motor comercial actual. Módulos sugeridos:

rh.base, rh.asistencia, rh.horarios, rh.incidencias, rh.prenomina, rh.nomina_mx, rh.propinas, rh.portal, rh.whatsapp, rh.talento, operaciones.checklists, operaciones.activos, compras.avanzadas, recetas.costeo, menu.ia, reputacion, pantalla.pedidos, autoservicio y automatizaciones.

Define dependencias visibles. Por ejemplo, nómina requiere expediente y prenómina. El costeo manual funciona sin contratar RH. Previsualiza el efecto de un cambio de plan, conserva condiciones vigentes y exige confirmación antes de afectar contratos. Evalúa módulo habilitado, rol y sucursal en UI, API, archivos, tareas y eventos. Invalida caché en Redis al cambiar permisos. Al bajar de plan protege históricos, acceso a recibos y cierres pendientes. No cobres complementos sin consentimiento.

Crea RH con dashboard de personal activo, presentes, retardos, registros incompletos, vacaciones, rotación, costo laboral y ventas por hora trabajada. Muestra fórmula, periodo, sucursal y cobertura. Incluye perfil, foto opcional, contacto de emergencia, puesto, departamento, asignaciones por vigencia, contrato, historial salarial, registros fiscales, bancarios y de seguridad social, documentos privados, vencimientos, baja y reingreso. Separa persona, relación laboral, patrón y sucursal.

Mantén Clerk para administración. El empleado operativo puede existir sin cuenta Clerk. Vincula membresías existentes cuando proceda. Finanzas solo recibe importes autorizados. Un gerente no ve expedientes fuera de su alcance. Usa cifrado, acceso temporal a documentos, bitácora de consulta, retención y depuración configurables. No incluir datos personales en registros técnicos.

**Prueba:** habilitar RH en dos planes, retirarlo de uno y verificar acceso directo a la API. Repetir un código de empleado en dos empresas y comprobar aislamiento. Confirmar que ninguna tarifa anterior cambió.

## 18 · Reloj checador y asistencia

Añade modo quiosco de asistencia en tablet autorizada, separado del autoservicio de clientes. Pantalla de alto contraste con sucursal, reloj, conectividad, botones grandes y confirmación breve que se borra automáticamente.

- Código de empleado y PIN individual en equipo registrado, sin cuenta Clerk. Guarda solo hash resistente con sal, limita intentos por dispositivo y cuenta, aplica espera progresiva, recuperación supervisada y revocación. El código nunca basta por sí solo.
- QR dinámico en tablet con reto aleatorio de 30 segundos vinculado a dispositivo y sucursal. El empleado lo escanea desde sesión autenticada. Impide reutilización por empleado y reto, sin bloquear a otros empleados. No incluir datos personales. Una foto compartida todavía es un riesgo.
- Credencial QR individual revocable y PIN en tablet. Geolocalización opcional solo al marcar, con aviso, precisión mínima configurable y alternativa supervisada. Sin rastreo permanente ni biometría.
- Secuencia permitida fuera de turno → trabajando → descanso → trabajando → salida. Admite varios descansos y turnos partidos. Vincula tiempo extraordinario a autorización separada. Conservar eventos originales y ajustes con motivo, solicitante y aprobador.
- En línea usa hora de servidor, UTC y zona local de sucursal. Sin internet solo dispositivos previamente autorizados con credenciales y vigencia offline controladas. Guarda cola cifrada con identificador único, secuencia, hora del equipo y posterior hora de recepción. Señala alteraciones y conflictos para revisión. Si no se puede validar identidad, ofrece incidencia manual pendiente. Nunca aceptes QR caducado.

**Prueba:** entrada 08:00, descanso 12:00–12:30 y salida 16:00 producen 7 h 30 min de actividad. El tratamiento remunerado se calcula aparte. Probar doble envío, QR vencido, pérdida de red, reinicio, baja, caída de Redis y sincronización repetida sin duplicados.

## 19 · Horarios

Calendario semanal y mensual por puesto, zona y sucursal. Arrastrar o editar con teclado, copiar semana, turnos fijos, rotativos, nocturnos y partidos, disponibilidad, descansos, cobertura mínima, conflictos entre sucursales, intercambios y aprobación. IA propone cobertura usando demanda y reservas agregadas. Publicar solo con autorización.

**Prueba:** turno 22:00–06:00 cruza medianoche y conserva 8 horas transcurridas sin pausas. Bloquear asignación incompatible. Un intercambio pendiente no cambia calendario publicado.

## 20 · Incidencias y vacaciones

Configura tolerancias y reglas por vigencia. Ausencia de registro abre revisión. Gestiona justificantes, incapacidades, permisos, horas extra, vacaciones devengadas, utilizadas, reservadas y disponibles. Guarda aprobaciones, delegación, comentarios y documentos restringidos. Impide autoaprobación y descuentos automáticos por alertas.

**Prueba:** dos solicitudes superpuestas no duplican consumo de días. Una cancelación repone el saldo una vez. Una salida olvidada no se convierte automáticamente en falta.

## 21A · Prenómina y propinas

Cortes por patrón y periodicidad. Importa incidencias aprobadas, sueldos, bonos, comisiones, anticipos y préstamos con saldo y autorizaciones. Propinas por persona, fondo, puntos, horas o porcentajes según política revisada. Concilia contra POS por turno. Separa propinas recibidas, asignadas y entregadas. Reparte centavos de forma determinista. Mantén versiones, aprobación y bloqueo del periodo.

**Prueba:** $5,000 repartidos 50/25/15/10 suman exactamente $5,000. Un anticipo aplicado no se vuelve a descontar al recalcular. Una propina entregada no se registra otra vez como gasto de operación.

## 21B · Motor de nómina fiscal mexicana

Selecciona con el propietario un proveedor especializado o motor validado. Documenta qué calcula y qué solo timbra el PAC. Parametriza por patrón, registro patronal, entidad, ejercicio y vigencia. Antes de implementar valida fuentes oficiales actuales, versiones y casos con especialista laboral y fiscal. No inventes tasas ni uses IA para decidir pagos.

Contempla nómina ordinaria y extraordinaria, percepciones gravadas y exentas, deducciones, otros pagos, ISR, subsidio cuando corresponda, salario base de cotización, cuotas obreras y patronales, INFONAVIT, impuesto estatal sobre nóminas, aguinaldo, prima vacacional y dominical, horas extra, incapacidades, PTU, ajustes, finiquitos e indemnizaciones según aplique. Distingue neto a pagar, pasivos y costo patronal. Guarda entradas, tablas, versión, fórmulas, redondeos y explicación por concepto. Bloquea emisión si faltan parámetros vigentes.

**Prueba:** cotejo por concepto con casos independientes aprobados por especialista, ordinaria, extraordinaria, alta parcial, incapacidad, crédito, baja y cambio de ejercicio. Nunca habilitar producción con diferencias sin resolver.

## 21C · CFDI de nómina, entrega y conciliación

Valida CFDI 4.0 y complemento de nómina 1.2 contra la versión efectiva al implementar. Integra PAC de pruebas, certificados protegidos por patrón, validación previa, doble autorización, emisión idempotente, consulta ante timeout, UUID, XML, PDF, entrega privada, cancelación y sustitución relacionadas. Separa estados calculado, autorizado, timbrado, pagado y conciliado. Exporta dispersión bancaria para revisión y conciliación de obligaciones con SUA y herramientas compatibles. Distingue generación de archivos, presentación oficial y pago. No enviar trámites reales.

**Prueba:** ante una respuesta perdida consultar antes de repetir. Un recibo genera un solo UUID vigente tras sustitución válida. Conciliar póliza, neto, retenciones y cargas sin registrar dos veces el costo en Finanzas. Requerir aprobación fiscal documentada.

## 22 · Portal del empleado

PWA con horarios, checadas, permisos, correcciones, vacaciones, turnos, propinas, objetivos, comunicados, cursos, documentos y recibos propios. Acceso operativo con código y PIN ligado al restaurante y dispositivo. Exigir verificación reforzada independiente para datos bancarios, fiscales, descarga de recibos y cambios sensibles. El PIN de una tablet compartida no habilita esas funciones.

**Prueba:** un empleado no puede descargar el recibo de otro. Cerrar sesión limpia información privada local. Baja laboral revoca acceso operativo y activa procedimiento de entrega documental autorizado.

## 23 · Agente RH por WhatsApp

Reutiliza Evolution API y canal oficial. Vincula identidad mediante portal, permisos mínimos, herramientas tipadas, notificaciones con preferencias, horarios, solicitudes, correcciones y escalamiento. No enviar datos bancarios, expedientes ni recibos completos por chat. Evita que una instrucción escrita modifique salarios o autorice pagos.

**Prueba:** mensaje duplicado genera una solicitud. Un número desconocido no accede a horarios. Una consulta privada deriva al portal seguro.

## 24 · Talento

Vacantes, candidatos, etapas, entrevistas, contratación, inducción, cursos por puesto, manuales versionados, evaluaciones y seguimientos. Define métricas por función y contexto. Revisión humana de decisiones laborales y acceso limitado a evaluaciones.

**Prueba:** convertir candidato una vez y asignar su inducción. El mesero no ve las evaluaciones de sus compañeros.

## 25 · Checklists

Plantillas de apertura, cierre, limpieza y seguridad por turno. Responsables, frecuencia, evidencia, revisión, incidencias y tareas correctivas. **Prueba:** una tarea obligatoria pendiente impide aprobar el checklist, sin bloquear el cobro de una mesa.

## 26 · Activos, mantenimiento e higiene

Ficha QR de equipo, ubicación, garantía, proveedor, costos, órdenes preventivas y correctivas, temperaturas, lotes, caducidad, limpieza y fumigación. Umbrales configurados y validados por responsable. **Prueba:** una lectura fuera de rango crea alerta y seguimiento hasta cierre con evidencia. Escanear un QR público no expone datos internos.

## 27 · Compras

Reutiliza proveedores e inventario. Solicitudes, cotizaciones comparables por unidad, autorizaciones por monto, órdenes, recepción parcial, diferencias, cotejo con factura y evaluación. **Prueba:** recibir 6 de 10 unidades deja 4 pendientes. Reprocesar comprobante no duplica existencias ni deuda.

## 28A · Recetas → Costeo y rentabilidad

Esta fase puede adelantarse justo después de 17B si el propietario lo solicita. Usa los datos actuales de recetas, inventario, ventas y gastos. Funciona con supuestos aunque todavía no exista nómina. Evita tener que copiar la renta en cada receta.

### Experiencia de uso

1. En Recetas abre «Costeo y rentabilidad». Arriba selecciona sucursal, mes, canal y escenario. Crea un presupuesto único por sucursal y periodo. Permite duplicar, versionar, comparar y restablecer sin alterar compras ni precios publicados.
2. En «Gastos del local» captura concepto, importe, frecuencia, vigencia, origen manual o importado, clasificación fijo, variable o mixto, parte base, criterio de reparto y categoría beneficiaria. Incluye renta, internet, seguros, salarios y cargas fijas, agua, luz, gas, mantenimiento y otros. Normaliza periodicidades al mismo mes. Para recibos mixtos separa cargo base y consumo incremental. Si no hay medición, permite supuesto rotulado con advertencia. Reparte gastos corporativos entre sucursales una sola vez.
3. En «Volumen» solicita días abiertos y platillos diarios promedio de toda la sucursal. Permite detallarlos por día de la semana, categoría, canal o receta. Sugiere histórico de días comparables del POS y muestra cuántos días se usaron. Cuenta unidades, no tickets. Define qué productos participan. Un combo cuenta como conjunto o componentes, nunca ambos. Excluye cancelados antes de elaborar y registra mermas por separado.
4. En cada ficha muestra ingredientes según rendimiento, merma normal si no estaba en el rendimiento, empaque, comisión de canal, costo variable adicional, gasto fijo asignado, costo unitario total estimado, precio de lista, descuentos e impuestos trasladados separados, precio neto, contribución, resultado operativo asignado, margen, precio objetivo y punto de equilibrio del negocio. Permite abrir la fórmula y rastrear cada origen.
5. Comparador Bajo, Base, Alto y Real. Muestra curva de margen frente a unidades diarias, semáforo con límites editables y escenario de cambio de renta, comisión, costo de insumo o precio. Para un periodo abierto compara importes acumulados a igual fecha y muestra proyección aparte. No presentes una proyección como venta real. Exportación Excel/PDF con supuestos, redondeos, fecha y responsable.

### Motor de cálculo

Trabaja en MXN con precisión decimal interna. Redondea al mostrar y distribuye residuos al conciliar. P es ingreso neto por unidad después de descuentos, sin propinas ni impuestos trasladados. V es el costo variable unitario completo. F es la bolsa de gastos fijos del periodo. Usa unidades y precios del mismo alcance. Si el proveedor deposita neto de comisión, reconstruye ingreso y comisión una sola vez.

- Método simple para platillos similares. Q = días abiertos × unidades diarias elegibles. Fijo unitario = F / Q. El total diario es del local, no de cada receta.
- Método ponderado para mezcla heterogénea. Para cada bolsa, asignación unitaria del producto i = F × peso_i / suma(unidades_j × peso_j). Usar minutos de preparación, uso de equipo o puntos documentados. Requiere mezcla estimada por producto. No sumar encima el reparto simple. Admitir varias bolsas sin duplicar conceptos. Verificar que la suma de asignaciones por cantidad absorba F y mostrar cualquier monto no asignado.
- Contribución unitaria = P − V. Margen de contribución = (P − V) / P × 100. Costo total estimado = V + fijo unitario. Resultado operativo asignado = P − costo total estimado. Margen operativo estimado = resultado / P × 100. Distinguir margen sobre venta de recargo sobre costo. No anunciar utilidad neta fiscal.
- Precio neto objetivo = (costo variable independiente del precio + fijo asignado) / (1 − margen objetivo decimal − tasa de comisión proporcional sobre precio neto). Elimina esa comisión de la base antes de despejar. Si se cobra sobre otro importe, modelar según contrato. Recalcular impuestos y descuentos para sugerir precio de carta. Nunca publicar automáticamente.
- Equilibrio en unidades del local = redondear hacia arriba F / contribución unitaria promedio ponderada por mezcla. Si la mezcla se desconoce, presentar el caso de producto único solo como supuesto. Sin contribución positiva, mostrar «Sin equilibrio con estos supuestos». Con volumen cero dejar F sin asignar. Con P cero mostrar margen no calculable. Bloquear denominador de precio objetivo menor o igual a cero.
- En el cierre compara costo estándar con consumo, facturas y mermas reales. Separa diferencias de volumen, mezcla y costo. Muestra cobertura y faltantes. Una asignación analítica jamás crea un segundo gasto en Finanzas. La mano de obra puede ser fija o variable por componente, sin repetir sueldo ni cargas. Conserva históricos de receta y costos vigentes al vender.

### Pruebas obligatorias de costeo

Caso A. Renta $30,000, sueldos fijos con cargas $36,000, servicios base $9,000. F = $75,000. Abrir 25 días. Precio neto $150, ingredientes $45, empaque $5, consumo variable $5. V = $55 y contribución $95.

| Unidades por día | Mes | Fijo por unidad | Costo total | Resultado por unidad | Margen |
|---:|---:|---:|---:|---:|---:|
| 60 | 1,500 | $50 | $105 | $45 | 30.00% |
| 100 | 2,500 | $30 | $85 | $65 | 43.33% |
| 150 | 3,750 | $20 | $75 | $75 | 50.00% |

Con mezcla homogénea, equilibrio en 790 unidades al mes. En escenario base, 2,500 × $95 − $75,000 = $162,500 de resultado operativo modelado. Para margen objetivo de 40% sin comisión, $85 / 0.60 = $141.666… y se requieren al menos $141.67 netos. Con comisión adicional de 10% del neto, el objetivo sube a $170.

Caso B. F = $75,000, 1,000 bebidas de peso 1 y 1,000 platillos de peso 4. Asignar $15 por bebida y $60 por platillo. Total $75,000. Probar cero unidades, pago de renta duplicado, devolución después de cocinar, periodo incompleto, renta compartida y dos canales con comisiones distintas.

## 28B · Ingeniería de menú con IA

Cruza popularidad y contribución por categoría y canal, con periodo, umbrales y tamaño de muestra visibles. Identifica estrellas, productos populares de baja contribución, rentables poco solicitados y productos de bajo desempeño. Propón promociones, porciones y cambios con simulación previa. **Prueba:** un producto de contribución positiva con pérdida asignada no debe recomendarse para retiro automático. Mostrar el efecto si los fijos permanecen.

## 29 · Reputación

Encuesta por QR en ticket, quejas, seguimiento, reseñas mediante integración autorizada de Google Business Profile y respuestas sugeridas. **Prueba:** una reseña negativa crea seguimiento sin publicar ni enviar nada. Evita duplicados y protege identidad.

## 30 · Pantalla pública y autoservicio

Pantalla de pedidos en preparación y listos por folio anónimo, reconexión y aviso sonoro. Quiosco táctil de cliente con menú, variantes, cupones, pago, ticket, envío a cocina y borrado de sesión. **Prueba:** pago rechazado no se muestra como pagado. Una notificación repetida produce una comanda. El siguiente cliente no ve datos anteriores.

## 31 · Automatizaciones

Constructor de evento, condiciones y acciones con prueba en seco, historial, horarios, límites, deduplicación, reintentos y prevención de ciclos. Plantillas para retardos, mínimos, espera de mesa, anulaciones, clientes inactivos con consentimiento, cierre de caja, vencimientos, reservas y diferencias de inventario. **Prueba:** repetir evento de stock crea un borrador, nunca una orden enviada. Inhabilitar un plan detiene sus tareas nuevas.

## 32 · Pruebas integrales y liberación

Verifica controles por rol, empresa, plan y dispositivo, concurrencia, colas, sincronización, restauración en base aislada, regresiones de POS en hora pico, accesibilidad y protección de datos personales. Prueba asistencia → incidencia → nómina de prueba → conciliación → gasto agregado → costeo sin duplicar. Piloto por sucursal con activación gradual, alertas, manuales y reversión por módulo. Registra pendientes legales, técnicos y externos. Solicita aprobación antes de cualquier operación real.

## Referencias a revalidar al implementar

- [SAT · Recibo de nómina](https://wwwmatnp.sat.gob.mx/consultas/97722/comprobante-de-nomina)
- [SAT · Proveedores de certificación](https://www.sat.gob.mx/portal/public/tramites/lista-de-proveedores-autorizados-de-certificacion-de-cfdi)
- [IMSS · Sistema Único de Autodeterminación](https://www.imss.gob.mx/node/73917)
- [OpenStax · Margen de contribución](https://openstax.org/books/principles-managerial-accounting/pages/3-1-explain-contribution-margin-and-calculate-contribution-margin-per-unit-contribution-margin-ratio-and-total-contribution-margin)
- [OWASP · Autenticación](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)

**Orden inicial vigente:** realiza solo 17A, registra el diagnóstico y espera revisión. Los pasos posteriores son especificaciones para futuras autorizaciones.
