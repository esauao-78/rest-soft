export type SaasPlanCode = 'basico' | 'profesional' | 'premium_ia';

export type SaasModuleKey =
  | 'pos_mesas'
  | 'caja'
  | 'carta_qr'
  | 'inventario_simple'
  | 'kds'
  | 'recetas'
  | 'finanzas'
  | 'tienda'
  | 'reservas'
  | 'crm'
  | 'whatsapp_ia'
  // Módulos RESTIA V2 (Fases 17B–31)
  | 'rh.base'
  | 'rh.asistencia'
  | 'rh.horarios'
  | 'rh.incidencias'
  | 'rh.prenomina'
  | 'rh.nomina_mx'
  | 'rh.propinas'
  | 'rh.portal'
  | 'rh.whatsapp'
  | 'rh.talento'
  | 'operaciones.checklists'
  | 'operaciones.activos'
  | 'compras.avanzadas'
  | 'recetas.costeo'
  | 'menu.ia'
  | 'reputacion'
  | 'pantalla.pedidos'
  | 'autoservicio'
  | 'automatizaciones'
  // Módulos RESTIA V3 (Fases 33–57)
  | 'contabilidad.asistida'
  | 'contabilidad.integral'
  | 'contabilidad.sat'
  | 'contabilidad.ia'
  | 'contabilidad.despacho'
  | 'fiscal.facturama'
  | 'fiscal.autofactura'
  | 'fiscal.descarga'
  | 'equipos.mantenimiento'
  | 'marketing.crm'
  | 'marketing.email'
  | 'marketing.whatsapp'
  | 'marketing.creativo'
  | 'marketing.social'
  // Módulos RESTIA V4 (Fases 59–70 · desactivados inicialmente para clientes existentes)
  | 'operacion.perfiles_puesto'
  | 'operacion.mesero_visual'
  | 'operacion.kds_exclusivo'
  | 'operacion.limpieza'
  | 'operacion.cronometros_kds';

export interface SaasModuleDefinition {
  key: SaasModuleKey;
  label: string;
  category: 'core' | 'rh' | 'operaciones' | 'rentabilidad_ia' | 'experiencia' | 'contabilidad' | 'fiscal' | 'marketing';
  dependsOn: SaasModuleKey[];
  description: string;
}

export const SAAS_MODULE_CATALOG: readonly SaasModuleDefinition[] = [
  { key: 'pos_mesas', label: 'Mesas / POS', category: 'core', dependsOn: [], description: 'Plano interactivo de mesas, zonas y comandas.' },
  { key: 'caja', label: 'Caja y ventas', category: 'core', dependsOn: ['pos_mesas'], description: 'Turnos de caja, cobros parciales, propinas y cortes.' },
  { key: 'carta_qr', label: 'Carta QR', category: 'core', dependsOn: ['pos_mesas'], description: 'Menú digital por mesa con QR rotatorio.' },
  { key: 'inventario_simple', label: 'Inventario básico', category: 'core', dependsOn: [], description: 'Existencias, conteo físico y alertas de mínimos.' },
  { key: 'kds', label: 'Cocina KDS', category: 'core', dependsOn: ['pos_mesas'], description: 'Pantallas de cocina y barra en tiempo real.' },
  { key: 'recetas', label: 'Recetas y proveedores', category: 'core', dependsOn: ['inventario_simple'], description: 'Recetas, subrecetas, mermas, CPP y compras.' },
  { key: 'finanzas', label: 'Finanzas y bancos', category: 'core', dependsOn: ['caja'], description: 'P&L, flujo de efectivo, bancos y CxC/CxP.' },
  { key: 'tienda', label: 'Tienda y reparto', category: 'core', dependsOn: ['pos_mesas'], description: 'Tienda pública en línea y gestión de repartidores.' },
  { key: 'reservas', label: 'Reservas', category: 'core', dependsOn: ['pos_mesas'], description: 'Reservaciones de mesas en línea y lista de espera.' },
  { key: 'crm', label: 'Clientes y puntos', category: 'core', dependsOn: [], description: 'Fidelización, tarjeta QR Mi Club y descuentos.' },
  { key: 'whatsapp_ia', label: 'WhatsApp y Agentes IA', category: 'core', dependsOn: [], description: 'Atención automatizada con Evolution API y LLMs.' },
  // RESTIA V2
  { key: 'rh.base', label: 'RH · Expedientes y Patrones', category: 'rh', dependsOn: [], description: 'Dashboard RH, expedientes, contratos, historial salarial y documentos privados.' },
  { key: 'rh.asistencia', label: 'RH · Reloj Checador', category: 'rh', dependsOn: ['rh.base'], description: 'Quiosco tablet, PIN hash, QR dinámico 30s y modo offline.' },
  { key: 'rh.horarios', label: 'RH · Horarios Laborales', category: 'rh', dependsOn: ['rh.base'], description: 'Turnos fijos, nocturnos, partidos e intercambios.' },
  { key: 'rh.incidencias', label: 'RH · Incidencias y Vacaciones', category: 'rh', dependsOn: ['rh.base'], description: 'Tolerancias, justificantes, incapacidades y saldos vacacionales.' },
  { key: 'rh.propinas', label: 'RH · Reparto de Propinas', category: 'rh', dependsOn: ['rh.base', 'caja'], description: 'Conciliación de propinas POS y reparto determinista.' },
  { key: 'rh.prenomina', label: 'RH · Prenómina', category: 'rh', dependsOn: ['rh.base', 'rh.incidencias'], description: 'Cortes por patrón, bonos, comisiones y anticipos.' },
  { key: 'rh.nomina_mx', label: 'RH · Nómina Fiscal MX y CFDI 1.2', category: 'rh', dependsOn: ['rh.base', 'rh.prenomina'], description: 'Motor ISR/IMSS/INFONAVIT/ISN, CFDI nómina 1.2 y SUA.' },
  { key: 'rh.portal', label: 'RH · Portal del Empleado PWA', category: 'rh', dependsOn: ['rh.base'], description: 'App del empleado para horarios, checadas, solicitudes y recibos.' },
  { key: 'rh.whatsapp', label: 'RH · Agente WhatsApp', category: 'rh', dependsOn: ['rh.base', 'whatsapp_ia'], description: 'Consultas de horarios y solicitudes de personal por WhatsApp.' },
  { key: 'rh.talento', label: 'RH · Talento e Inducción', category: 'rh', dependsOn: ['rh.base'], description: 'Vacantes, candidatos, cursos, manuales y evaluaciones.' },
  { key: 'operaciones.checklists', label: 'Operaciones · Checklists', category: 'operaciones', dependsOn: [], description: 'Apertura, cierre, limpieza y seguridad por turno.' },
  { key: 'operaciones.activos', label: 'Operaciones · Activos e Higiene', category: 'operaciones', dependsOn: [], description: 'Ficha QR de equipo, mantenimiento, temperaturas y fumigación.' },
  { key: 'compras.avanzadas', label: 'Compras Avanzadas', category: 'operaciones', dependsOn: ['recetas'], description: 'Requisiciones, cotizaciones comparables y recepciones parciales.' },
  { key: 'recetas.costeo', label: 'Recetas · Costeo y Rentabilidad', category: 'rentabilidad_ia', dependsOn: ['recetas'], description: 'Gastos del local, escenarios Bajo/Base/Alto, margen y equilibrio (sin requerir RH).' },
  { key: 'menu.ia', label: 'Ingeniería de Menú con IA', category: 'rentabilidad_ia', dependsOn: ['recetas.costeo'], description: 'Matriz popularidad vs contribución y simulador de cambios.' },
  { key: 'reputacion', label: 'Reputación y Reseñas', category: 'experiencia', dependsOn: [], description: 'Encuesta QR en ticket, seguimiento de quejas y Google Business.' },
  { key: 'pantalla.pedidos', label: 'Pantalla Pública de Pedidos', category: 'experiencia', dependsOn: ['kds'], description: 'Monitor de folios en preparación y listos para entrega.' },
  { key: 'autoservicio', label: 'Quiosco Autoservicio', category: 'experiencia', dependsOn: ['pos_mesas'], description: 'Quiosco táctil para que el cliente ordene y pague.' },
  { key: 'automatizaciones', label: 'Motor de Automatizaciones', category: 'operaciones', dependsOn: [], description: 'Reglas evento → condición → acción con prueba en seco.' },
  // RESTIA V3
  { key: 'contabilidad.asistida', label: 'Contabilidad · Asistida', category: 'contabilidad', dependsOn: ['finanzas'], description: 'Propuestas contables revisables y exportables.' },
  { key: 'contabilidad.integral', label: 'Contabilidad · Integral', category: 'contabilidad', dependsOn: ['contabilidad.asistida'], description: 'Catálogo jerárquico, libros oficiales y cierres.' },
  { key: 'contabilidad.sat', label: 'Contabilidad · Electrónica SAT (Anexo 24)', category: 'contabilidad', dependsOn: ['contabilidad.integral'], description: 'Catálogo, balanza y pólizas XML validadas.' },
  { key: 'contabilidad.ia', label: 'Contabilidad · Contador IA', category: 'contabilidad', dependsOn: ['contabilidad.asistida'], description: 'Consultas de solo lectura sobre cifras con fuente y fecha.' },
  { key: 'contabilidad.despacho', label: 'Contabilidad · Portal de Despachos', category: 'contabilidad', dependsOn: ['contabilidad.integral'], description: 'Acceso externo por invitación Clerk, RFC y vigencia.' },
  { key: 'fiscal.facturama', label: 'Fiscal · Facturama Multiemisor y CSD', category: 'fiscal', dependsOn: ['caja'], description: 'Alta de entidades por RFC, CSD .cer/.key y timbrado sandbox/API Lite.' },
  { key: 'fiscal.autofactura', label: 'Fiscal · Autofacturación QR', category: 'fiscal', dependsOn: ['fiscal.facturama'], description: 'Portal público por token aleatorio con control de concurrencia.' },
  { key: 'fiscal.descarga', label: 'Fiscal · CFDI Recibidos y Descarga SAT', category: 'fiscal', dependsOn: ['contabilidad.integral'], description: 'Importación XML/ZIP deduplicada y conector de descarga SAT.' },
  { key: 'equipos.mantenimiento', label: 'Equipos · Mantenimiento Preventivo y Correctivo', category: 'operaciones', dependsOn: [], description: 'Inventario de equipos, QR revocable, órdenes, garantías y paros.' },
  { key: 'marketing.crm', label: 'Marketing · CRM y Permisos LFPDPPP', category: 'marketing', dependsOn: ['crm'], description: 'Consentimiento por canal/finalidad, audiencias y exclusiones.' },
  { key: 'marketing.email', label: 'Marketing · Correo Masivo', category: 'marketing', dependsOn: ['marketing.crm'], description: 'Campañas con Resend Broadcasts, bajas y control de rebotes.' },
  { key: 'marketing.whatsapp', label: 'Marketing · Automatizaciones WhatsApp', category: 'marketing', dependsOn: ['marketing.crm', 'whatsapp_ia'], description: 'Flujos con permiso, plantillas aprobadas y ventana de servicio.' },
  { key: 'marketing.creativo', label: 'Marketing · Estudio Creativo IA', category: 'marketing', dependsOn: ['marketing.crm'], description: 'Creatividades desde fotos reales con precios verificados.' },
  { key: 'marketing.social', label: 'Marketing · Calendario Social (Zernio / Meta)', category: 'marketing', dependsOn: ['marketing.creativo'], description: 'Programación y publicación orgánica con un proveedor por destino.' },
  // Módulos RESTIA V4 (apagados por defecto hasta autorización por plan/empresa/sucursal)
  { key: 'operacion.perfiles_puesto', label: 'V4 · Perfiles Operativos y Cambio de Empleado', category: 'operaciones', dependsOn: [], description: 'Pantalla inicial por puesto, vista previa y cambio rápido por PIN en tablet compartida.' },
  { key: 'operacion.mesero_visual', label: 'V4 · Restia Meseros (Comanda Visual)', category: 'operaciones', dependsOn: ['pos_mesas', 'operacion.perfiles_puesto'], description: 'Interfaz táctil exclusiva para meseros con catálogo fotográfico y bloqueos en servidor.' },
  { key: 'operacion.kds_exclusivo', label: 'V4 · Restia Kitchen y Barra (Monitor Negro)', category: 'operaciones', dependsOn: ['kds', 'operacion.perfiles_puesto'], description: 'Monitor negro full-screen exclusivo por estación sin precios ni menús administrativos.' },
  { key: 'operacion.limpieza', label: 'V4 · Roles de Limpieza y Rotación', category: 'operaciones', dependsOn: ['operacion.perfiles_puesto'], description: 'Planificador diario/semanal/mensual, rotación automática, QR de áreas y limpieza de mesas.' },
  { key: 'operacion.cronometros_kds', label: 'V4 · Cronómetros de Preparación KDS', category: 'operaciones', dependsOn: ['kds'], description: 'Cuenta regresiva sincronizada al servidor por producto y estación.' },
] as const;

export type ModuleEntitlementSource = 'plan' | 'addon' | 'exception';

export interface SaasModuleEntitlement {
  id: string;
  organizationId: string;
  /** null = aplica a toda la empresa; string = aplica solo a esa sucursal */
  branchId: string | null;
  moduleKey: SaasModuleKey;
  source: ModuleEntitlementSource;
  enabled: boolean;
  expiresAt: string | null;
  monthlyAddonPriceCents: number;
  consentRecorded: boolean;
  reason: string;
  updatedBy: string;
  updatedAt: string;
}

export type SubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'grace_period'
  | 'canceled'
  | 'expired';

export interface SaasPlanQuotas {
  aiRunsMonthly: number;
  whatsappMessagesMonthly: number;
  cfdiStampsMonthly: number;
}

export interface SaasPlanVersion {
  id: string;
  code: SaasPlanCode;
  version: number;
  name: string;
  tagline: string;
  /** Precio mensual por sucursal en centavos MXN antes de IVA (editable) */
  monthlyPricePerBranchCents: number;
  /** No publicar precios ni activar excedentes automáticos sin aprobación */
  published: boolean;
  autoOverageEnabled: boolean;
  trialDays: number;
  modules: SaasModuleKey[];
  quotas: SaasPlanQuotas;
  updatedAt: string;
}

export interface SaasCoupon {
  code: string;
  label: string;
  percentOff?: number;
  fixedOffCents?: number;
  active: boolean;
}

export interface MercadoPagoQuote {
  planCode: SaasPlanCode;
  planVersionId: string;
  planName: string;
  branchCount: number;
  couponCode: string | null;
  subtotalBeforeIvaCents: number;
  discountCents: number;
  netBeforeIvaCents: number;
  ivaCents: number;
  totalWithIvaCents: number;
}

/** Suscripción mensual en Mercado Pago */
export interface MercadoPagoSubscriptionState {
  id: string;
  /** Cuenta de Mercado Pago de Restia que cobra */
  account: string;
  reference: string;
  status: 'pending' | 'authorized' | 'paused' | 'cancelled';
  /** Plan que se aplica al confirmarse el siguiente pago */
  quote: MercadoPagoQuote;
  nextPaymentDate: string | null;
  /** null = todavía no hay ningún pago confirmado */
  lastPaidAt: string | null;
}

export interface SaasSubscriptionRecord {
  mercadoPago?: MercadoPagoSubscriptionState;
  id: string;
  organizationId: string;
  organizationName: string;
  planCode: SaasPlanCode;
  planVersionId: string;
  branchCount: number;
  status: SubscriptionStatus;
  trialEndsAt: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  gracePeriodEndsAt: string | null;
  couponCode: string | null;
  subtotalBeforeIvaCents: number;
  discountCents: number;
  netBeforeIvaCents: number;
  ivaCents: number;
  totalWithIvaCents: number;
  prorationCreditCents: number;
  prorationChargeCents: number;
  lastProrationSummary: string | null;
  paymentRetryCount: number;
  maxRetries: number;
  stripeCustomerId: string;
  stripeSubscriptionId: string;
  stripePortalUrl: string;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  /** Política de conservación de datos tras cancelación */
  dataRetentionUntil: string | null;
  /** Permisos opcionales sobrescritos por sucursal */
  branchModuleOverrides: Record<string, SaasModuleKey[]>;
  updatedAt: string;
}

export interface SaasUsageSummary {
  organizationId: string;
  periodLabel: string;
  aiRunsUsed: number;
  aiRunsQuota: number;
  /** El plan permite seguir usando IA al pasar la cuota */
  aiOverageAllowed: boolean;
  whatsappMessagesUsed: number;
  whatsappMessagesQuota: number;
  cfdiStampsUsed: number;
  cfdiStampsQuota: number;
  overageBlocked: boolean;
}

export interface SaasBillingEvent {
  id: string;
  eventId: string;
  organizationId: string;
  type:
    | 'subscription.created'
    | 'invoice.paid'
    | 'invoice.payment_failed'
    | 'subscription.plan_changed'
    | 'subscription.trial_expired'
    | 'subscription.canceled'
    | 'subscription.reactivated';
  amountCents: number;
  detail: string;
  createdAt: string;
}

export interface PlatformSupportAccessGrant {
  id: string;
  organizationId: string;
  organizationName: string;
  grantedByAdminEmail: string;
  reason: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface PlatformIntegrationHealth {
  name: string;
  status: 'healthy' | 'sandbox' | 'degraded';
  detail: string;
}

export interface PlatformTenantSummary {
  organizationId: string;
  organizationName: string;
  slug: string;
  branchCount: number;
  subscription: SaasSubscriptionRecord;
  usage: SaasUsageSummary;
}

export interface GlobalPaymentGatewayConfig {
  stripeEnabled: boolean;
  stripeMode: 'test' | 'live';
  stripePublishableKey: string;
  hasStripeSecretKey: boolean;
  stripeSecretKeyMasked: string;
  hasStripeWebhookSecret: boolean;
  stripeWebhookSecretMasked: string;
  mercadoPagoEnabled: boolean;
  mercadoPagoMode: 'sandbox' | 'live';
  mercadoPagoPublicKey: string;
  hasMercadoPagoAccessToken: boolean;
  mercadoPagoAccessTokenMasked: string;
  hasMercadoPagoWebhookSecret: boolean;
  mercadoPagoWebhookSecretMasked: string;
  updatedAt: string;
}

export interface PlatformOverviewResponse {
  mrrBeforeIvaCents: number;
  activeRestaurants: number;
  trialingRestaurants: number;
  pastDueRestaurants: number;
  canceledRestaurants: number;
  churnRatePercent: number;
  estimatedMarginPercent: number;
  estimatedMarginCents: number;
  plans: SaasPlanVersion[];
  coupons: SaasCoupon[];
  tenants: PlatformTenantSummary[];
  integrationHealth: PlatformIntegrationHealth[];
  supportGrants: PlatformSupportAccessGrant[];
  billingEvents: SaasBillingEvent[];
  globalPaymentConfig?: GlobalPaymentGatewayConfig;
  moduleEntitlements?: SaasModuleEntitlement[];
}

export const SAAS_DATA_RETENTION_POLICY = {
  activeShiftProtection:
    'Nunca se interrumpe el cierre de ventas activas ni el corte de caja en curso por impago.',
  gracePeriodDays: 7,
  readOnlyExportDaysAfterCancel: 30,
  totalRetentionDaysBeforePurge: 90,
  summary:
    'Ante impago se otorga un periodo de gracia de 7 días sin interrumpir cierres de caja activos. Tras cancelación, el restaurante conserva acceso de solo lectura y exportación completa en JSON/CSV durante 30 días, y los registros fiscales/auditoría se conservan cifrados 90 días antes de purga programada.',
} as const;
