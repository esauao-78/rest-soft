import type { InvoicingState, StoredInvoice } from '../invoicing/invoicing-state';
import type {
  AccountingAccount,
  AccountingCostCenter,
  AccountingFiscalYear,
  AccountingPeriod,
  AccountingRuleException,
  AiUsageMetric,
  AuditLogEntry,
  AuthUserProfile,
  BankAccountRecord,
  BankMovementRecord,
  BranchContingencyPolicy,
  BranchOperationalConfig,
  BranchSummary,
  CashSession,
  CatalogCategory,
  CatalogProduct,
  BankImportBatchSummary,
  BankStatementLine,
  CfdiVaultRecord,
  CostingBudgetRecord,
  DeliveryRouteRecord,
  DeliveryTripRecord,
  DriverSettlementRecord,
  LogisticsBranchPolicy,
  OrderServiceReviewRecord,
  PushNotificationInboxItem,
  ServiceRecoveryCaseRecord,
  SatDownloadBatchRequest,
  SatDownloadConnectorConfig,
  BudgetLineRecord,
  ExternalFirmGrant,
  FixedAssetRecord,
  PortfolioAccountDocument,
  PortfolioUnappliedPayment,
  TaxRuleConfig,
  TaxWorkpaperRecord,
  CustomerRecord,
  DeliveryAssignmentRecord,
  DemoCoupon,
  DemoPromotion,
  CreditNoteRecord,
  EquipmentAsset,
  EquipmentTransferRecord,
  ExpenseRecord,
  FiscalCancellationWorkflow,
  FiscalEntityCsdRecord,
  GlobalTicketCorrectionRequest,
  PaymentComplementRecord,
  PayrollStampRecord,
  StampLedgerEntry,
  StampPoolAccount,
  StampReservationRecord,
  FloorState,
  GlobalPaymentGatewayConfig,
  HrAttendanceAdjustment,
  HrAttendanceEvent,
  HrAttendancePolicy,
  HrDocumentAccessLog,
  HrEmployeeCredential,
  HrEmployeeDocument,
  HrEmployer,
  HrEmployment,
  HrIncidentRecord,
  HrKioskDevice,
  HrLeaveRequest,
  HrLoanAdvanceRecord,
  HrMxFiscalParameters,
  HrPayrollPeriod,
  HrPayrollReceipt,
  HrPerson,
  HrPortalAnnouncement,
  HrPortalCorrectionRequest,
  HrPortalCourseAssignment,
  HrPortalDocumentDelivery,
  HrPortalObjective,
  HrPortalSession,
  HrPortalStepUpChallenge,
  HrQrChallenge,
  HrSalaryHistoryEntry,
  HrShiftAssignment,
  HrShiftSwapRequest,
  HrTipPoolRecord,
  HrVacationBalance,
  HrWorkSchedule,
  InventoryIngredient,
  InventoryMovement,
  StockCountRecord,
  InventoryTransferRecord,
  InvitationRecord,
  JournalEntry,
  KdsTicket,
  LoyaltyPointEntry,
  LoyaltyProgramConfig,
  MaintenanceOrder,
  MaintenancePlan,
  MemberRecord,
  ModifierGroup,
  OnboardingState,
  OpeningBalanceBatch,
  OrderPaymentEntry,
  OrderRefundEntry,
  OrganizationSummary,
  OutboxEvent,
  OwnDriverRecord,
  PersistedOrder,
  PrintAgentPairing,
  PrintJobRecord,
  PrinterDeviceConfig,
  ProductCatalogItem,
  ProductRecipe,
  PurchaseRecord,
  ReceivablePayableRecord,
  ReservationRecord,
  StorefrontConfig,
  SubRecipe,
  SupplierRecord,
  TableQrSession,
  WaiterNotification,
  WhatsAppBotConfig,
  WhatsAppConversation,
  MerchantPaymentConfig,
  MetaSignupSettings,
  OwnerAssistantRecord,
  AutomationRun,
  EmailCampaign,
  MessageCampaign,
  SharedLink,
  SocialConnection,
  SocialContact,
  EmailConnection,
  FlowEnrollment,
  FlowRecord,
  FormRecord,
  FormResponse,
  PromoPage,
  BranchAutomations,
  TaskRecord,
  MercadoPagoIntentRecord,
  MercadoPagoWebhookLog,
  CfdiTaxpayerConfig,
  CfdiInvoiceRecord,
  SaasPlanVersion,
  SaasCoupon,
  SaasModuleEntitlement,
  SaasSubscriptionRecord,
  SaasBillingEvent,
  PlatformSupportAccessGrant,
  StoreMercadoPagoConnection,
  ExpenseCategoryRecord,
  PaymentTerms,
  ReceivableSettlement,
  OtherTransactionRecord,
  AccountReconciliation,
  DiscountReasonRecord,
} from '@mesa-norte/contracts';
import type { StoreDesignState } from '../commerce/store-design.service';
import type { StorePaymentRecord } from '../commerce/store-payment-record';
import {
  createInitialCategoriesByOrg,
  createInitialConfigByBranch,
  createInitialModifierTemplatesByOrg,
  createInitialProductsByOrg,
} from './catalog-seed';

export interface PersistedTenantDatabase {
  organizations: OrganizationSummary[];
  users: AuthUserProfile[];
  branches: BranchSummary[];
  memberships: Array<MemberRecord & { organizationId: string }>;
  /** Secretos server-side de PIN operativo (hash scrypt + bloqueo progresivo) — NUNCA se serializan al navegador */
  operationalPinSecretsByMembershipId?: Record<
    string,
    { hash: string; failedAttempts: number; lockedUntil: string | null }
  >;
  invitations: InvitationRecord[];
  floorsByBranch: Record<string, FloorState>;
  onboardingByOrg: Record<string, OnboardingState>;
  categoriesByOrg: Record<string, CatalogCategory[]>;
  productsByOrg: Record<string, CatalogProduct[]>;
  modifierTemplatesByOrg: Record<string, ModifierGroup[]>;
  configByBranch: Record<string, BranchOperationalConfig>;
  ordersByBranch: Record<string, PersistedOrder[]>;
  kdsTicketsByBranch: Record<string, KdsTicket[]>;
  notificationsByBranch: Record<string, WaiterNotification[]>;
  cashSessionsByBranch: Record<string, CashSession[]>;
  paymentsByBranch: Record<string, OrderPaymentEntry[]>;
  refundsByBranch: Record<string, OrderRefundEntry[]>;
  printPairingsByBranch: Record<string, PrintAgentPairing[]>;
  printersByBranch: Record<string, PrinterDeviceConfig[]>;
  printJobsByBranch: Record<string, PrintJobRecord[]>;
  contingencyPolicyByBranch: Record<string, BranchContingencyPolicy>;
  ingredientsByBranch: Record<string, InventoryIngredient[]>;
  /** Categorías de ingredientes; sin valor = las de ejemplo */
  ingredientCategoriesByBranch?: Record<string, string[]>;
  subRecipesByOrg: Record<string, SubRecipe[]>;
  productRecipesByOrg: Record<string, ProductRecipe[]>;
  suppliersByOrg: Record<string, SupplierRecord[]>;
  purchasesByBranch: Record<string, PurchaseRecord[]>;
  transfersByOrg: Record<string, InventoryTransferRecord[]>;
  inventoryMovementsByBranch: Record<string, InventoryMovement[]>;
  stockCountsByBranch?: Record<string, StockCountRecord[]>;
  processedInventoryEventKeys: Record<string, unknown>;
  bankAccountsByOrg: Record<string, BankAccountRecord[]>;
  expensesByBranch: Record<string, ExpenseRecord[]>;
  arApByBranch: Record<string, ReceivablePayableRecord[]>;
  bankMovementsByOrg: Record<string, BankMovementRecord[]>;
  expenseCategoriesByOrg?: Record<string, ExpenseCategoryRecord[]>;
  paymentTermsByOrg?: Record<string, PaymentTerms[]>;
  receivableSettlementsByOrg?: Record<string, ReceivableSettlement[]>;
  otherTransactionsByOrg?: Record<string, OtherTransactionRecord[]>;
  accountReconciliationsByOrg?: Record<string, AccountReconciliation[]>;
  discountReasonsByOrg?: Record<string, DiscountReasonRecord[]>;
  /** Costo de receta de cada cuenta al momento de cobrarla */
  orderCostsByOrg?: Record<string, Record<string, number>>;
  customersByOrg: Record<string, CustomerRecord[]>;
  loyaltyConfigByOrg: Record<string, LoyaltyProgramConfig>;
  loyaltyLedgerByOrg: Record<string, LoyaltyPointEntry[]>;
  reservationsByBranch: Record<string, ReservationRecord[]>;
  storefrontByBranch: Record<string, StorefrontConfig>;
  qrSessionsByBranch: Record<string, TableQrSession[]>;
  driversByBranch: Record<string, OwnDriverRecord[]>;
  deliveryAssignmentsByBranch: Record<string, DeliveryAssignmentRecord[]>;
  orderTrackingByToken: Record<
    string,
    { organizationId: string; branchId: string; orderId: string; createdAt: string }
  >;
  whatsappConfigByBranch: Record<string, WhatsAppBotConfig>;
  whatsappConversationsByBranch: Record<string, WhatsAppConversation[]>;
  aiUsageMetricsByBranch: Record<string, AiUsageMetric[]>;
  processedWhatsappEventIds: Record<string, unknown>;
  merchantPaymentConfigByBranch: Record<string, MerchantPaymentConfig>;
  mpIntentsByBranch: Record<string, MercadoPagoIntentRecord[]>;
  mpWebhookLogsByBranch: Record<string, MercadoPagoWebhookLog[]>;
  processedMpEventIds: Record<string, { outcome: string; receivedAt: string }>;
  cfdiTaxpayerConfigByBranch: Record<string, CfdiTaxpayerConfig>;
  cfdiInvoicesByOrg: Record<string, CfdiInvoiceRecord[]>;
  pacSandboxIssuedByRequestId: Record<string, { uuid: string; stampedAt: string }>;
  saasPlans: SaasPlanVersion[];
  saasCoupons: SaasCoupon[];
  saasSubscriptionsByOrg: Record<string, SaasSubscriptionRecord>;
  saasBillingEvents: SaasBillingEvent[];
  processedStripeEventIds: Record<string, { type: string; receivedAt: string }>;
  platformSupportGrants: PlatformSupportAccessGrant[];
  globalPaymentConfig?: GlobalPaymentGatewayConfig;
  storeMercadoPagoByOrg?: Record<string, StoreMercadoPagoConnection>;
  storePayments?: Record<string, StorePaymentRecord>;
  storeDesignByBranch?: Record<string, StoreDesignState>;
  invoicing?: InvoicingState;
  invoicesByOrg?: Record<string, StoredInvoice[]>;
  encryptedPaymentSecrets?: Record<string, string>;
  /** Claves de IA: `global:<proveedor>` o `org:<id>:<proveedor>` */
  encryptedProviderSecrets?: Record<string, string>;
  /** Modelo elegido en /plataforma */
  aiModel?: string;
  metaSignup?: MetaSignupSettings;
  ownerAssistantByBranch?: Record<string, OwnerAssistantRecord>;
  tasksByBranch?: Record<string, TaskRecord[]>;
  automationsByBranch?: Record<string, BranchAutomations>;
  automationRunsByOrg?: Record<string, AutomationRun[]>;
  promoPagesByBranch?: Record<string, PromoPage[]>;
  flowsByBranch?: Record<string, FlowRecord[]>;
  flowEnrollmentsByBranch?: Record<string, FlowEnrollment[]>;
  emailConnectionByOrg?: Record<string, EmailConnection>;
  emailCampaignsByBranch?: Record<string, EmailCampaign[]>;
  messageCampaignsByBranch?: Record<string, MessageCampaign[]>;
  sharedLinksByBranch?: Record<string, SharedLink[]>;
  socialConnectionByBranch?: Record<string, SocialConnection>;
  socialContactsByBranch?: Record<string, SocialContact[]>;
  formsByBranch?: Record<string, FormRecord[]>;
  formResponsesByBranch?: Record<string, FormResponse[]>;
  googleReviewByBranch?: Record<string, { organizationId: string; url: string }>;
  encryptionKeyState?: { keyId: string; since: string };
  saasModuleEntitlements?: SaasModuleEntitlement[];
  hrEmployersByOrg?: Record<string, HrEmployer[]>;
  hrPeopleByOrg?: Record<string, HrPerson[]>;
  hrEmploymentsByOrg?: Record<string, HrEmployment[]>;
  hrSalaryHistoryByOrg?: Record<string, HrSalaryHistoryEntry[]>;
  hrDocumentsByOrg?: Record<string, HrEmployeeDocument[]>;
  hrDocumentAccessLogsByOrg?: Record<string, HrDocumentAccessLog[]>;
  encryptedHrSecrets?: Record<string, string>;
  hrKioskDevicesByOrg?: Record<string, HrKioskDevice[]>;
  hrCredentialsByOrg?: Record<string, HrEmployeeCredential[]>;
  hrPinHashesByOrg?: Record<string, Record<string, string>>;
  hrQrChallengesByOrg?: Record<string, HrQrChallenge[]>;
  hrAttendanceEventsByOrg?: Record<string, HrAttendanceEvent[]>;
  hrAttendanceAdjustmentsByOrg?: Record<string, HrAttendanceAdjustment[]>;
  costingBudgetsByBranch?: Record<string, CostingBudgetRecord[]>;
  hrSchedulesByOrg?: Record<string, HrWorkSchedule[]>;
  hrShiftAssignmentsByOrg?: Record<string, HrShiftAssignment[]>;
  hrShiftSwapsByOrg?: Record<string, HrShiftSwapRequest[]>;
  hrPoliciesByBranch?: Record<string, HrAttendancePolicy>;
  hrIncidentsByOrg?: Record<string, HrIncidentRecord[]>;
  hrVacationBalancesByOrg?: Record<string, HrVacationBalance[]>;
  hrLeaveRequestsByOrg?: Record<string, HrLeaveRequest[]>;
  hrFiscalParamsByOrg?: Record<string, HrMxFiscalParameters>;
  hrTipPoolsByOrg?: Record<string, HrTipPoolRecord[]>;
  hrLoansAdvancesByOrg?: Record<string, HrLoanAdvanceRecord[]>;
  hrPayrollPeriodsByOrg?: Record<string, HrPayrollPeriod[]>;
  hrPayrollReceiptsByOrg?: Record<string, HrPayrollReceipt[]>;
  hrPayrollPacByRequestId?: Record<string, { uuid: string; stampedAt: string }>;
  hrPortalSessionsByOrg?: Record<string, HrPortalSession[]>;
  hrPortalStepUpByOrg?: Record<string, HrPortalStepUpChallenge[]>;
  hrPortalAnnouncementsByOrg?: Record<string, HrPortalAnnouncement[]>;
  hrPortalObjectivesByOrg?: Record<string, HrPortalObjective[]>;
  hrPortalCoursesByOrg?: Record<string, HrPortalCourseAssignment[]>;
  hrPortalCorrectionsByOrg?: Record<string, HrPortalCorrectionRequest[]>;
  hrPortalDeliveriesByOrg?: Record<string, HrPortalDocumentDelivery[]>;
  equipmentByOrg?: Record<string, EquipmentAsset[]>;
  equipmentTransfersByOrg?: Record<string, EquipmentTransferRecord[]>;
  maintenancePlansByOrg?: Record<string, MaintenancePlan[]>;
  maintenanceOrdersByOrg?: Record<string, MaintenanceOrder[]>;
  fiscalEntitiesByOrg?: Record<string, FiscalEntityCsdRecord[]>;
  accountingFiscalYearsByOrg?: Record<string, AccountingFiscalYear[]>;
  accountingPeriodsByOrg?: Record<string, AccountingPeriod[]>;
  accountingCostCentersByOrg?: Record<string, AccountingCostCenter[]>;
  accountingAccountsByOrg?: Record<string, AccountingAccount[]>;
  accountingOpeningBatchesByOrg?: Record<string, OpeningBalanceBatch[]>;
  accountingJournalEntriesByOrg?: Record<string, JournalEntry[]>;
  accountingRuleExceptionsByOrg?: Record<string, AccountingRuleException[]>;
  fiscalStampPoolsByOrg?: Record<string, StampPoolAccount[]>;
  fiscalStampLedgerByOrg?: Record<string, StampLedgerEntry[]>;
  fiscalStampReservationsByOrg?: Record<string, StampReservationRecord[]>;
  fiscalPaymentComplementsByOrg?: Record<string, PaymentComplementRecord[]>;
  fiscalCreditNotesByOrg?: Record<string, CreditNoteRecord[]>;
  fiscalCancellationWorkflowsByOrg?: Record<string, FiscalCancellationWorkflow[]>;
  fiscalGlobalCorrectionsByOrg?: Record<string, GlobalTicketCorrectionRequest[]>;
  fiscalPayrollStampsByOrg?: Record<string, PayrollStampRecord[]>;
  cfdiVaultRecordsByOrg?: Record<string, CfdiVaultRecord[]>;
  satDownloadConfigsByOrg?: Record<string, SatDownloadConnectorConfig[]>;
  satDownloadRequestsByOrg?: Record<string, SatDownloadBatchRequest[]>;
  bankStatementLinesByOrg?: Record<string, BankStatementLine[]>;
  bankImportBatchesByOrg?: Record<string, BankImportBatchSummary[]>;
  taxRulesByOrg?: Record<string, TaxRuleConfig[]>;
  taxWorkpapersByOrg?: Record<string, TaxWorkpaperRecord[]>;
  portfolioDocumentsByOrg?: Record<string, PortfolioAccountDocument[]>;
  portfolioUnappliedByOrg?: Record<string, PortfolioUnappliedPayment[]>;
  fixedAssetsByOrg?: Record<string, FixedAssetRecord[]>;
  accountingBudgetsByOrg?: Record<string, BudgetLineRecord[]>;
  accountingFirmGrantsByOrg?: Record<string, ExternalFirmGrant[]>;
  outboxEvents: OutboxEvent[];
  idempotencyStore: Record<string, { requestHash: string; response: unknown }>;
  /** Fases 69A–69K · Logística, recepción, GPS, PIN, rutas, liquidación, evaluación y push */
  logisticsPoliciesByBranch?: Record<string, LogisticsBranchPolicy>;
  deliveryTripsByBranch?: Record<string, DeliveryTripRecord[]>;
  deliveryPinSecretsByTripId?: Record<
    string,
    { hash: string; plainForClientView: string; consumed: boolean }
  >;
  deliveryRoutesByBranch?: Record<string, DeliveryRouteRecord[]>;
  driverSettlementsByBranch?: Record<string, DriverSettlementRecord[]>;
  serviceReviewsByBranch?: Record<string, OrderServiceReviewRecord[]>;
  recoveryCasesByBranch?: Record<string, ServiceRecoveryCaseRecord[]>;
  notificationInboxByOrg?: Record<string, PushNotificationInboxItem[]>;
  auditLogs: AuditLogEntry[];
}

const CATALOG_BRISA: ProductCatalogItem[] = [
  { id: 'prod-california', name: 'California', category: 'Sushi y Rollos', priceCents: 15000 },
  { id: 'prod-rollo-pacifico', name: 'Rollo Pacífico', category: 'Sushi y Rollos', priceCents: 17500 },
  { id: 'prod-aguachile-verde', name: 'Aguachile Verde', category: 'Mariscos', priceCents: 19500 },
  { id: 'prod-ceviche-mazatleco', name: 'Ceviche Mazatleco', category: 'Mariscos', priceCents: 18500 },
  { id: 'prod-tacos-gobernador', name: 'Tacos Gobernador', category: 'Mariscos', priceCents: 14500 },
  { id: 'prod-tostada-atun', name: 'Tostada de Atún', category: 'Mariscos', priceCents: 12000 },
  { id: 'prod-camarones-zarandeados', name: 'Camarones Zarandeados', category: 'Mariscos', priceCents: 26000 },
  { id: 'prod-refresco', name: 'Refresco', category: 'Bebidas', priceCents: 3500 },
  { id: 'prod-limonada-mineral', name: 'Limonada Mineral', category: 'Bebidas', priceCents: 4500 },
  { id: 'prod-agua-horchata', name: 'Agua de Horchata', category: 'Bebidas', priceCents: 4000 },
];

const CATALOG_FARO: ProductCatalogItem[] = [
  { id: 'faro-aguachile-negro', name: 'Aguachile Negro del Faro', category: 'Mariscos', priceCents: 24000 },
  { id: 'faro-coctel-camaron', name: 'Cóctel de Camarón Grande', category: 'Mariscos', priceCents: 21000 },
  { id: 'faro-pescado-zarandeado', name: 'Pescado Zarandeado', category: 'Mariscos', priceCents: 32000 },
  { id: 'faro-refresco', name: 'Refresco', category: 'Bebidas', priceCents: 3500 },
  { id: 'faro-cerveza', name: 'Cerveza Pacífico', category: 'Bebidas', priceCents: 5500 },
];

const DEFAULT_COUPONS: DemoCoupon[] = [
  { code: 'BRISA10', label: 'Cupón BRISA10 (10%)', description: '10% de descuento.', percent: 10 },
  { code: 'MAZATLAN50', label: 'Cupón MAZATLAN50 (-$50)', description: '$50.00 MXN directo.', fixedCents: 5000 },
  { code: 'VIP15', label: 'Cupón VIP15 (15%)', description: '15% cliente frecuente.', percent: 15 },
];

const DEFAULT_PROMOTIONS: DemoPromotion[] = [
  { id: 'promo-hora-feliz', label: 'Hora Feliz (-15%)', description: '15% vespertino.', percent: 15 },
  { id: 'promo-cumpleanero', label: 'Cortesía Cumpleañero (-$100)', description: '$100.00 de cortesía.', fixedCents: 10000, requiresManager: true },
];

const SEED_TS = '2026-12-16T23:30:00.000Z';

export function createSeedDatabase(): PersistedTenantDatabase {
  const orgBrisa: OrganizationSummary = {
    id: 'org-brisa',
    externalOrgId: 'clerk_org_brisa_del_puerto',
    name: 'Brisa del Puerto',
    slug: 'brisa-del-puerto',
    timezone: 'America/Mazatlan',
  };

  const orgFaro: OrganizationSummary = {
    id: 'org-faro',
    externalOrgId: 'clerk_org_mariscos_el_faro',
    name: 'Mariscos El Faro',
    slug: 'mariscos-el-faro',
    timezone: 'America/Mazatlan',
  };

  const branchBrisaCentro: BranchSummary = {
    id: 'branch-brisa-centro',
    organizationId: orgBrisa.id,
    name: 'Sucursal Centro',
    city: 'Mazatlán, Sinaloa',
    timezone: 'America/Mazatlan',
    scheduleSummary: 'Lun–Dom 12:00–23:00',
  };

  const branchBrisaDorada: BranchSummary = {
    id: 'branch-brisa-dorada',
    organizationId: orgBrisa.id,
    name: 'Sucursal Zona Dorada',
    city: 'Mazatlán, Sinaloa',
    timezone: 'America/Mazatlan',
    scheduleSummary: 'Lun–Dom 13:00–23:30',
  };

  const branchFaroMalecon: BranchSummary = {
    id: 'branch-faro-malecon',
    organizationId: orgFaro.id,
    name: 'Sucursal Malecón',
    city: 'Mazatlán, Sinaloa',
    timezone: 'America/Mazatlan',
    scheduleSummary: 'Mar–Dom 11:00–21:00',
  };

  const users: AuthUserProfile[] = [
    { id: 'user-ana', email: 'ana@brisadelpuerto.mx', fullName: 'Ana Beltrán' },
    { id: 'user-roberto', email: 'roberto@brisadelpuerto.mx', fullName: 'Roberto Tirado' },
    { id: 'user-carlos', email: 'carlos@brisadelpuerto.mx', fullName: 'Carlos Vega' },
    { id: 'user-luis', email: 'luis@elfaro.mx', fullName: 'Luis Osuna' },
    { id: 'user-elena', email: 'elena@elfaro.mx', fullName: 'Elena Quintero' },
  ];

  const memberships: Array<MemberRecord & { organizationId: string }> = [
    {
      membershipId: 'mem-ana',
      organizationId: orgBrisa.id,
      userId: 'user-ana',
      email: 'ana@brisadelpuerto.mx',
      fullName: 'Ana Beltrán',
      role: 'owner',
      status: 'active',
      branchIds: [branchBrisaCentro.id, branchBrisaDorada.id],
      revokedAt: null,
    },
    {
      membershipId: 'mem-roberto',
      organizationId: orgBrisa.id,
      userId: 'user-roberto',
      email: 'roberto@brisadelpuerto.mx',
      fullName: 'Roberto Tirado',
      role: 'manager',
      status: 'active',
      branchIds: [branchBrisaCentro.id, branchBrisaDorada.id],
      revokedAt: null,
    },
    {
      membershipId: 'mem-carlos',
      organizationId: orgBrisa.id,
      userId: 'user-carlos',
      email: 'carlos@brisadelpuerto.mx',
      fullName: 'Carlos Vega',
      role: 'waiter',
      status: 'active',
      branchIds: [branchBrisaCentro.id, branchBrisaDorada.id],
      revokedAt: null,
    },
    {
      membershipId: 'mem-luis',
      organizationId: orgFaro.id,
      userId: 'user-luis',
      email: 'luis@elfaro.mx',
      fullName: 'Luis Osuna',
      role: 'owner',
      status: 'active',
      branchIds: [branchFaroMalecon.id],
      revokedAt: null,
    },
    {
      membershipId: 'mem-elena',
      organizationId: orgFaro.id,
      userId: 'user-elena',
      email: 'elena@elfaro.mx',
      fullName: 'Elena Quintero',
      role: 'waiter',
      status: 'active',
      branchIds: [branchFaroMalecon.id],
      revokedAt: null,
    },
  ];

  const floorsByBranch: Record<string, FloorState> = {
    [branchBrisaCentro.id]: {
      version: 1,
      branch: {
        id: branchBrisaCentro.id,
        organizationName: orgBrisa.name,
        branchName: branchBrisaCentro.name,
        city: branchBrisaCentro.city,
        timezone: branchBrisaCentro.timezone,
        shiftLabel: 'Turno vespertino',
        cashRegisterOpen: false,
        isDemo: false,
      },
      areas: [
        { id: 'salon', name: 'Salón', sortOrder: 1 },
        { id: 'terraza', name: 'Terraza', sortOrder: 2 },
      ],
      catalog: CATALOG_BRISA,
      waiters: ['Carlos Vega', 'Roberto Tirado', 'Ana Beltrán'],
      coupons: DEFAULT_COUPONS,
      promotions: DEFAULT_PROMOTIONS,
      tables: [
        {
          id: 'brisa-centro-mesa-1',
          number: 1,
          areaId: 'salon',
          capacity: 4,
          shape: 'square',
          size: 'mediana',
          gridCol: 1,
          gridRow: 1,
          status: 'libre',
          guests: 0,
          waiterName: null,
          elapsedMinutes: null,
          orderItems: [],
          discountCents: 0,
          tipCents: 0,
          reservation: null,
          updatedAt: SEED_TS,
        },
        {
          id: 'brisa-centro-mesa-2',
          number: 2,
          areaId: 'salon',
          capacity: 4,
          shape: 'square',
          size: 'mediana',
          gridCol: 2,
          gridRow: 1,
          status: 'libre',
          guests: 0,
          waiterName: null,
          elapsedMinutes: null,
          orderItems: [],
          discountCents: 0,
          tipCents: 0,
          reservation: null,
          updatedAt: SEED_TS,
        },
        {
          id: 'brisa-centro-mesa-3',
          number: 3,
          areaId: 'salon',
          capacity: 4,
          shape: 'square',
          size: 'mediana',
          gridCol: 1,
          gridRow: 2,
          status: 'ocupada',
          guests: 2,
          waiterName: 'Carlos Vega',
          elapsedMinutes: 28,
          orderItems: [
            { id: 'bc-m3-1', productId: 'prod-california', name: 'California', unitPriceCents: 15000, quantity: 1, note: '', isDraft: true },
            { id: 'bc-m3-2', productId: 'prod-california', name: 'California', unitPriceCents: 15000, quantity: 1, note: 'Sin aguacate', isDraft: true },
            { id: 'bc-m3-3', productId: 'prod-refresco', name: 'Refresco', unitPriceCents: 3500, quantity: 1, note: 'Con hielo', isDraft: true },
          ],
          discountCents: 0,
          tipCents: 0,
          reservation: null,
          updatedAt: SEED_TS,
        },
        {
          id: 'brisa-centro-mesa-4',
          number: 4,
          areaId: 'salon',
          capacity: 6,
          shape: 'round',
          size: 'grande',
          gridCol: 4,
          gridRow: 1,
          status: 'reservada',
          guests: 0,
          waiterName: null,
          elapsedMinutes: null,
          orderItems: [],
          discountCents: 0,
          tipCents: 0,
          reservation: { guestName: 'Familia Lizárraga', timeLabel: '19:30', partySize: 5 },
          updatedAt: SEED_TS,
        },
        {
          id: 'brisa-centro-mesa-5',
          number: 5,
          areaId: 'terraza',
          capacity: 4,
          shape: 'round',
          size: 'mediana',
          gridCol: 1,
          gridRow: 1,
          status: 'libre',
          guests: 0,
          waiterName: null,
          elapsedMinutes: null,
          orderItems: [],
          discountCents: 0,
          tipCents: 0,
          reservation: null,
          updatedAt: SEED_TS,
        },
      ],
    },

    [branchBrisaDorada.id]: {
      version: 1,
      branch: {
        id: branchBrisaDorada.id,
        organizationName: orgBrisa.name,
        branchName: branchBrisaDorada.name,
        city: branchBrisaDorada.city,
        timezone: branchBrisaDorada.timezone,
        shiftLabel: 'Turno vespertino',
        cashRegisterOpen: false,
        isDemo: false,
      },
      areas: [
        { id: 'salon-dorada', name: 'Salón Zona Dorada', sortOrder: 1 },
        { id: 'palapa', name: 'Palapa', sortOrder: 2 },
      ],
      catalog: CATALOG_BRISA,
      waiters: ['Carlos Vega', 'Roberto Tirado'],
      coupons: DEFAULT_COUPONS,
      promotions: DEFAULT_PROMOTIONS,
      tables: [
        {
          id: 'brisa-dorada-mesa-1',
          number: 1,
          areaId: 'salon-dorada',
          capacity: 4,
          shape: 'round',
          size: 'mediana',
          gridCol: 1,
          gridRow: 1,
          status: 'ocupada',
          guests: 4,
          waiterName: 'Carlos Vega',
          elapsedMinutes: 15,
          orderItems: [
            { id: 'bd-m1-1', productId: 'prod-camarones-zarandeados', name: 'Camarones Zarandeados', unitPriceCents: 26000, quantity: 1, note: '', isDraft: true },
            { id: 'bd-m1-2', productId: 'prod-agua-horchata', name: 'Agua de Horchata', unitPriceCents: 4000, quantity: 4, note: '', isDraft: true },
          ],
          discountCents: 0,
          tipCents: 0,
          reservation: null,
          updatedAt: SEED_TS,
        },
        {
          id: 'brisa-dorada-mesa-2',
          number: 2,
          areaId: 'salon-dorada',
          capacity: 4,
          shape: 'square',
          size: 'mediana',
          gridCol: 2,
          gridRow: 1,
          status: 'libre',
          guests: 0,
          waiterName: null,
          elapsedMinutes: null,
          orderItems: [],
          discountCents: 0,
          tipCents: 0,
          reservation: null,
          updatedAt: SEED_TS,
        },
        {
          id: 'brisa-dorada-mesa-3',
          number: 3,
          areaId: 'palapa',
          capacity: 6,
          shape: 'round',
          size: 'grande',
          gridCol: 1,
          gridRow: 1,
          status: 'libre',
          guests: 0,
          waiterName: null,
          elapsedMinutes: null,
          orderItems: [],
          discountCents: 0,
          tipCents: 0,
          reservation: null,
          updatedAt: SEED_TS,
        },
      ],
    },

    // EMPRESA B: Mariscos El Faro (mismos números de mesa 1, 2, 3 para probar aislamiento total)
    [branchFaroMalecon.id]: {
      version: 1,
      branch: {
        id: branchFaroMalecon.id,
        organizationName: orgFaro.name,
        branchName: branchFaroMalecon.name,
        city: branchFaroMalecon.city,
        timezone: branchFaroMalecon.timezone,
        shiftLabel: 'Turno único',
        cashRegisterOpen: false,
        isDemo: false,
      },
      areas: [
        { id: 'salon-faro', name: 'Salón Malecón', sortOrder: 1 },
      ],
      catalog: CATALOG_FARO,
      waiters: ['Elena Quintero', 'Luis Osuna'],
      coupons: [],
      promotions: [],
      tables: [
        {
          id: 'faro-mesa-1',
          number: 1,
          areaId: 'salon-faro',
          capacity: 4,
          shape: 'square',
          size: 'mediana',
          gridCol: 1,
          gridRow: 1,
          status: 'libre',
          guests: 0,
          waiterName: null,
          elapsedMinutes: null,
          orderItems: [],
          discountCents: 0,
          tipCents: 0,
          reservation: null,
          updatedAt: SEED_TS,
        },
        {
          id: 'faro-mesa-2',
          number: 2,
          areaId: 'salon-faro',
          capacity: 4,
          shape: 'square',
          size: 'mediana',
          gridCol: 2,
          gridRow: 1,
          status: 'libre',
          guests: 0,
          waiterName: null,
          elapsedMinutes: null,
          orderItems: [],
          discountCents: 0,
          tipCents: 0,
          reservation: null,
          updatedAt: SEED_TS,
        },
        {
          id: 'faro-mesa-3',
          number: 3,
          areaId: 'salon-faro',
          capacity: 4,
          shape: 'round',
          size: 'mediana',
          gridCol: 4,
          gridRow: 1,
          status: 'ocupada',
          guests: 2,
          waiterName: 'Elena Quintero',
          elapsedMinutes: 12,
          orderItems: [
            { id: 'faro-m3-1', productId: 'faro-aguachile-negro', name: 'Aguachile Negro del Faro', unitPriceCents: 24000, quantity: 1, note: 'Extra limón', isDraft: true },
          ],
          discountCents: 0,
          tipCents: 0,
          reservation: null,
          updatedAt: SEED_TS,
        },
      ],
    },
  };

  const onboardingByOrg: Record<string, OnboardingState> = {
    [orgBrisa.id]: {
      organizationId: orgBrisa.id,
      currentStep: 2,
      completedSteps: [1],
      businessName: orgBrisa.name,
      city: 'Mazatlán, Sinaloa',
      timezone: 'America/Mazatlan',
      openTime: '12:00',
      closeTime: '23:00',
      workDays: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'],
      completedAt: null,
      updatedAt: SEED_TS,
    },
    [orgFaro.id]: {
      organizationId: orgFaro.id,
      currentStep: 4,
      completedSteps: [1, 2, 3, 4],
      businessName: orgFaro.name,
      city: 'Mazatlán, Sinaloa',
      timezone: 'America/Mazatlan',
      openTime: '11:00',
      closeTime: '21:00',
      workDays: ['Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'],
      completedAt: SEED_TS,
      updatedAt: SEED_TS,
    },
  };

  const auditLogs: AuditLogEntry[] = [
    {
      id: 'audit-seed-1',
      organizationId: orgBrisa.id,
      branchId: branchBrisaCentro.id,
      actorUserId: 'user-ana',
      actorName: 'Ana Beltrán',
      action: 'organization.initialized',
      targetType: 'organization',
      targetId: orgBrisa.id,
      reason: 'Alta inicial de empresa de prueba Brisa del Puerto',
      createdAt: SEED_TS,
    },
    {
      id: 'audit-seed-2',
      organizationId: orgFaro.id,
      branchId: branchFaroMalecon.id,
      actorUserId: 'user-luis',
      actorName: 'Luis Osuna',
      action: 'organization.initialized',
      targetType: 'organization',
      targetId: orgFaro.id,
      reason: 'Alta inicial de empresa de prueba Mariscos El Faro',
      createdAt: SEED_TS,
    },
  ];

  return {
    organizations: [orgBrisa, orgFaro],
    users,
    branches: [branchBrisaCentro, branchBrisaDorada, branchFaroMalecon],
    memberships,
    invitations: [],
    floorsByBranch,
    onboardingByOrg,
    categoriesByOrg: createInitialCategoriesByOrg(),
    productsByOrg: createInitialProductsByOrg(),
    modifierTemplatesByOrg: createInitialModifierTemplatesByOrg(),
    configByBranch: createInitialConfigByBranch(),
    ordersByBranch: {
      [branchBrisaCentro.id]: [
        {
          id: 'ord-brisa-m3',
          folio: 'BP-0001',
          organizationId: orgBrisa.id,
          branchId: branchBrisaCentro.id,
          channel: 'mesa',
          tableId: 'brisa-centro-mesa-3',
          tableNumber: 3,
          guests: 2,
          waiterName: 'Carlos Vega',
          customer: null,
          version: 1,
          elaborationStatus: 'borrador',
          paymentStatus: 'pendiente',
          roundsSent: 0,
          items: [
            {
              id: 'ord-bc-m3-1',
              productId: 'prod-california',
              name: 'California',
              unitPriceCents: 15000,
              quantity: 1,
              note: '',
              prepAreaName: 'Barra Fría / Sushi',
              isDraft: true,
              roundNumber: null,
              elaborationStatus: 'borrador',
              sentAt: null,
              canceledAt: null,
              cancelReason: null,
              canceledBy: null,
            },
            {
              id: 'ord-bc-m3-2',
              productId: 'prod-california',
              name: 'California',
              unitPriceCents: 15000,
              quantity: 1,
              note: 'Sin aguacate',
              prepAreaName: 'Barra Fría / Sushi',
              isDraft: true,
              roundNumber: null,
              elaborationStatus: 'borrador',
              sentAt: null,
              canceledAt: null,
              cancelReason: null,
              canceledBy: null,
            },
            {
              id: 'ord-bc-m3-3',
              productId: 'prod-refresco',
              name: 'Refresco',
              unitPriceCents: 3500,
              quantity: 1,
              note: 'Con hielo',
              prepAreaName: 'Barra de Bebidas',
              isDraft: true,
              roundNumber: null,
              elaborationStatus: 'borrador',
              sentAt: null,
              canceledAt: null,
              cancelReason: null,
              canceledBy: null,
            },
          ],
          kitchenTickets: [],
          corrections: [],
          discountCents: 0,
          createdAt: SEED_TS,
          updatedAt: SEED_TS,
        },
      ],
    },
    idempotencyStore: {},
    kdsTicketsByBranch: {},
    notificationsByBranch: {},
    cashSessionsByBranch: {},
    paymentsByBranch: {},
    refundsByBranch: {},
    printPairingsByBranch: {},
    printersByBranch: {
      [branchBrisaCentro.id]: [
        {
          id: 'prn-brisa-caja-80',
          organizationId: orgBrisa.id,
          branchId: branchBrisaCentro.id,
          name: 'Caja Principal 80mm',
          destination: 'caja',
          paperWidthMm: 80,
          copies: 1,
          physicalModel: 'Epson TM-T20III (pendiente verificación física)',
          connectionMode: 'windows_spooler',
          portOrQueue: 'USB001',
          allowed: true,
          connected: true,
          hardwareVerified: false,
          verifiedNotes: 'Modelo objetivo para pruebas con impresora física en sucursal.',
          updatedAt: SEED_TS,
        },
        {
          id: 'prn-brisa-cocina-80',
          organizationId: orgBrisa.id,
          branchId: branchBrisaCentro.id,
          name: 'Cocina Caliente / Sushi 80mm',
          destination: 'cocina',
          paperWidthMm: 80,
          copies: 2,
          physicalModel: 'Star TSP143III (pendiente verificación física)',
          connectionMode: 'tcp_raw',
          portOrQueue: '192.168.1.51:9100',
          allowed: true,
          connected: true,
          hardwareVerified: false,
          verifiedNotes: 'Configurada con 2 copias (estación + pase).',
          updatedAt: SEED_TS,
        },
        {
          id: 'prn-brisa-barra-58',
          organizationId: orgBrisa.id,
          branchId: branchBrisaCentro.id,
          name: 'Barra Bebidas 58mm',
          destination: 'barra',
          paperWidthMm: 58,
          copies: 1,
          physicalModel: 'Xprinter XP-58IIH (pendiente verificación física)',
          connectionMode: 'windows_spooler',
          portOrQueue: 'USB002',
          allowed: true,
          connected: true,
          hardwareVerified: false,
          verifiedNotes: 'Plantilla compacta de 32 columnas (58 mm).',
          updatedAt: SEED_TS,
        },
      ],
    },
    printJobsByBranch: {},
    contingencyPolicyByBranch: {
      [branchBrisaCentro.id]: {
        organizationId: orgBrisa.id,
        branchId: branchBrisaCentro.id,
        authorizedCashDeviceId: 'CAJA-WIN-PRINCIPAL',
        authorizedCashDeviceLabel: 'PC Caja Principal (Windows)',
        allowOnlyCashWhenOffline: true,
        blockCardSimulationWhenOffline: true,
        updatedAt: SEED_TS,
      },
    },
    ingredientsByBranch: {
      [branchBrisaCentro.id]: [
        {
          id: 'ing-arroz-sushi',
          organizationId: orgBrisa.id,
          branchId: branchBrisaCentro.id,
          sku: 'ING-ARR-01',
          name: 'Arroz para sushi',
          baseUnit: 'g',
          onHandBaseQty: 1000, // 1 kg exacto para prueba del maestro
          reservedBaseQty: 0,
          minStockBaseQty: 300,
          avgCostPerMajorUnitCents: 4500, // $45.00 / kg
          updatedAt: SEED_TS,
        },
        {
          id: 'ing-camaron-fresco',
          organizationId: orgBrisa.id,
          branchId: branchBrisaCentro.id,
          sku: 'ING-CAM-01',
          name: 'Camarón fresco de Mazatlán',
          baseUnit: 'g',
          onHandBaseQty: 2000, // 2 kg
          reservedBaseQty: 0,
          minStockBaseQty: 500,
          avgCostPerMajorUnitCents: 26000, // $260.00 / kg
          updatedAt: SEED_TS,
        },
        {
          id: 'ing-alga-nori',
          organizationId: orgBrisa.id,
          branchId: branchBrisaCentro.id,
          sku: 'ING-NOR-01',
          name: 'Alga Nori',
          baseUnit: 'pza',
          onHandBaseQty: 25,
          reservedBaseQty: 0,
          minStockBaseQty: 8,
          avgCostPerMajorUnitCents: 400, // $4.00 / pza
          updatedAt: SEED_TS,
        },
        {
          id: 'ing-refresco-lata',
          organizationId: orgBrisa.id,
          branchId: branchBrisaCentro.id,
          sku: 'ING-REF-01',
          name: 'Refresco embotellado 355 ml',
          baseUnit: 'pza',
          onHandBaseQty: 24,
          reservedBaseQty: 0,
          minStockBaseQty: 6,
          avgCostPerMajorUnitCents: 1400, // $14.00 / pza
          updatedAt: SEED_TS,
        },
      ],
      [branchBrisaDorada.id]: [
        {
          id: 'ing-arroz-sushi-dorada',
          organizationId: orgBrisa.id,
          branchId: branchBrisaDorada.id,
          sku: 'ING-ARR-01',
          name: 'Arroz para sushi',
          baseUnit: 'g',
          onHandBaseQty: 500,
          reservedBaseQty: 0,
          minStockBaseQty: 300,
          avgCostPerMajorUnitCents: 4500,
          updatedAt: SEED_TS,
        },
      ],
    },
    subRecipesByOrg: {
      [orgBrisa.id]: [
        {
          id: 'sub-arroz-sazonado',
          organizationId: orgBrisa.id,
          name: 'Arroz sazonado para rollos',
          yieldBaseQty: 1000,
          yieldUnit: 'g',
          yieldPercent: 100,
          lines: [{ kind: 'ingredient', refId: 'ing-arroz-sushi', quantityBase: 1000 }],
          updatedAt: SEED_TS,
        },
      ],
    },
    productRecipesByOrg: {
      [orgBrisa.id]: [
        {
          productId: 'prod-california',
          organizationId: orgBrisa.id,
          requiresPreparation: true,
          yieldPercent: 100,
          lines: [{ kind: 'ingredient', refId: 'ing-arroz-sushi', quantityBase: 150 }],
          computedCostCents: 675,
          updatedAt: SEED_TS,
        },
        {
          productId: 'prod-refresco',
          organizationId: orgBrisa.id,
          requiresPreparation: false,
          yieldPercent: 100,
          lines: [{ kind: 'ingredient', refId: 'ing-refresco-lata', quantityBase: 1 }],
          computedCostCents: 1400,
          updatedAt: SEED_TS,
        },
      ],
    },
    suppliersByOrg: {
      [orgBrisa.id]: [
        {
          id: 'sup-mar-tierra',
          organizationId: orgBrisa.id,
          name: 'Distribuidora Mar y Tierra Mazatlán',
          rfc: 'DMT190412AB3',
          phone: '669-912-3456',
          email: 'ventas@marytierramazatlan.mx',
          balanceCents: 0,
          active: true,
          updatedAt: SEED_TS,
        },
      ],
    },
    purchasesByBranch: {},
    transfersByOrg: {},
    inventoryMovementsByBranch: {},
    processedInventoryEventKeys: {},
    bankAccountsByOrg: {
      [orgBrisa.id]: [
        {
          id: 'bank-brisa-bbva',
          organizationId: orgBrisa.id,
          name: 'BBVA Cuenta Operativa',
          bankName: 'BBVA México',
          last4: '4821',
          balanceCents: 5000000, // $50,000.00
          updatedAt: SEED_TS,
        },
        {
          id: 'bank-brisa-boveda',
          organizationId: orgBrisa.id,
          name: 'Bóveda Efectivo Sucursal',
          bankName: 'Efectivo Interno',
          last4: '0001',
          balanceCents: 1500000, // $15,000.00
          updatedAt: SEED_TS,
        },
      ],
    },
    expensesByBranch: {},
    arApByBranch: {},
    bankMovementsByOrg: {},
    customersByOrg: {
      [orgBrisa.id]: [
        {
          id: 'cust-valeria',
          organizationId: orgBrisa.id,
          name: 'Valeria Lizárraga',
          phone: '669-145-8821',
          email: 'valeria@mazatlan.mx',
          group: 'vip',
          visitsCount: 12,
          lastPurchaseAt: SEED_TS,
          preferences: 'Prefiere terraza, sin aguacate en California.',
          creditLimitCents: 200000,
          creditBalanceCents: 0,
          pointsBalance: 150,
          assignedCoupons: ['VIP15'],
          consentEmail: true,
          consentWhatsapp: true,
          consentSms: false,
          unsubscribed: false,
          unsubscribedAt: null,
          createdAt: SEED_TS,
          updatedAt: SEED_TS,
        },
        {
          id: 'cust-diego',
          organizationId: orgBrisa.id,
          name: 'Diego Osuna',
          phone: '669-221-0098',
          email: 'diego@ejemplo.mx',
          group: 'frecuente',
          visitsCount: 5,
          lastPurchaseAt: SEED_TS,
          preferences: 'Aguachile muy picoso.',
          creditLimitCents: 0,
          creditBalanceCents: 0,
          pointsBalance: 60,
          assignedCoupons: ['BRISA10'],
          consentEmail: true,
          consentWhatsapp: true,
          consentSms: true,
          unsubscribed: false,
          unsubscribedAt: null,
          createdAt: SEED_TS,
          updatedAt: SEED_TS,
        },
      ],
    },
    loyaltyConfigByOrg: {
      [orgBrisa.id]: {
        organizationId: orgBrisa.id,
        enabled: true,
        pesosPerPoint: 10, // Cada $10 MXN = 1 punto
        rewards: [
          {
            id: 'rew-california-100',
            name: '1 Sushi California gratis',
            pointsCost: 100,
            rewardType: 'producto_gratis',
            productId: 'prod-california',
            discountCents: 0,
            active: true,
          },
          {
            id: 'rew-refresco-30',
            name: '1 Refresco gratis',
            pointsCost: 30,
            rewardType: 'producto_gratis',
            productId: 'prod-refresco',
            discountCents: 0,
            active: true,
          },
          {
            id: 'rew-desc-50',
            name: '$50.00 MXN de descuento en tu cuenta',
            pointsCost: 50,
            rewardType: 'descuento_fijo',
            productId: null,
            discountCents: 5000,
            active: true,
          },
        ],
        updatedAt: SEED_TS,
      },
    },
    loyaltyLedgerByOrg: {},
    reservationsByBranch: {},
    storefrontByBranch: {
      [branchBrisaCentro.id]: {
        organizationId: orgBrisa.id,
        branchId: branchBrisaCentro.id,
        slug: 'brisa-del-puerto',
        subdomain: 'brisa-del-puerto.restia.mx',
        customDomain: null,
        customDomainVerified: false,
        brandTitle: 'Brisa del Puerto · Mazatlán',
        scheduleLabel: 'Lun–Dom 12:00 a 23:00 (Hora Pacífico)',
        allowScheduledOrders: true,
        pickupEnabled: true,
        deliveryZones: [
          {
            id: 'zone-centro',
            name: 'Centro Histórico y Olas Altas',
            zipCodes: ['82000', '82010', '82020'],
            minOrderCents: 15000,
            deliveryFeeCents: 3500,
            etaMinutes: 30,
          },
          {
            id: 'zone-dorada',
            name: 'Zona Dorada y Malecón',
            zipCodes: ['82110', '82112', '82113'],
            minOrderCents: 20000,
            deliveryFeeCents: 4500,
            etaMinutes: 40,
          },
        ],
        connectors: [
          {
            provider: 'uber_direct',
            enabled: false,
            accessVerified: false,
            coverageVerified: false,
            authorizedTestsPassed: false,
            statusLabel: 'Pendiente verificación de acceso, cobertura y pruebas autorizadas',
          },
          {
            provider: 'uber_eats',
            enabled: false,
            accessVerified: false,
            coverageVerified: false,
            authorizedTestsPassed: false,
            statusLabel: 'Pendiente verificación de acceso, cobertura y pruebas autorizadas',
          },
          {
            provider: 'didi_food',
            enabled: false,
            accessVerified: false,
            coverageVerified: false,
            authorizedTestsPassed: false,
            statusLabel: 'Pendiente verificación de acceso, cobertura y pruebas autorizadas',
          },
          {
            provider: 'rappi',
            enabled: false,
            accessVerified: false,
            coverageVerified: false,
            authorizedTestsPassed: false,
            statusLabel: 'Pendiente verificación de acceso, cobertura y pruebas autorizadas',
          },
        ],
        updatedAt: SEED_TS,
      },
    },
    qrSessionsByBranch: {},
    driversByBranch: {
      [branchBrisaCentro.id]: [
        {
          id: 'drv-marco',
          organizationId: orgBrisa.id,
          branchId: branchBrisaCentro.id,
          name: 'Marco Antonio Ríos',
          phone: '669-998-4411',
          vehicle: 'Motocicleta Honda 150 (Caja térmica)',
          active: true,
        },
      ],
    },
    deliveryAssignmentsByBranch: {},
    orderTrackingByToken: {},
    whatsappConfigByBranch: {
      [branchBrisaCentro.id]: {
        organizationId: orgBrisa.id,
        branchId: branchBrisaCentro.id,
        whatsappProvider: 'whatsapp_cloud_api',
        llmProvider: 'gemini',
        phoneNumber: '+52 669 912 0000',
        secretFingerprint: 'enc:sha256:brisa-demo01',
        scheduleLabel: 'Lun–Dom 12:00–23:00 (America/Mazatlan)',
        personality: 'Amable, claro y directo al estilo hospitalario de Mazatlán.',
        monthlyBudgetCents: 50000, // $500.00 MXN/mes
        spentMonthCents: 0,
        dailyMessageLimit: 500,
        providerComplianceNotice:
          'Integración preparada para WhatsApp Cloud API oficial y Evolution API. Verificar licencia Apache-2.0/condiciones y políticas vigentes de Meta antes de distribuir.',
        updatedAt: SEED_TS,
      },
    },
    whatsappConversationsByBranch: {},
    aiUsageMetricsByBranch: {},
    processedWhatsappEventIds: {},
    merchantPaymentConfigByBranch: {
      [branchBrisaCentro.id]: {
        organizationId: orgBrisa.id,
        branchId: branchBrisaCentro.id,
        provider: 'mercadopago',
        mode: 'sandbox',
        merchantAccountId: 'mp_acct_brisa_centro_sandbox',
        hasAccessToken: true,
        accessTokenMasked: 'TEST-****-BRISA01',
        hasWebhookSecret: true,
        webhookSecretMasked: 'whsec_****_BRISA',
        enabledChannels: ['payment_link', 'storefront', 'qr_table'],
        physicalTerminalEnabled: false,
        terminalModel: '',
        terminalContractRef: '',
        terminalApiCompatible: false,
        updatedAt: SEED_TS,
      },
      [branchFaroMalecon.id]: {
        organizationId: orgFaro.id,
        branchId: branchFaroMalecon.id,
        provider: 'mercadopago',
        mode: 'sandbox',
        merchantAccountId: 'mp_acct_faro_malecon_sandbox',
        hasAccessToken: true,
        accessTokenMasked: 'TEST-****-FARO01',
        hasWebhookSecret: true,
        webhookSecretMasked: 'whsec_****_FARO',
        enabledChannels: ['payment_link', 'storefront', 'qr_table'],
        physicalTerminalEnabled: false,
        terminalModel: '',
        terminalContractRef: '',
        terminalApiCompatible: false,
        updatedAt: SEED_TS,
      },
    },
    mpIntentsByBranch: {},
    mpWebhookLogsByBranch: {},
    processedMpEventIds: {},
    cfdiTaxpayerConfigByBranch: {
      [branchBrisaCentro.id]: {
        organizationId: orgBrisa.id,
        branchId: branchBrisaCentro.id,
        pacProvider: 'sw_sapien_sandbox',
        environment: 'sandbox',
        fiscalValidationApproved: false,
        issuerRfc: 'BDP220115MZ1',
        issuerLegalName: 'BRISA DEL PUERTO MAZATLAN SA DE CV',
        issuerRegimenFiscal: '601',
        issuerPostalCode: '82000',
        csdCertificateSerial: '00001000000512345678',
        csdValidFrom: '2025-01-15T00:00:00.000Z',
        csdValidUntil: '2029-01-15T00:00:00.000Z',
        csdRotationDueAt: '2028-11-15T00:00:00.000Z',
        hasCsdEncrypted: true,
        hasPacCredentials: true,
        pacCredentialsMasked: 'pac_sandbox_****_brisa',
        selfInvoiceWindowHours: 72,
        updatedAt: SEED_TS,
      },
      [branchFaroMalecon.id]: {
        organizationId: orgFaro.id,
        branchId: branchFaroMalecon.id,
        pacProvider: 'sw_sapien_sandbox',
        environment: 'sandbox',
        fiscalValidationApproved: false,
        issuerRfc: 'MEF210810MZ9',
        issuerLegalName: 'MARISCOS EL FARO SA DE CV',
        issuerRegimenFiscal: '601',
        issuerPostalCode: '82110',
        csdCertificateSerial: '00001000000599887766',
        csdValidFrom: '2025-03-01T00:00:00.000Z',
        csdValidUntil: '2029-03-01T00:00:00.000Z',
        csdRotationDueAt: '2029-01-01T00:00:00.000Z',
        hasCsdEncrypted: true,
        hasPacCredentials: true,
        pacCredentialsMasked: 'pac_sandbox_****_faro',
        selfInvoiceWindowHours: 72,
        updatedAt: SEED_TS,
      },
    },
    cfdiInvoicesByOrg: {
      [orgBrisa.id]: [
        {
          id: 'cfdi-saas-brisa-001',
          organizationId: orgBrisa.id,
          branchId: branchBrisaCentro.id,
          scope: 'saas_to_restaurant',
          invoiceKind: 'individual',
          status: 'timbrado',
          uuid: '8F12A4C0-9D3E-4B11-9A22-0000SAAS0001',
          pacRequestId: 'pac-req-saas-brisa-001',
          pacProvider: 'sw_sapien_sandbox',
          series: 'SAAS',
          folio: '0001',
          orderIds: [],
          ticketTokens: [],
          issuerRfc: 'MNO260101SA0',
          issuerName: 'MESA NORTE TECNOLOGIA SA DE CV',
          recipientRfc: 'BDP220115MZ1',
          recipientName: 'BRISA DEL PUERTO MAZATLAN SA DE CV',
          recipientPostalCode: '82000',
          recipientRegimenFiscal: '601',
          usoCfdi: 'G03',
          currency: 'MXN',
          paymentForm: '04',
          subtotalCents: 79900,
          ivaCents: 12784,
          totalCents: 92684,
          xmlContent:
            '<cfdi:Comprobante Version="4.0" Serie="SAAS" Folio="0001" Moneda="MXN" SubTotal="799.00" Total="926.84"><cfdi:Emisor Rfc="MNO260101SA0" Nombre="MESA NORTE TECNOLOGIA SA DE CV" RegimenFiscal="601"/><cfdi:Receptor Rfc="BDP220115MZ1" Nombre="BRISA DEL PUERTO MAZATLAN SA DE CV" DomicilioFiscalReceptor="82000" RegimenFiscalReceptor="601" UsoCFDI="G03"/><cfdi:Complemento><tfd:TimbreFiscalDigital Version="1.1" UUID="8F12A4C0-9D3E-4B11-9A22-0000SAAS0001"/></cfdi:Complemento></cfdi:Comprobante>',
          pdfSummaryText:
            'CFDI 4.0 PRUEBAS (SaaS → Restaurante) | UUID: 8F12A4C0-9D3E-4B11-9A22-0000SAAS0001 | Emisor: MESA NORTE TECNOLOGIA SA DE CV | Receptor: BRISA DEL PUERTO MAZATLAN SA DE CV | Total: $926.84 MXN',
          substitutesUuid: null,
          substitutedByInvoiceId: null,
          cancellationReason: null,
          cancelledAt: null,
          globalPeriodicity: null,
          pacAttempts: 1,
          lastPacMessage: 'Timbrado en entorno de pruebas PAC (Factura de suscripción SaaS).',
          issuedAt: SEED_TS,
          updatedAt: SEED_TS,
        },
      ],
    },
    pacSandboxIssuedByRequestId: {},
    saasPlans: [
      {
        id: 'plan-basico-v1',
        code: 'basico',
        version: 1,
        name: 'Básico',
        tagline: 'Operación esencial de salón, caja, QR e inventario simple.',
        monthlyPricePerBranchCents: 39900,
        published: false,
        autoOverageEnabled: false,
        trialDays: 14,
        modules: ['pos_mesas', 'caja', 'carta_qr', 'inventario_simple'],
        quotas: {
          aiRunsMonthly: 0,
          whatsappMessagesMonthly: 0,
          cfdiStampsMonthly: 50,
        },
        updatedAt: SEED_TS,
      },
      {
        id: 'plan-profesional-v1',
        code: 'profesional',
        version: 1,
        name: 'Profesional',
        tagline: 'Agrega KDS en vivo, recetas, finanzas, tienda, reservas y CRM.',
        monthlyPricePerBranchCents: 79900,
        published: false,
        autoOverageEnabled: false,
        trialDays: 14,
        modules: [
          'pos_mesas',
          'caja',
          'carta_qr',
          'inventario_simple',
          'kds',
          'recetas',
          'finanzas',
          'tienda',
          'reservas',
          'crm',
        ],
        quotas: {
          aiRunsMonthly: 0,
          whatsappMessagesMonthly: 200,
          cfdiStampsMonthly: 300,
        },
        updatedAt: SEED_TS,
      },
      {
        id: 'plan-premium-ia-v1',
        code: 'premium_ia',
        version: 1,
        name: 'Premium IA',
        tagline: 'Todo Profesional + WhatsApp y agentes de IA con cuotas configurables.',
        monthlyPricePerBranchCents: 149900,
        published: false,
        autoOverageEnabled: false,
        trialDays: 14,
        modules: [
          'pos_mesas',
          'caja',
          'carta_qr',
          'inventario_simple',
          'kds',
          'recetas',
          'finanzas',
          'tienda',
          'reservas',
          'crm',
          'whatsapp_ia',
        ],
        quotas: {
          aiRunsMonthly: 500,
          whatsappMessagesMonthly: 2000,
          cfdiStampsMonthly: 1000,
        },
        updatedAt: SEED_TS,
      },
    ],
    saasCoupons: [
      {
        code: 'LANZAMIENTO20',
        label: '20% de descuento de lanzamiento',
        percentOff: 20,
        active: true,
      },
      {
        code: 'MAZATLAN100',
        label: '$100.00 MXN de descuento mensual',
        fixedOffCents: 10000,
        active: true,
      },
    ],
    saasSubscriptionsByOrg: {
      [orgBrisa.id]: {
        id: 'sub-org-brisa',
        organizationId: orgBrisa.id,
        organizationName: orgBrisa.name,
        planCode: 'premium_ia',
        planVersionId: 'plan-premium-ia-v1',
        branchCount: 2,
        status: 'active',
        trialEndsAt: null,
        currentPeriodStart: '2026-12-01T00:00:00.000Z',
        currentPeriodEnd: '2027-01-01T00:00:00.000Z',
        gracePeriodEndsAt: null,
        couponCode: null,
        subtotalBeforeIvaCents: 299800,
        discountCents: 0,
        netBeforeIvaCents: 299800,
        ivaCents: 47968,
        totalWithIvaCents: 347768,
        prorationCreditCents: 0,
        prorationChargeCents: 0,
        lastProrationSummary: null,
        paymentRetryCount: 0,
        maxRetries: 3,
        stripeCustomerId: 'cus_test_brisa_01',
        stripeSubscriptionId: 'sub_test_brisa_01',
        stripePortalUrl: 'https://billing.stripe.com/p/session/test_brisa_portal',
        cancelAtPeriodEnd: false,
        canceledAt: null,
        dataRetentionUntil: null,
        branchModuleOverrides: {},
        updatedAt: SEED_TS,
      },
      [orgFaro.id]: {
        id: 'sub-org-faro',
        organizationId: orgFaro.id,
        organizationName: orgFaro.name,
        planCode: 'basico',
        planVersionId: 'plan-basico-v1',
        branchCount: 1,
        status: 'active',
        trialEndsAt: null,
        currentPeriodStart: '2026-12-01T00:00:00.000Z',
        currentPeriodEnd: '2027-01-01T00:00:00.000Z',
        gracePeriodEndsAt: null,
        couponCode: null,
        subtotalBeforeIvaCents: 39900,
        discountCents: 0,
        netBeforeIvaCents: 39900,
        ivaCents: 6384,
        totalWithIvaCents: 46284,
        prorationCreditCents: 0,
        prorationChargeCents: 0,
        lastProrationSummary: null,
        paymentRetryCount: 0,
        maxRetries: 3,
        stripeCustomerId: 'cus_test_faro_01',
        stripeSubscriptionId: 'sub_test_faro_01',
        stripePortalUrl: 'https://billing.stripe.com/p/session/test_faro_portal',
        cancelAtPeriodEnd: false,
        canceledAt: null,
        dataRetentionUntil: null,
        branchModuleOverrides: {},
        updatedAt: SEED_TS,
      },
    },
    saasBillingEvents: [
      {
        id: 'sbe-seed-1',
        eventId: 'evt_stripe_test_seed_brisa',
        organizationId: orgBrisa.id,
        type: 'invoice.paid',
        amountCents: 347768,
        detail: 'Renovación mensual Premium IA (2 sucursales) pagada en Stripe modo prueba.',
        createdAt: SEED_TS,
      },
      {
        id: 'sbe-seed-2',
        eventId: 'evt_stripe_test_seed_faro',
        organizationId: orgFaro.id,
        type: 'invoice.paid',
        amountCents: 46284,
        detail: 'Renovación mensual Básico (1 sucursal) pagada en Stripe modo prueba.',
        createdAt: SEED_TS,
      },
    ],
    processedStripeEventIds: {
      evt_stripe_test_seed_brisa: { type: 'invoice.paid', receivedAt: SEED_TS },
      evt_stripe_test_seed_faro: { type: 'invoice.paid', receivedAt: SEED_TS },
    },
    platformSupportGrants: [],
    outboxEvents: [],
    auditLogs,
  };
}
