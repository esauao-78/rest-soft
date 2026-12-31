import type {
  DeliveryTripRecord,
  DriverCashSummary,
  DriverRun,
  DriverSettlementRecord,
  GeoPoint,
  LiveDelivery,
  LogisticsBranchPolicy,
  OrderServiceReviewRecord,
  AiVoiceOption,
  CopilotState,
  CouponCheck,
  CouponInput,
  DemoCoupon,
  DemoPromotion,
  DeliveryDriverOption,
  OrderStage,
  PlannedPayment,
  AccountNature,
  AccountingExportTarget,
  AccountingSuiteOverviewResponse,
  BudgetLineRecord,
  ExternalFirmGrant,
  FixedAssetRecord,
  AccountType,
  AccountingAccount,
  AccountingBooksResponse,
  AccountingJournalsOverviewResponse,
  AccountingOverviewResponse,
  AccountingPeriod,
  AccountingRuleException,
  AiAgentRole,
  AiAccountState,
  AiModelId,
  AiPlatformState,
  AiProviderId,
  AiUsageMetric,
  ApiErrorBody,
  AppliedBenefit,
  AttendanceEventKind,
  AttendanceOverviewResponse,
  AuditLogEntry,
  BankAccountRecord,
  BankMovementRecord,
  BankCandidateMatchResult,
  BankImportBatchSummary,
  BankReconciliationOverviewResponse,
  BankStatementLine,
  TaxObligationsOverviewResponse,
  TaxRuleConfig,
  TaxWorkpaperRecord,
  BranchFloorResponse,
  BranchOperationalConfig,
  BranchSummary,
  CashFlowSummary,
  CashMovement,
  CashMovementType,
  CashPostCloseAdjustment,
  CashRegisterConfig,
  CashSessionView,
  CatalogCategory,
  CatalogProduct,
  CostingAllocationMethod,
  CostingChannel,
  CostingOverheadItem,
  CostingOverviewResponse,
  CostingRecipeInput,
  CsvImportCommitResponse,
  CsvImportPreviewResponse,
  CustomerGroup,
  CustomerRecord,
  DeliveryAssignmentRecord,
  DiningTable,
  EmployeeDailyAttendanceSummary,
  EquipmentAsset,
  EquipmentCategory,
  EquipmentCriticality,
  EquipmentOverviewResponse,
  EquipmentOwnership,
  ExpenseCategory,
  ExpenseRecord,
  ExternalDeliveryConnectorState,
  CfdiVaultOverviewResponse,
  CfdiVaultRecord,
  CreditNoteRecord,
  SatDownloadBatchRequest,
  SatDownloadConnectorConfig,
  FacturamaCsdUploadResponse,
  FinancePeriodFilter,
  FinancialStatementsResponse,
  FiscalCancellationWorkflow,
  FiscalCycleOverviewResponse,
  FiscalEntityCsdRecord,
  FiscalEntityOverviewResponse,
  GlobalPreviewV3Response,
  GlobalTicketCorrectionRequest,
  PaymentComplementRecord,
  PayrollStampRecord,
  PortfolioAccountDocument,
  PortfolioOverviewResponse,
  PortfolioUnappliedPayment,
  StampLedgerEntry,
  StampPoolAccount,
  TrialBalanceResponse,
  FloorState,
  GlobalPaymentGatewayConfig,
  HrAttendanceAdjustment,
  HrAttendanceEvent,
  HrContractType,
  HrDocumentKind,
  HrEmployeeCredential,
  HrEmployeeDocument,
  HrEmployer,
  HrEmployment,
  HrEmployeeView,
  HrIncidentKind,
  HrIncidentRecord,
  HrIncidentsOverviewResponse,
  HrKioskDevice,
  HrLeaveRequest,
  HrLoanAdvanceRecord,
  HrOverviewResponse,
  HrPayrollCfdiRecord,
  HrPayrollFrequency,
  HrPayrollOverviewResponse,
  HrPayrollPeriod,
  HrPayrollReceipt,
  HrPayrollType,
  HrPortalAnnouncement,
  HrPortalCorrectionRequest,
  HrPortalCourseAssignment,
  HrPortalObjective,
  HrQrChallenge,
  HrSalaryHistoryEntry,
  HrSchedulesOverviewResponse,
  HrShiftAssignment,
  HrShiftKind,
  HrShiftSwapRequest,
  HrTipPoolRecord,
  HrVacationBalance,
  HrWorkSchedule,
  MaintenanceOrder,
  MaintenanceOrderKind,
  MaintenanceOrderPriority,
  MaintenanceOrderStatus,
  MaintenancePlan,
  OpeningBalanceBatch,
  OpeningBalanceValidationResult,
  PortalAdminOverviewResponse,
  PortalDashboardResponse,
  PortalDeviceKind,
  PortalSensitiveProfile,
  IncomeStatementSummary,
  InventoryBaseUnit,
  InventoryIngredient,
  InventoryInputUnit,
  InventoryMovement,
  InventoryTransferRecord,
  InvitationRecord,
  JournalEntry,
  JournalEntryType,
  KdsStationKind,
  KdsTicket,
  KdsTicketStatus,
  KitchenTicket,
  LlmProviderKind,
  LoyaltyLedgerType,
  LoyaltyPointEntry,
  LoyaltyProgramConfig,
  LoyaltyReward,
  MemberRecord,
  MembershipRole,
  ModuleEntitlementSource,
  ModifierGroup,
  OnboardingState,
  OperationalReportsSummary,
  OrderChannel,
  OrderCustomerInfo,
  OrderInventoryEventAction,
  OrderPaymentEntry,
  OrderPaymentStatus,
  OrderRefundEntry,
  OrganizationSummary,
  OwnDriverRecord,
  PaymentMethod,
  PersistedOrder,
  PrepAreaConfig,
  SubcategoryInput,
  ProductRecipe,
  PurchaseRecord,
  ReceivablePayableRecord,
  RecipeLine,
  RecurrencePeriod,
  ReservationRecord,
  ReservationStatus,
  SaasModuleEntitlement,
  SaasModuleKey,
  SaleTicketView,
  SalesChannel,
  SessionContext,
  SpecialistAgentResponse,
  SplitPart,
  RestaurantCard,
  StoreListingOverview,
  StoreListingSettings,
  StoreOpenState,
  StorefrontConfig,
  StorefrontPaymentMethod,
  StorefrontPaymentMethodsInfo,
  StorefrontQuoteResponse,
  SubRecipe,
  SupplierRecord,
  TableQrSession,
  TestAccountSummary,
  UserViewKey,
  WaiterNotification,
  MetaSignupMode,
  MetaSignupOffer,
  OwnerAssistantState,
  UpdateOwnerAssistantInput,
  MetaSignupPlatformState,
  WhatsAppBotConfig,
  WhatsAppConversation,
  WhatsAppProviderKind,
  WhatsAppQrSession,
  WhatsAppReceptionSetup,
  MerchantPaymentConfig,
  MercadoPagoChannel,
  MercadoPagoIntentRecord,
  MercadoPagoPaymentStatus,
  MercadoPagoReconciliationSummary,
  StorePaymentPublicState,
  StoreDesign,
  StoreContact,
  StoreDesignOverview,
  StoreImageKind,
  StorePaymentsOverview,
  MercadoPagoWebhookLog,
  CfdiCancellationReason,
  CfdiGlobalPeriodicity,
  CfdiInvoiceRecord,
  CfdiRegimenFiscal,
  CfdiTaxpayerConfig,
  CfdiUso,
  GlobalCfdiPreview,
  PacProviderKind,
  PlatformOverviewResponse,
  PlatformSupportAccessGrant,
  SaasBillingEvent,
  SaasCoupon,
  SaasPlanCode,
  SaasPlanVersion,
  SaasSubscriptionRecord,
  SaasUsageSummary,
  TechnicalSheet,
  BackupFile,
} from '@mesa-norte/contracts';
import { rememberStaffApp } from './app-entry';

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') ||
  'http://localhost:4000/api/v1';

export const AUTH_TOKEN_STORAGE_KEY = 'mesa-norte:auth:token:v1';
export const ACTIVE_BRANCH_STORAGE_KEY = 'mesa-norte:auth:branch:v1';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string;

  constructor(status: number, body: Partial<ApiErrorBody>) {
    super(body.message || 'No se pudo completar la solicitud.');
    this.name = 'ApiClientError';
    this.status = status;
    this.code = body.code || `HTTP_${status}`;
    this.requestId = body.requestId || 'req-client';
  }
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token) {
      window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
      window.localStorage.removeItem(ACTIVE_BRANCH_STORAGE_KEY);
    }
  } catch {
    // Ignorar si almacenamiento no disponible
  }
}

export function getStoredBranchId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACTIVE_BRANCH_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredBranchId(branchId: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (branchId) {
      window.localStorage.setItem(ACTIVE_BRANCH_STORAGE_KEY, branchId);
    } else {
      window.localStorage.removeItem(ACTIVE_BRANCH_STORAGE_KEY);
    }
  } catch {
    // Ignorar
  }
}

/** Pantallas del personal: sin sesión no sirven. Las públicas (tienda, club, facturar) no se interrumpen. */
const STAFF_PATHS =
  /^\/(operacion|administracion|configuracion|rh|mesero|repartidor|cocina-kds|barra-kds)(\/|$)/;

function syncSession(sentToken: string, response: Response, code: string | undefined): void {
  // Si mientras tanto cambió el empleado, esta respuesta ya no manda sobre la sesión
  if (getStoredToken() !== sentToken) return;
  const renewed = response.headers.get('x-session-token');
  if (renewed) setStoredToken(renewed);
  if (response.status === 401 && code === 'SESSION_EXPIRED') {
    setStoredToken(null);
    if (STAFF_PATHS.test(window.location.pathname)) {
      rememberStaffApp(window.location.pathname);
      window.location.assign('/acceso?motivo=sesion');
    }
  }
}

const storeDesignPath = (branchId: string) =>
  `/branches/${encodeURIComponent(branchId)}/store-design`;

/** La API responde 402 cuando la suscripción venció y el módulo quedó bloqueado */
export const PAYMENT_REQUIRED_EVENT = 'restia:payment-required';

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  tokenOverride?: string | null,
): Promise<T> {
  const token = tokenOverride !== undefined ? tokenOverride : getStoredToken();
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      cache: 'no-store',
    });
  } catch {
    throw new ApiClientError(0, {
      code: 'NETWORK_ERROR',
      message:
        'No se pudo conectar con el servidor. Revisa tu internet e intenta de nuevo.',
      requestId: 'req-network',
    });
  }

  const text = await response.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (token && tokenOverride === undefined) {
    syncSession(token, response, (json as Partial<ApiErrorBody> | null)?.code);
  }

  if (!response.ok) {
    const errBody = (json && typeof json === 'object' ? json : {}) as Partial<ApiErrorBody>;
    if (response.status === 402 && typeof window !== 'undefined') {
      window.dispatchEvent(new Event(PAYMENT_REQUIRED_EVENT));
    }
    throw new ApiClientError(response.status, errBody);
  }

  return json as T;
}

export interface LogisticsOverview {
  policy: LogisticsBranchPolicy;
  orders: PersistedOrder[];
  trips: DeliveryTripRecord[];
  settlements: DriverSettlementRecord[];
  reviews: OrderServiceReviewRecord[];
}

interface StorefrontCheckoutPayload {
  fulfillment: 'domicilio' | 'recoleccion' | 'mesa';
  tableNumber?: number;
  zipCode?: string;
  address?: string;
  /** Punto que el cliente marcó en el mapa */
  location?: GeoPoint;
  notes?: string;
  paymentMethod?: StorefrontPaymentMethod;
  customerName: string;
  customerPhone: string;
  loyaltyCardCode?: string;
  /** Enlace de campaña con el que llegó */
  campaign?: string;
  scheduledFor?: string | null;
  items: Array<{
    productId: string;
    quantity: number;
    variantId?: string | null;
    selectedOptionIds?: string[];
    note?: string;
  }>;
}

export interface OrderDeliveryDraft {
  driverId?: string | null;
  estimatedMinutes?: number | null;
  comment?: string;
}

export interface SupplierInput {
  name: string;
  category?: string;
  rfc?: string;
  phone?: string;
  email?: string;
  address?: string;
  active?: boolean;
}

export const apiClient = {
  listTestAccounts() {
    return apiFetch<{
      requestId: string;
      authProvider: 'local_test_adapter' | 'clerk';
      accounts: TestAccountSummary[];
    }>('/auth/test-accounts', { method: 'GET' }, null);
  },

  login(email: string) {
    return apiFetch<{
      requestId: string;
      token: string;
      session: SessionContext;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }, null);
  },

  exchangeClerkToken(clerkJwt: string) {
    return apiFetch<{
      requestId: string;
      token: string;
      session: SessionContext;
    }>(
      '/auth/clerk-exchange',
      {
        method: 'POST',
      },
      clerkJwt,
    );
  },

  getMe() {
    return apiFetch<{ requestId: string; session: SessionContext }>('/auth/me');
  },

  getBranchFloor(branchId: string) {
    return apiFetch<BranchFloorResponse>(`/branches/${encodeURIComponent(branchId)}/floor`);
  },

  saveBranchFloor(branchId: string, floor: FloorState) {
    return apiFetch<BranchFloorResponse>(`/branches/${encodeURIComponent(branchId)}/floor`, {
      method: 'PUT',
      body: JSON.stringify({ floor }),
    });
  },

  saveBenefits(
    branchId: string,
    payload: { promotions?: DemoPromotion[]; coupons?: CouponInput[] },
  ) {
    return apiFetch<{ promotions: DemoPromotion[]; coupons: DemoCoupon[] }>(
      `/branches/${encodeURIComponent(branchId)}/benefits`,
      { method: 'PUT', body: JSON.stringify(payload) },
    );
  },

  getOrderCoupons(
    branchId: string,
    orderId: string,
    query: { customerId?: string; code?: string },
  ) {
    const qs = new URLSearchParams();
    if (query.customerId) qs.set('customerId', query.customerId);
    if (query.code) qs.set('code', query.code);
    return apiFetch<{ coupons: CouponCheck[] }>(
      `/branches/${encodeURIComponent(branchId)}/orders/${encodeURIComponent(orderId)}/coupons?${qs}`,
    );
  },

  listTeam() {
    return apiFetch<{
      requestId: string;
      organization: OrganizationSummary;
      branches: BranchSummary[];
      members: MemberRecord[];
      invitations: InvitationRecord[];
    }>('/team/members');
  },

  createInvitation(payload: {
    email: string;
    fullName?: string;
    role: MembershipRole | 'administrador';
    branchIds: string[];
    allowedViews?: UserViewKey[];
  }) {
    return apiFetch<{ requestId: string; invitation: InvitationRecord }>(
      '/team/invitations',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  deleteMember(membershipId: string) {
    return apiFetch<{ requestId: string; deleted: boolean }>(
      `/team/members/${encodeURIComponent(membershipId)}`,
      {
        method: 'DELETE',
      },
    );
  },

  revokeMember(membershipId: string, reason: string) {
    return apiFetch<{ requestId: string; member: MemberRecord }>(
      `/team/members/${encodeURIComponent(membershipId)}/revoke`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
    );
  },

  closeMemberSessions(membershipId: string) {
    return apiFetch<{ requestId: string; closed: number }>(
      `/team/members/${encodeURIComponent(membershipId)}/close-sessions`,
      { method: 'POST' },
    );
  },

  closeAllSessions() {
    return apiFetch<{ requestId: string; closed: number }>('/team/close-sessions', {
      method: 'POST',
    });
  },

  restoreMember(membershipId: string, reason: string) {
    return apiFetch<{ requestId: string; member: MemberRecord }>(
      `/team/members/${encodeURIComponent(membershipId)}/restore`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
    );
  },

  getOnboarding() {
    return apiFetch<{ requestId: string; onboarding: OnboardingState }>('/onboarding');
  },

  updateOnboarding(payload: Partial<OnboardingState> & { markCompleted?: boolean }) {
    return apiFetch<{ requestId: string; onboarding: OnboardingState }>('/onboarding', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  listAudit() {
    return apiFetch<{ requestId: string; logs: AuditLogEntry[] }>('/audit');
  },

  getBranchCatalog(branchId: string) {
    return apiFetch<{
      requestId: string;
      branchId: string;
      categories: CatalogCategory[];
      products: CatalogProduct[];
      modifierTemplates: ModifierGroup[];
      prepAreas: PrepAreaConfig[];
    }>(`/branches/${encodeURIComponent(branchId)}/catalog`);
  },

  saveModifierTemplate(branchId: string, template: ModifierGroup) {
    return apiFetch<{ requestId: string; template: ModifierGroup }>(
      `/branches/${encodeURIComponent(branchId)}/catalog/modifier-templates`,
      { method: 'POST', body: JSON.stringify(template) },
    );
  },

  deleteModifierTemplate(branchId: string, templateId: string) {
    return apiFetch<{ requestId: string; ok: boolean }>(
      `/branches/${encodeURIComponent(branchId)}/catalog/modifier-templates/${encodeURIComponent(templateId)}`,
      { method: 'DELETE' },
    );
  },

  createCategory(branchId: string, name: string, subcategories?: SubcategoryInput[]) {
    return apiFetch<{ requestId: string; category: CatalogCategory }>(
      `/branches/${encodeURIComponent(branchId)}/catalog/categories`,
      { method: 'POST', body: JSON.stringify({ name, subcategories }) },
    );
  },

  updateCategory(
    branchId: string,
    categoryId: string,
    payload: { name?: string; onlineVisible?: boolean; subcategories?: SubcategoryInput[] },
  ) {
    return apiFetch<{ category: CatalogCategory }>(
      `/branches/${encodeURIComponent(branchId)}/catalog/categories/${encodeURIComponent(categoryId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
  },

  deleteCategory(branchId: string, categoryId: string) {
    return apiFetch<unknown>(
      `/branches/${encodeURIComponent(branchId)}/catalog/categories/${encodeURIComponent(categoryId)}`,
      { method: 'DELETE' },
    );
  },

  createPrepArea(branchId: string, payload: Pick<PrepAreaConfig, 'name' | 'kind'>) {
    return apiFetch<{ prepArea: PrepAreaConfig }>(
      `/branches/${encodeURIComponent(branchId)}/catalog/prep-areas`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  createProduct(branchId: string, payload: Partial<CatalogProduct>) {
    return apiFetch<{ requestId: string; product: CatalogProduct }>(
      `/branches/${encodeURIComponent(branchId)}/catalog/products`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  updateProduct(branchId: string, productId: string, payload: Partial<CatalogProduct>) {
    return apiFetch<{ requestId: string; product: CatalogProduct }>(
      `/branches/${encodeURIComponent(branchId)}/catalog/products/${encodeURIComponent(productId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
  },

  deleteProduct(branchId: string, productId: string) {
    return apiFetch<{ requestId: string; ok: boolean }>(
      `/branches/${encodeURIComponent(branchId)}/catalog/products/${encodeURIComponent(productId)}`,
      { method: 'DELETE' },
    );
  },

  previewCsvImport(branchId: string, csvText: string) {
    return apiFetch<CsvImportPreviewResponse>(
      `/branches/${encodeURIComponent(branchId)}/catalog/import-csv/preview`,
      { method: 'POST', body: JSON.stringify({ csvText }) },
    );
  },

  commitCsvImport(branchId: string, csvText: string) {
    return apiFetch<CsvImportCommitResponse>(
      `/branches/${encodeURIComponent(branchId)}/catalog/import-csv/commit`,
      { method: 'POST', body: JSON.stringify({ csvText }) },
    );
  },

  validateProductSelection(
    branchId: string,
    payload: {
      productId: string;
      channel?: SalesChannel;
      variantId?: string | null;
      selectedOptionIds: string[];
    },
  ) {
    return apiFetch<{
      requestId: string;
      unitPriceCents: number;
      summaryNote: string;
    }>(`/branches/${encodeURIComponent(branchId)}/catalog/validate-selection`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getBranchConfig(branchId: string) {
    return apiFetch<{
      requestId: string;
      config: BranchOperationalConfig;
      profile?: {
        organizationName: string;
        branchName: string;
        brandTitle: string;
        scheduleLabel: string;
        slug: string;
        subdomain: string;
      };
    }>(`/branches/${encodeURIComponent(branchId)}/config`);
  },

  updateBranchProfile(
    branchId: string,
    payload: {
      organizationName?: string;
      branchName?: string;
      brandTitle?: string;
      scheduleLabel?: string;
      slug?: string;
    },
  ) {
    return apiFetch<{
      requestId: string;
      organization: OrganizationSummary;
      branch: BranchSummary;
      storefrontSlug: string;
      storefrontSubdomain: string;
    }>(`/branches/${encodeURIComponent(branchId)}/profile`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  saveBranchConfig(branchId: string, config: BranchOperationalConfig) {
    return apiFetch<{ requestId: string; config: BranchOperationalConfig }>(
      `/branches/${encodeURIComponent(branchId)}/config`,
      { method: 'PUT', body: JSON.stringify({ config }) },
    );
  },

  listOrders(branchId: string, channel?: OrderChannel) {
    const qs = channel ? `?channel=${encodeURIComponent(channel)}` : '';
    return apiFetch<{ requestId: string; orders: PersistedOrder[] }>(
      `/branches/${encodeURIComponent(branchId)}/orders${qs}`,
    );
  },

  createOrder(
    branchId: string,
    payload: {
      channel: OrderChannel;
      tableId?: string | null;
      guests?: number;
      customer?: OrderCustomerInfo | null;
      tag?: string | null;
      items?: Array<{
        productId: string;
        quantity: number;
        variantId?: string | null;
        selectedOptionIds?: string[];
        note?: string;
      }>;
      sendRound?: boolean;
      delivery?: OrderDeliveryDraft;
      deliveryFeeCents?: number;
    },
    idempotencyKey?: string,
  ) {
    return apiFetch<{
      requestId: string;
      order: PersistedOrder;
      createdTickets: KitchenTicket[];
    }>(`/branches/${encodeURIComponent(branchId)}/orders`, {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    });
  },

  updateOrderDetails(
    branchId: string,
    orderId: string,
    payload: {
      expectedVersion: number;
      customer?: OrderCustomerInfo | null;
      delivery?: OrderDeliveryDraft;
      deliveryFeeCents?: number;
      paymentPlan?: PlannedPayment[];
    },
  ) {
    return apiFetch<{ order: PersistedOrder }>(
      `/branches/${encodeURIComponent(branchId)}/orders/${encodeURIComponent(orderId)}/details`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
  },

  advanceOrder(
    branchId: string,
    orderId: string,
    payload: { stage: OrderStage; expectedVersion?: number; driverId?: string; pin?: string },
  ) {
    return apiFetch<{ order: PersistedOrder }>(
      `/branches/${encodeURIComponent(branchId)}/orders/${encodeURIComponent(orderId)}/stage`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  setOrderDiscount(
    branchId: string,
    orderId: string,
    payload: {
      expectedVersion: number;
      discountCents: number;
      discountReason?: string | null;
      couponCode?: string | null;
      couponLineId?: string | null;
      customerId?: string | null;
      managerPin?: string;
    },
  ) {
    return apiFetch<{ order: PersistedOrder }>(
      `/branches/${encodeURIComponent(branchId)}/orders/${encodeURIComponent(orderId)}/discount`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  getDriverRun(branchId: string) {
    return apiFetch<DriverRun>(`/branches/${encodeURIComponent(branchId)}/driver/run`);
  },

  sendDriverLocation(
    branchId: string,
    point: { lat: number; lng: number; accuracyMeters: number },
  ) {
    return apiFetch<{ active: number }>(
      `/branches/${encodeURIComponent(branchId)}/driver/location`,
      { method: 'POST', body: JSON.stringify(point) },
    );
  },

  /** Acomoda las entregas; con `firstTripId` esa va al principio */
  arrangeDriverRoute(branchId: string, firstTripId?: string) {
    return apiFetch<DriverRun>(`/branches/${encodeURIComponent(branchId)}/driver/route`, {
      method: 'POST',
      body: JSON.stringify({ firstTripId }),
    });
  },

  setTripDestination(branchId: string, tripId: string, point: GeoPoint) {
    return apiFetch<{ saved: boolean }>(
      `/branches/${encodeURIComponent(branchId)}/driver/trips/${encodeURIComponent(tripId)}/destination`,
      { method: 'POST', body: JSON.stringify(point) },
    );
  },

  deliverTrip(
    branchId: string,
    tripId: string,
    payload: { pin?: string; paymentMethod?: PaymentMethod },
  ) {
    return apiFetch(
      `/branches/${encodeURIComponent(branchId)}/logistics/trips/${encodeURIComponent(tripId)}/deliver`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  getLogistics(branchId: string) {
    return apiFetch<LogisticsOverview>(
      `/branches/${encodeURIComponent(branchId)}/logistics/overview`,
    );
  },

  updateLogisticsPolicy(branchId: string, payload: Partial<LogisticsBranchPolicy>) {
    return apiFetch<{ policy: LogisticsBranchPolicy }>(
      `/branches/${encodeURIComponent(branchId)}/logistics/policy`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
  },

  /** Dinero de entregas que todavía no llega a caja */
  listDriverCash(branchId: string) {
    return apiFetch<{ drivers: DriverCashSummary[] }>(
      `/branches/${encodeURIComponent(branchId)}/driver-cash`,
    );
  },

  closeDriverCut(
    branchId: string,
    payload: {
      driverUserId: string;
      cashSessionId: string;
      openingFundCents: number;
      declaredCashCents: number;
      orders: Array<{ orderId: string; method: PaymentMethod; amountCents: number }>;
    },
    idempotencyKey: string,
  ) {
    return apiFetch<{ settlement: DriverSettlementRecord }>(
      `/branches/${encodeURIComponent(branchId)}/driver-cash/cuts`,
      {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify(payload),
      },
    );
  },

  listDeliveryDrivers(branchId: string) {
    return apiFetch<{ drivers: DeliveryDriverOption[] }>(
      `/branches/${encodeURIComponent(branchId)}/delivery-drivers`,
    );
  },

  recordDrawerOpen(branchId: string) {
    return apiFetch<{ registerName: string }>(
      `/branches/${encodeURIComponent(branchId)}/cash/drawer-open`,
      { method: 'POST' },
    );
  },

  setOrderTag(branchId: string, orderId: string, tag: string | null) {
    return apiFetch<{ requestId: string; order: PersistedOrder }>(
      `/branches/${encodeURIComponent(branchId)}/orders/${encodeURIComponent(orderId)}/tag`,
      {
        method: 'PATCH',
        body: JSON.stringify({ tag }),
      },
    );
  },

  updateMemberPin(membershipId: string, pinCode: string | null) {
    return apiFetch<{ requestId: string; member: MemberRecord }>(
      `/team/members/${encodeURIComponent(membershipId)}/pin`,
      {
        method: 'PATCH',
        body: JSON.stringify({ pinCode }),
      },
    );
  },

  updateMemberViews(membershipId: string, allowedViews: UserViewKey[]) {
    return apiFetch<{ requestId: string; member: MemberRecord }>(
      `/team/members/${encodeURIComponent(membershipId)}/views`,
      {
        method: 'PATCH',
        body: JSON.stringify({ allowedViews }),
      },
    );
  },

  updateMemberOperationalProfile(
    membershipId: string,
    payload: {
      profileKey: string;
      homeRoute?: string;
      allowedZones?: string[];
      allowedStations?: string[];
      allowedActions?: string[];
      accessStartTime?: string | null;
      accessEndTime?: string | null;
      validFrom?: string | null;
      validUntil?: string | null;
      strictWorkspaceMode?: boolean;
      deviceCode?: string | null;
      operationalPin?: string | null;
    },
  ) {
    return apiFetch<{ requestId: string; member: MemberRecord }>(
      `/team/members/${encodeURIComponent(membershipId)}/operational-profile`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },

  switchEmployeeByPin(payload: {
    identifier: string;
    pin: string;
    deviceLabel?: string;
  }) {
    return apiFetch<{ requestId: string; token: string; session: SessionContext }>(
      '/auth/pin-switch',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  addOrderRound(
    branchId: string,
    orderId: string,
    payload: {
      expectedVersion: number;
      items?: Array<{
        productId: string;
        quantity: number;
        variantId?: string | null;
        selectedOptionIds?: string[];
        note?: string;
      }>;
      sendRound?: boolean;
    },
    idempotencyKey?: string,
  ) {
    return apiFetch<{
      requestId: string;
      order: PersistedOrder;
      createdTickets: KitchenTicket[];
    }>(
      `/branches/${encodeURIComponent(branchId)}/orders/${encodeURIComponent(orderId)}/rounds`,
      {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        body: JSON.stringify(payload),
      },
    );
  },

  transferOrMergeOrder(
    branchId: string,
    orderId: string,
    payload: {
      expectedVersion: number;
      targetTableId: string;
      mode: 'transfer' | 'merge';
    },
  ) {
    return apiFetch<{
      requestId: string;
      order: PersistedOrder;
      freedTableNumber: number | null;
    }>(
      `/branches/${encodeURIComponent(branchId)}/orders/${encodeURIComponent(orderId)}/transfer`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  cancelOrderLine(
    branchId: string,
    orderId: string,
    payload: {
      expectedVersion: number;
      lineItemId: string;
      reason: string;
      managerPin?: string;
    },
  ) {
    return apiFetch<{ requestId: string; order: PersistedOrder }>(
      `/branches/${encodeURIComponent(branchId)}/orders/${encodeURIComponent(orderId)}/cancel-line`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  cancelOrder(
    branchId: string,
    orderId: string,
    payload: { expectedVersion: number; reason: string; managerPin?: string },
  ) {
    return apiFetch<{ requestId: string; order: PersistedOrder }>(
      `/branches/${encodeURIComponent(branchId)}/orders/${encodeURIComponent(orderId)}/cancel`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  removeCanceledOrders(branchId: string, orderIds: string[]) {
    return apiFetch<{ removed: number }>(
      `/branches/${encodeURIComponent(branchId)}/orders/remove-canceled`,
      { method: 'POST', body: JSON.stringify({ orderIds }) },
    );
  },

  splitOrder(
    branchId: string,
    orderId: string,
    payload: { mode: 'personas' | 'productos'; people?: number; groups?: string[][] },
  ) {
    return apiFetch<{ requestId: string; totalCents: number; parts: SplitPart[] }>(
      `/branches/${encodeURIComponent(branchId)}/orders/${encodeURIComponent(orderId)}/split`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  listKdsTickets(
    branchId: string,
    params?: {
      stationKind?: KdsStationKind | 'todas';
      channel?: OrderChannel | 'todos';
      includeHistory?: boolean;
    },
  ) {
    const qs = new URLSearchParams();
    if (params?.stationKind) qs.set('stationKind', params.stationKind);
    if (params?.channel) qs.set('channel', params.channel);
    if (params?.includeHistory) qs.set('includeHistory', 'true');
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{
      requestId: string;
      serverTime: string;
      tickets: KdsTicket[];
      notifications: WaiterNotification[];
    }>(`/branches/${encodeURIComponent(branchId)}/kds/tickets${query}`);
  },

  updateKitchenTicket(
    branchId: string,
    ticketId: string,
    payload: {
      status: KdsTicketStatus;
      expectedVersion: number;
      expectedStationKind?: KdsStationKind;
    },
  ) {
    return apiFetch<{
      requestId: string;
      ticket: KdsTicket;
      orderElaborationStatus: string | null;
    }>(
      `/branches/${encodeURIComponent(branchId)}/kitchen-tickets/${encodeURIComponent(ticketId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },

  markKdsNotificationRead(branchId: string, notificationId: string) {
    return apiFetch<{ requestId: string; ok: boolean }>(
      `/branches/${encodeURIComponent(branchId)}/kds/notifications/${encodeURIComponent(notificationId)}/read`,
      { method: 'POST' },
    );
  },

  getKdsStreamUrl(branchId: string): string | null {
    const token = getStoredToken();
    if (!token) return null;
    return `${API_BASE}/branches/${encodeURIComponent(branchId)}/kds/stream?token=${encodeURIComponent(token)}`;
  },

  getCashState(branchId: string) {
    return apiFetch<{
      requestId: string;
      branchId: string;
      registers: CashRegisterConfig[];
      openSessions: CashSessionView[];
      closedSessions: CashSessionView[];
      payments: OrderPaymentEntry[];
      refunds: OrderRefundEntry[];
    }>(`/branches/${encodeURIComponent(branchId)}/cash`);
  },

  openCashSession(
    branchId: string,
    payload: { registerId: string; openingFloatCents: number },
    idempotencyKey?: string,
  ) {
    return apiFetch<{ requestId: string; session: CashSessionView }>(
      `/branches/${encodeURIComponent(branchId)}/cash/sessions`,
      {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        body: JSON.stringify(payload),
      },
    );
  },

  addCashMovement(
    branchId: string,
    sessionId: string,
    payload: { type: CashMovementType; amountCents: number; reason: string },
  ) {
    return apiFetch<{
      requestId: string;
      session: CashSessionView;
      movement: CashMovement;
    }>(
      `/branches/${encodeURIComponent(branchId)}/cash/sessions/${encodeURIComponent(sessionId)}/movements`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  closeCashSession(
    branchId: string,
    sessionId: string,
    payload: { declaredCashCents: number; closeNote?: string },
    idempotencyKey?: string,
  ) {
    return apiFetch<{ requestId: string; session: CashSessionView }>(
      `/branches/${encodeURIComponent(branchId)}/cash/sessions/${encodeURIComponent(sessionId)}/close`,
      {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        body: JSON.stringify(payload),
      },
    );
  },

  addCashPostCloseAdjustment(
    branchId: string,
    sessionId: string,
    payload: { deltaCents: number; reason: string },
  ) {
    return apiFetch<{
      requestId: string;
      session: CashSessionView;
      adjustment: CashPostCloseAdjustment;
    }>(
      `/branches/${encodeURIComponent(branchId)}/cash/sessions/${encodeURIComponent(sessionId)}/adjustments`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  payOrder(
    branchId: string,
    orderId: string,
    payload: {
      cashSessionId: string;
      payments: Array<{
        method: PaymentMethod;
        amountAppliedCents: number;
        tenderedCents?: number;
        tipCents?: number;
        externalReference?: string | null;
      }>;
      /** Saldo que vio el cajero, antes de descuentos nuevos; si cambió se rechaza */
      expectedBalanceCents?: number;
      discountCents?: number;
      discountReason?: string | null;
      appliedBenefit?: AppliedBenefit | null;
      couponCode?: string | null;
      couponLineId?: string | null;
      customerId?: string | null;
      managerPin?: string;
    },
    idempotencyKey?: string,
  ) {
    return apiFetch<{
      requestId: string;
      orderId: string;
      paymentStatus: OrderPaymentStatus;
      balanceDueCents: number;
      changeTotalCents: number;
      createdPayments: OrderPaymentEntry[];
      pointsEarned?: number;
      ticket: SaleTicketView;
    }>(
      `/branches/${encodeURIComponent(branchId)}/orders/${encodeURIComponent(orderId)}/payments`,
      {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        body: JSON.stringify(payload),
      },
    );
  },

  refundOrder(
    branchId: string,
    orderId: string,
    payload: {
      cashSessionId: string;
      method: PaymentMethod;
      amountCents: number;
      reason: string;
      managerPin?: string;
    },
    idempotencyKey?: string,
  ) {
    return apiFetch<{
      requestId: string;
      refund: OrderRefundEntry;
      pointsReversed: number;
      ticket: SaleTicketView;
    }>(
      `/branches/${encodeURIComponent(branchId)}/orders/${encodeURIComponent(orderId)}/refunds`,
      {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        body: JSON.stringify(payload),
      },
    );
  },

  getOrderTicket(branchId: string, orderId: string) {
    return apiFetch<{ requestId: string; ticket: SaleTicketView }>(
      `/branches/${encodeURIComponent(branchId)}/orders/${encodeURIComponent(orderId)}/ticket`,
    );
  },

  getBranchInventory(branchId: string) {
    return apiFetch<{
      requestId: string;
      branchId: string;
      ingredients: InventoryIngredient[];
      ingredientCategories: string[];
      lowStockAlerts: Array<{
        ingredientId: string;
        name: string;
        availableBaseQty: number;
        minStockBaseQty: number;
        baseUnit: InventoryBaseUnit;
      }>;
      subRecipes: SubRecipe[];
      productRecipes: ProductRecipe[];
      suppliers: SupplierRecord[];
      purchases: PurchaseRecord[];
      transfers: InventoryTransferRecord[];
      movements: InventoryMovement[];
      products: CatalogProduct[];
      orgBranches: BranchSummary[];
    }>(`/branches/${encodeURIComponent(branchId)}/inventory`);
  },

  upsertIngredient(
    branchId: string,
    payload: {
      id?: string;
      sku?: string;
      name: string;
      category?: string;
      quantityInput: number;
      unit: InventoryInputUnit;
      minStockInput: number;
      minStockUnit?: InventoryInputUnit;
      wastePercent?: number;
      avgCostPerMajorUnitCents: number;
      trackStock?: boolean;
    },
  ) {
    return apiFetch<{ requestId: string; ingredient: InventoryIngredient }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/ingredients`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  saveSubRecipe(
    branchId: string,
    payload: {
      id?: string;
      name: string;
      yieldBaseQty: number;
      yieldUnit: InventoryBaseUnit;
      yieldPercent?: number;
      lines: RecipeLine[];
      sheet?: TechnicalSheet;
    },
  ) {
    return apiFetch<{ requestId: string; subRecipe: SubRecipe }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/subrecipes`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  saveProductRecipe(
    branchId: string,
    productId: string,
    payload: {
      recipeName?: string;
      requiresPreparation: boolean;
      yieldPercent?: number;
      lines: RecipeLine[];
      sheet?: TechnicalSheet;
    },
  ) {
    return apiFetch<{ requestId: string; recipe: ProductRecipe }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/recipes/${encodeURIComponent(productId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    );
  },

  /** Existencia propia de un producto que se vende por pieza y no lleva receta */
  setProductStock(
    branchId: string,
    productId: string,
    payload: {
      onHand?: number;
      min?: number;
      purchase?: {
        quantity: number;
        unitCostCents: number;
        supplierId: string;
        paymentMode: 'contado' | 'credito';
        dueDate?: string;
        idempotencyKey?: string;
      };
    },
  ) {
    return apiFetch<{ ingredient: InventoryIngredient; recipe: ProductRecipe }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/product-stock/${encodeURIComponent(productId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    );
  },

  deleteProductRecipe(branchId: string, productId: string) {
    return apiFetch<{ requestId: string; deleted: true; productId: string }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/recipes/${encodeURIComponent(productId)}`,
      { method: 'DELETE' },
    );
  },

  /** Con `previous` cambia el nombre de esa categoría */
  saveIngredientCategory(branchId: string, name: string, previous?: string) {
    return apiFetch<{ categories: string[] }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/ingredient-categories`,
      { method: 'POST', body: JSON.stringify({ name, previous }) },
    );
  },

  deleteIngredientCategory(branchId: string, name: string) {
    return apiFetch<{ categories: string[] }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/ingredient-categories/${encodeURIComponent(name)}`,
      { method: 'DELETE' },
    );
  },

  deleteIngredient(branchId: string, ingredientId: string) {
    return apiFetch<{ requestId: string; deleted: true; ingredientId: string }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/ingredients/${encodeURIComponent(ingredientId)}`,
      { method: 'DELETE' },
    );
  },

  deleteSubRecipe(branchId: string, subRecipeId: string) {
    return apiFetch<{ requestId: string; deleted: true; subRecipeId: string }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/subrecipes/${encodeURIComponent(subRecipeId)}`,
      { method: 'DELETE' },
    );
  },

  updateSupplier(
    branchId: string,
    supplierId: string,
    payload: SupplierInput,
  ) {
    return apiFetch<{ requestId: string; supplier: SupplierRecord }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/suppliers/${encodeURIComponent(supplierId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
  },

  deleteSupplier(branchId: string, supplierId: string) {
    return apiFetch<{ requestId: string; deleted: true; supplierId: string }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/suppliers/${encodeURIComponent(supplierId)}`,
      { method: 'DELETE' },
    );
  },

  createSupplier(
    branchId: string,
    payload: SupplierInput,
  ) {
    return apiFetch<{ requestId: string; supplier: SupplierRecord }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/suppliers`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  recordPurchase(
    branchId: string,
    payload: {
      type: 'compra' | 'devolucion';
      supplierId: string;
      invoiceRef: string;
      paymentMode?: 'contado' | 'credito';
      dueDate?: string;
      paidCents?: number;
      /** IVA de la factura; se suma a los renglones */
      taxCents?: number;
      items: Array<{
        ingredientId: string;
        quantityInput: number;
        unit: InventoryInputUnit;
        unitCostPerMajorCents: number;
      }>;
    },
    idempotencyKey?: string,
  ) {
    return apiFetch<{
      requestId: string;
      purchase: PurchaseRecord;
      supplierBalanceCents: number;
    }>(`/branches/${encodeURIComponent(branchId)}/inventory/purchases`, {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    });
  },

  deletePurchase(branchId: string, purchaseId: string) {
    return apiFetch<{ requestId: string; deleted: boolean }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/purchases/${encodeURIComponent(purchaseId)}`,
      {
        method: 'DELETE',
      },
    );
  },

  recordStockCount(
    branchId: string,
    payload: {
      ingredientId: string;
      countedInput: number;
      unit: InventoryInputUnit;
      reason?: string;
      unitCostPerMajorCents?: number;
    },
  ) {
    return apiFetch<{
      requestId: string;
      ingredient: InventoryIngredient;
      deltaBase: number;
    }>(`/branches/${encodeURIComponent(branchId)}/inventory/counts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  recordManualWaste(
    branchId: string,
    payload: {
      ingredientId: string;
      quantityInput: number;
      unit: InventoryInputUnit;
      reason: string;
    },
  ) {
    return apiFetch<{ requestId: string; ingredient: InventoryIngredient }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/waste`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  transferInventory(
    branchId: string,
    payload: {
      toBranchId: string;
      ingredientId: string;
      quantityInput: number;
      unit: InventoryInputUnit;
      reason: string;
    },
  ) {
    return apiFetch<{ requestId: string; transfer: InventoryTransferRecord }>(
      `/branches/${encodeURIComponent(branchId)}/inventory/transfers`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  applyOrderInventoryEvent(
    branchId: string,
    payload: {
      eventKey: string;
      action: OrderInventoryEventAction;
      orderFolio: string;
      productId: string;
      quantity: number;
      selectedModifierLines?: Array<{
        kind: 'ingredient' | 'subrecipe';
        refId: string;
        quantityBase: number;
      }>;
      cancelDisposition?: 'recuperacion' | 'merma';
      reason?: string;
    },
  ) {
    return apiFetch<{
      requestId: string;
      duplicateIgnored: boolean;
      affectedIngredients: Array<{
        ingredientId: string;
        name: string;
        onHandBaseQty: number;
        reservedBaseQty: number;
        availableBaseQty: number;
        lowStockAlert: boolean;
      }>;
    }>(`/branches/${encodeURIComponent(branchId)}/inventory/order-events`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getFinanceOverview(branchId: string, period: FinancePeriodFilter = 'mensual') {
    return apiFetch<{
      requestId: string;
      branchId: string;
      incomeStatement: IncomeStatementSummary;
      cashFlow: CashFlowSummary;
      reports: OperationalReportsSummary;
      expenses: ExpenseRecord[];
      arAp: ReceivablePayableRecord[];
      bankAccounts: BankAccountRecord[];
      bankMovements: BankMovementRecord[];
    }>(
      `/branches/${encodeURIComponent(branchId)}/finance/overview?period=${encodeURIComponent(period)}`,
    );
  },

  createExpense(
    branchId: string,
    payload: {
      category: ExpenseCategory;
      description: string;
      amountCents: number;
      dueDate: string;
      status?: 'pendiente' | 'pagado' | 'vencido';
      isRecurring?: boolean;
      recurrencePeriod?: RecurrencePeriod | null;
      isOperating?: boolean;
      privateReceiptRef?: string | null;
      bankAccountId?: string | null;
    },
  ) {
    return apiFetch<{ requestId: string; expense: ExpenseRecord }>(
      `/branches/${encodeURIComponent(branchId)}/finance/expenses`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  createArAp(
    branchId: string,
    payload: {
      kind: 'por_cobrar' | 'por_pagar';
      counterparty: string;
      description: string;
      dueDate: string;
      amountCents: number;
    },
  ) {
    return apiFetch<{ requestId: string; record: ReceivablePayableRecord }>(
      `/branches/${encodeURIComponent(branchId)}/finance/ar-ap`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  settleArAp(branchId: string, recordId: string) {
    return apiFetch<{ requestId: string; record: ReceivablePayableRecord }>(
      `/branches/${encodeURIComponent(branchId)}/finance/ar-ap/${encodeURIComponent(recordId)}/settle`,
      {
        method: 'POST',
      },
    );
  },

  transferInternalBank(
    branchId: string,
    payload: {
      fromAccountId: string;
      toAccountId: string;
      amountCents: number;
      reference?: string;
      description?: string;
    },
  ) {
    return apiFetch<{
      requestId: string;
      fromAccount: BankAccountRecord;
      toAccount: BankAccountRecord;
    }>(`/branches/${encodeURIComponent(branchId)}/finance/transfers`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  importBankStatement(
    branchId: string,
    payload: { bankAccountId: string; csvText: string },
  ) {
    return apiFetch<{
      requestId: string;
      importedCount: number;
      duplicatesSkipped: number;
      totalRows: number;
    }>(`/branches/${encodeURIComponent(branchId)}/finance/bank-import`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  exportFinanceReport(branchId: string, format: 'csv' | 'excel' | 'pdf') {
    return apiFetch<{
      requestId: string;
      filename: string;
      mimeType: string;
      content: string;
    }>(`/branches/${encodeURIComponent(branchId)}/finance/export?format=${format}`);
  },

  // Fase 10 · CRM y Reservas
  getBranchCrm(branchId: string) {
    return apiFetch<{
      requestId: string;
      branchId: string;
      customers: CustomerRecord[];
      loyaltyConfig: LoyaltyProgramConfig;
      loyaltyLedger: LoyaltyPointEntry[];
      reservations: ReservationRecord[];
      tables: DiningTable[];
      areas: Array<{ id: string; name: string }>;
      products: CatalogProduct[];
    }>(`/branches/${encodeURIComponent(branchId)}/crm`);
  },

  updateLoyaltyConfig(
    branchId: string,
    payload: {
      enabled?: boolean;
      pesosPerPoint?: number;
      rewards?: LoyaltyReward[];
    },
  ) {
    return apiFetch<{ requestId: string; loyaltyConfig: LoyaltyProgramConfig }>(
      `/branches/${encodeURIComponent(branchId)}/crm/loyalty/config`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
  },

  redeemLoyaltyReward(branchId: string, payload: { customerId: string; rewardId: string }) {
    return apiFetch<{
      requestId: string;
      customer: CustomerRecord;
      reward: LoyaltyReward;
      couponCode: string;
    }>(`/branches/${encodeURIComponent(branchId)}/crm/loyalty/redeem`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  upsertCustomer(
    branchId: string,
    payload: {
      id?: string;
      name: string;
      phone?: string;
      email?: string;
      group?: CustomerGroup;
      preferences?: string;
      autoDiscountPercent?: number;
      /** MM-DD; null lo borra */
      birthday?: string | null;
      creditLimitCents?: number;
      consentEmail?: boolean;
      consentWhatsapp?: boolean;
      consentSms?: boolean;
      unsubscribed?: boolean;
      tags?: string[];
      doNotDisturb?: boolean;
    },
  ) {
    return apiFetch<{ requestId: string; customer: CustomerRecord }>(
      `/branches/${encodeURIComponent(branchId)}/crm/customers`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  deleteCustomer(branchId: string, customerId: string) {
    return apiFetch<{ ok: true }>(
      `/branches/${encodeURIComponent(branchId)}/crm/customers/${encodeURIComponent(customerId)}`,
      { method: 'DELETE' },
    );
  },

  getCustomerLastOrder(branchId: string, customerId: string) {
    return apiFetch<{ requestId: string; order: PersistedOrder | null }>(
      `/branches/${encodeURIComponent(branchId)}/crm/customers/${encodeURIComponent(customerId)}/last-order`,
    );
  },

  importCustomersCsv(branchId: string, csvText: string) {
    return apiFetch<{ requestId: string; importedCount: number }>(
      `/branches/${encodeURIComponent(branchId)}/crm/customers/import`,
      { method: 'POST', body: JSON.stringify({ csvText }) },
    );
  },

  applyLoyaltyEvent(
    branchId: string,
    payload: {
      customerId: string;
      type: LoyaltyLedgerType;
      points: number;
      reference: string;
      eventKey: string;
    },
  ) {
    return apiFetch<{
      requestId: string;
      customer: CustomerRecord;
      duplicateIgnored: boolean;
    }>(`/branches/${encodeURIComponent(branchId)}/crm/loyalty/events`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createReservation(
    branchId: string,
    payload: {
      dateLocal: string;
      timeLocal: string;
      durationMinutes?: number;
      partySize: number;
      areaId?: string;
      tableId?: string | null;
      customerName: string;
      customerPhone?: string;
      notes?: string;
      allowWaitlist?: boolean;
    },
  ) {
    return apiFetch<{ requestId: string; reservation: ReservationRecord }>(
      `/branches/${encodeURIComponent(branchId)}/reservations`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  getPublicReservationPortal(ref: string) {
    return apiFetch<{ branchId: string; branchName: string; businessName: string }>(
      `/public/reservations/${encodeURIComponent(ref)}`,
    );
  },

  createPublicReservation(
    branchId: string,
    payload: {
      dateLocal: string;
      timeLocal: string;
      durationMinutes?: number;
      partySize: number;
      customerName: string;
      customerPhone?: string;
      notes?: string;
      allowWaitlist?: boolean;
      /** Enlace de campaña con el que llegó */
      campaign?: string;
    },
  ) {
    return apiFetch<{ requestId: string; reservation: ReservationRecord }>(
      `/public/reservations/${encodeURIComponent(branchId)}`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  updateReservationStatus(
    branchId: string,
    reservationId: string,
    action: ReservationStatus | 'recordatorio',
  ) {
    return apiFetch<{
      requestId: string;
      reservation: ReservationRecord;
      linkedOrderId: string | null;
    }>(
      `/branches/${encodeURIComponent(branchId)}/reservations/${encodeURIComponent(reservationId)}/status`,
      { method: 'PATCH', body: JSON.stringify({ action }) },
    );
  },

  // Fase 11 · Tienda, QR y Reparto
  getPublicStorefront(slug: string) {
    return apiFetch<{
      requestId: string;
      config: StorefrontConfig;
      categories: CatalogCategory[];
      products: CatalogProduct[];
      paymentMethods?: StorefrontPaymentMethodsInfo;
      openState?: StoreOpenState;
      invoiceUrl?: string | null;
      /** Una api anterior no manda lo siguiente */
      promotions?: DemoPromotion[];
      popularIds?: string[];
    }>(`/public/storefront/${encodeURIComponent(slug)}`);
  },

  searchRestaurants(q: string, cp: string) {
    return apiFetch<{ restaurants: RestaurantCard[] }>(
      `/public/restaurants?${new URLSearchParams({ q, cp })}`,
    );
  },

  getStoreListing(branchId: string) {
    return apiFetch<{ listing: StoreListingOverview }>(
      `/branches/${encodeURIComponent(branchId)}/store-listing`,
    );
  },

  saveStoreListing(branchId: string, listing: StoreListingSettings) {
    return apiFetch<{ listing: StoreListingOverview }>(
      `/branches/${encodeURIComponent(branchId)}/store-listing`,
      { method: 'PUT', body: JSON.stringify(listing) },
    );
  },

  getPublicClub(slug: string, params?: { phone?: string; code?: string }) {
    const qs = new URLSearchParams();
    if (params?.phone) qs.set('phone', params.phone);
    if (params?.code) qs.set('code', params.code);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{
      requestId: string;
      config: StorefrontConfig;
      categories: CatalogCategory[];
      products: CatalogProduct[];
      coupons: DemoCoupon[];
      promotions: DemoPromotion[];
      loyaltyConfig: LoyaltyProgramConfig;
      member: {
        id: string;
        name: string;
        phone: string;
        email: string;
        group: CustomerGroup;
        pointsBalance: number;
        visitsCount: number;
        autoDiscountPercent: number;
        loyaltyCardCode: string;
      } | null;
      lastOrder: PersistedOrder | null;
    }>(`/public/club/${encodeURIComponent(slug)}${suffix}`);
  },

  registerPublicClubMember(
    slug: string,
    payload: {
      name: string;
      phone: string;
      email?: string;
      birthday?: string;
      acceptsPromos?: boolean;
    },
  ) {
    return apiFetch<{
      requestId: string;
      member: {
        id: string;
        name: string;
        phone: string;
        email: string;
        group: CustomerGroup;
        pointsBalance: number;
        visitsCount: number;
        autoDiscountPercent: number;
        loyaltyCardCode: string;
      } | null;
    }>(`/public/club/${encodeURIComponent(slug)}/register`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  quotePublicStorefront(
    slug: string,
    payload: {
      fulfillment: 'domicilio' | 'recoleccion' | 'mesa';
      tableNumber?: number;
      zipCode?: string;
      items: Array<{
        productId: string;
        quantity: number;
        variantId?: string | null;
        selectedOptionIds?: string[];
        note?: string;
      }>;
    },
  ) {
    return apiFetch<{ requestId: string; quote: StorefrontQuoteResponse }>(
      `/public/storefront/${encodeURIComponent(slug)}/quote`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  checkoutPublicStorefront(
    slug: string,
    payload: StorefrontCheckoutPayload,
    idempotencyKey?: string,
  ) {
    return apiFetch<{
      requestId: string;
      order: PersistedOrder;
      quote: StorefrontQuoteResponse;
      paymentMethod?: StorefrontPaymentMethod;
      trackingToken: string;
      trackingUrl: string;
      loyalty?: {
        customerName: string;
        loyaltyCardCode: string;
        pointsEarned: number;
        pendingPoints: number;
        pointsBalance: number;
      } | null;
    }>(`/public/storefront/${encodeURIComponent(slug)}/checkout`, {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    });
  },

  /** Guarda el carrito y devuelve la página de Mercado Pago del restaurante */
  payPublicStorefront(
    slug: string,
    payload: StorefrontCheckoutPayload,
    idempotencyKey: string,
  ): Promise<{ payment: { url: string; token: string } }> {
    return apiFetch(`/public/storefront/${encodeURIComponent(slug)}/pay`, {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(payload),
    });
  },

  getStorefrontPayment(token: string, paymentId?: string) {
    const query = paymentId ? `?payment_id=${encodeURIComponent(paymentId)}` : '';
    return apiFetch<{ payment: StorePaymentPublicState }>(
      `/public/storefront-payment/${encodeURIComponent(token)}${query}`,
    );
  },

  storeImageUrl(imageId: string) {
    return `${API_BASE}/public/store-image/${encodeURIComponent(imageId)}`;
  },

  getStoreDesign(branchId: string) {
    return apiFetch<{ storeDesign: StoreDesignOverview }>(storeDesignPath(branchId));
  },

  addStoreImage(branchId: string, kind: StoreImageKind, data: string) {
    return apiFetch<{ storeDesign: StoreDesignOverview }>(`${storeDesignPath(branchId)}/images`, {
      method: 'POST',
      body: JSON.stringify({ kind, data }),
    });
  },

  removeStoreImage(branchId: string, imageId: string) {
    return apiFetch<{ storeDesign: StoreDesignOverview }>(
      `${storeDesignPath(branchId)}/images/${encodeURIComponent(imageId)}`,
      { method: 'DELETE' },
    );
  },

  generateStoreDesign(branchId: string, brief: string) {
    return apiFetch<{ storeDesign: StoreDesignOverview }>(`${storeDesignPath(branchId)}/generate`, {
      method: 'POST',
      body: JSON.stringify({ brief }),
    });
  },

  publishStoreDesign(branchId: string, design: StoreDesign) {
    return apiFetch<{ storeDesign: StoreDesignOverview }>(storeDesignPath(branchId), {
      method: 'PUT',
      body: JSON.stringify({ design }),
    });
  },

  saveStoreContact(branchId: string, contact: StoreContact) {
    return apiFetch<{ storeDesign: StoreDesignOverview }>(`${storeDesignPath(branchId)}/contact`, {
      method: 'PUT',
      body: JSON.stringify(contact),
    });
  },

  restoreStoreDesign(branchId: string) {
    return apiFetch<{ storeDesign: StoreDesignOverview }>(`${storeDesignPath(branchId)}/restore`, {
      method: 'POST',
    });
  },

  getStorePayments() {
    return apiFetch<{ storePayments: StorePaymentsOverview }>('/store-payments');
  },

  connectStorePayments() {
    return apiFetch<{ url: string }>('/store-payments/connect', { method: 'POST' });
  },

  completeStorePayments(code: string, state: string) {
    return apiFetch<{ storePayments: StorePaymentsOverview }>('/store-payments/complete', {
      method: 'POST',
      body: JSON.stringify({ code, state }),
    });
  },

  disconnectStorePayments() {
    return apiFetch<{ storePayments: StorePaymentsOverview }>('/store-payments/disconnect', {
      method: 'POST',
    });
  },

  trackPublicOrder(trackingToken: string) {
    return apiFetch<{
      requestId: string;
      tracking: {
        folio: string;
        channel: string;
        elaborationStatus: string;
        paymentStatus: string;
        items: Array<{ name: string; quantity: number }>;
        driver: { name: string; status: string } | null;
        updatedAt: string;
        /** Un servidor anterior no manda lo siguiente */
        stage?: OrderStage;
        businessName?: string;
        createdAt?: string;
        estimatedAt?: string | null;
        deliveryPin?: string | null;
        totalCents?: number;
        readyBy?: string;
        readyAt?: string | null;
        dispatchedAt?: string | null;
        deliveredAt?: string | null;
        live?: LiveDelivery | null;
      };
    }>(`/public/track/${encodeURIComponent(trackingToken)}`);
  },

  getPublicQrMenu(token: string) {
    return apiFetch<{
      requestId: string;
      qr: TableQrSession;
      products: CatalogProduct[];
      restaurantName?: string;
      branchName?: string;
    }>(`/public/qr/${encodeURIComponent(token)}`);
  },

  placePublicQrOrder(
    token: string,
    items: Array<{ productId: string; quantity: number; note?: string }>,
    idempotencyKey?: string,
  ) {
    return apiFetch<{ requestId: string; qr: TableQrSession; order: PersistedOrder }>(
      `/public/qr/${encodeURIComponent(token)}/order`,
      {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        body: JSON.stringify({ items }),
      },
    );
  },

  requestBillFromQr(token: string) {
    return apiFetch<{ requestId: string; ok: boolean; tableNumber: number }>(
      `/public/qr/${encodeURIComponent(token)}/request-bill`,
      { method: 'POST' },
    );
  },

  getBranchCommerce(branchId: string) {
    return apiFetch<{
      requestId: string;
      branchId: string;
      config: StorefrontConfig | null;
      qrSessions: TableQrSession[];
      drivers: OwnDriverRecord[];
      assignments: DeliveryAssignmentRecord[];
      tables: DiningTable[];
      deliveryOrders: PersistedOrder[];
      adapters: Array<ExternalDeliveryConnectorState & { adapterMessage: string }>;
    }>(`/branches/${encodeURIComponent(branchId)}/commerce`);
  },

  rotateTableQr(branchId: string, tableId: string, ttlMinutes = 120) {
    return apiFetch<{ requestId: string; session: TableQrSession }>(
      `/branches/${encodeURIComponent(branchId)}/qr/sessions`,
      { method: 'POST', body: JSON.stringify({ tableId, ttlMinutes }) },
    );
  },

  createOwnDriver(
    branchId: string,
    payload: { name: string; phone: string; vehicle: string },
  ) {
    return apiFetch<{ requestId: string; driver: OwnDriverRecord }>(
      `/branches/${encodeURIComponent(branchId)}/commerce/drivers`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  assignDriver(branchId: string, payload: { orderId: string; driverId: string }) {
    return apiFetch<{ requestId: string; assignment: DeliveryAssignmentRecord }>(
      `/branches/${encodeURIComponent(branchId)}/commerce/assign`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  // Fase 12 · WhatsApp y Agentes de IA
  getBranchAiWhatsapp(branchId: string) {
    return apiFetch<{
      requestId: string;
      branchId: string;
      config: WhatsAppBotConfig;
      conversations: WhatsAppConversation[];
      metrics: AiUsageMetric[];
      account: AiAccountState;
      reception?: WhatsAppReceptionSetup | null;
      metaSignup?: MetaSignupOffer | null;
      ownerAssistant?: OwnerAssistantState | null;
    }>(`/branches/${encodeURIComponent(branchId)}/ai-whatsapp`);
  },

  getAiVoices(branchId: string) {
    return apiFetch<{ voices: AiVoiceOption[] }>(
      `/branches/${encodeURIComponent(branchId)}/ai-whatsapp/voices`,
    );
  },

  getCopilot(branchId: string) {
    return apiFetch<CopilotState>(`/branches/${encodeURIComponent(branchId)}/copilot`);
  },

  askCopilot(branchId: string, text: string) {
    return apiFetch<CopilotState>(`/branches/${encodeURIComponent(branchId)}/copilot/messages`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  },

  decideCopilot(branchId: string, proposalId: string, accept: boolean) {
    return apiFetch<CopilotState>(
      `/branches/${encodeURIComponent(branchId)}/copilot/proposals/${encodeURIComponent(proposalId)}`,
      { method: 'POST', body: JSON.stringify({ accept }) },
    );
  },

  clearCopilot(branchId: string) {
    return apiFetch<CopilotState>(`/branches/${encodeURIComponent(branchId)}/copilot`, {
      method: 'DELETE',
    });
  },

  updateAiProviderKey(branchId: string, provider: AiProviderId, key: string | null) {
    return apiFetch<{ requestId: string; account: AiAccountState }>(
      `/branches/${encodeURIComponent(branchId)}/ai-whatsapp/provider-key`,
      { method: 'PATCH', body: JSON.stringify({ provider, key }) },
    );
  },

  updateWhatsAppConfig(
    branchId: string,
    payload: {
      whatsappProvider?: WhatsAppProviderKind;
      llmProvider?: LlmProviderKind;
      phoneNumber?: string;
      rawSecret?: string;
      scheduleLabel?: string;
      personality?: string;
      monthlyBudgetCents?: number;
      dailyMessageLimit?: number;
      metaPhoneNumberId?: string;
      metaTemplateName?: string;
      metaTemplateLanguage?: string;
      metaAppSecret?: string;
      metaBusinessId?: string;
      autoReply?: boolean;
      knowledge?: string;
      voiceReplies?: boolean;
      voiceId?: string;
    },
  ) {
    return apiFetch<{ requestId: string; config: WhatsAppBotConfig }>(
      `/branches/${encodeURIComponent(branchId)}/ai-whatsapp/config`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
  },

  activateWhatsAppMeta(branchId: string) {
    return apiFetch<{ phone: string; name: string }>(
      `/branches/${encodeURIComponent(branchId)}/ai-whatsapp/meta/activate`,
      { method: 'POST' },
    );
  },

  connectWhatsAppMeta(
    branchId: string,
    payload: { code: string; wabaId: string; phoneNumberId?: string; coexistence: boolean },
  ) {
    return apiFetch<{ phone: string; pin: string | null }>(
      `/branches/${encodeURIComponent(branchId)}/ai-whatsapp/meta/connect`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  disconnectWhatsAppMeta(branchId: string) {
    return apiFetch<{ disconnected: boolean }>(
      `/branches/${encodeURIComponent(branchId)}/ai-whatsapp/meta/disconnect`,
      { method: 'POST' },
    );
  },

  createOwnerCode(branchId: string) {
    return apiFetch<OwnerAssistantState>(
      `/branches/${encodeURIComponent(branchId)}/ai-whatsapp/owner/code`,
      { method: 'POST' },
    );
  },

  updateOwnerAssistant(branchId: string, payload: UpdateOwnerAssistantInput) {
    return apiFetch<OwnerAssistantState>(
      `/branches/${encodeURIComponent(branchId)}/ai-whatsapp/owner`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
  },

  removeOwnerNumber(branchId: string) {
    return apiFetch<OwnerAssistantState>(
      `/branches/${encodeURIComponent(branchId)}/ai-whatsapp/owner/remove`,
      { method: 'POST' },
    );
  },

  ownerSummary(branchId: string, send: boolean) {
    return apiFetch<{ text: string; state: OwnerAssistantState }>(
      `/branches/${encodeURIComponent(branchId)}/ai-whatsapp/owner/summary`,
      { method: 'POST', body: JSON.stringify({ send }) },
    );
  },

  toggleWhatsAppBotPause(branchId: string, conversationId: string, paused: boolean) {
    return apiFetch<{ requestId: string; conversation: WhatsAppConversation }>(
      `/branches/${encodeURIComponent(branchId)}/ai-whatsapp/conversations/${encodeURIComponent(conversationId)}/pause`,
      { method: 'PATCH', body: JSON.stringify({ paused }) },
    );
  },

  sendWhatsAppHumanReply(branchId: string, conversationId: string, content: string) {
    return apiFetch<{ requestId: string; conversation: WhatsAppConversation }>(
      `/branches/${encodeURIComponent(branchId)}/ai-whatsapp/conversations/${encodeURIComponent(conversationId)}/human-reply`,
      { method: 'POST', body: JSON.stringify({ content }) },
    );
  },

  runSpecialistAgent(
    branchId: string,
    payload: {
      agentRole: Exclude<AiAgentRole, 'recepcion'>;
      prompt?: string;
      invoiceDocumentSample?: string;
    },
  ) {
    return apiFetch<{ requestId: string; result: SpecialistAgentResponse }>(
      `/branches/${encodeURIComponent(branchId)}/ai-whatsapp/agents/run`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  generateWhatsAppQr(branchId: string) {
    return apiFetch<{
      requestId: string;
      config: WhatsAppBotConfig;
      qrSession: WhatsAppQrSession;
    }>(`/branches/${encodeURIComponent(branchId)}/ai-whatsapp/qr/generate`, {
      method: 'POST',
    });
  },

  disconnectWhatsAppQr(branchId: string) {
    return apiFetch<{
      requestId: string;
      config: WhatsAppBotConfig;
      qrSession: WhatsAppQrSession;
    }>(`/branches/${encodeURIComponent(branchId)}/ai-whatsapp/qr/disconnect`, {
      method: 'POST',
    });
  },

  // ---------- Fase 13 · Pagos Mercado Pago (sandbox) y CFDI 4.0 ----------

  getPaymentsCfdiOverview(branchId: string) {
    return apiFetch<{
      requestId: string;
      paymentSimulatorEnabled?: boolean;
      merchantConfig: MerchantPaymentConfig;
      intents: MercadoPagoIntentRecord[];
      webhookLogs: MercadoPagoWebhookLog[];
      reconciliation: MercadoPagoReconciliationSummary;
      taxpayerConfig: CfdiTaxpayerConfig;
      restaurantInvoices: CfdiInvoiceRecord[];
      saasInvoices: CfdiInvoiceRecord[];
      globalPreview: GlobalCfdiPreview;
      orders: Array<{
        id: string;
        folio: string;
        status: string;
        paymentStatus: string;
        totalCents: number;
        paidCents: number;
        balanceCents: number;
        ticketToken: string;
        invoicedUuid: string | null;
      }>;
    }>(`/branches/${encodeURIComponent(branchId)}/payments-cfdi`);
  },

  updateMerchantPaymentConfig(
    branchId: string,
    payload: {
      mercadoPagoEnabled?: boolean;
      mercadoPagoPublicKey?: string;
      merchantAccountId?: string;
      accessToken?: string;
      webhookSecret?: string;
      enabledChannels?: MercadoPagoChannel[];
      stripeEnabled?: boolean;
      stripeMode?: 'test' | 'live';
      stripePublishableKey?: string;
      stripeSecretKey?: string;
      stripeWebhookSecret?: string;
      physicalTerminalEnabled?: boolean;
      terminalModel?: string;
      terminalContractRef?: string;
      terminalApiCompatible?: boolean;
    },
  ) {
    return apiFetch<{ requestId: string; merchantConfig: MerchantPaymentConfig }>(
      `/branches/${encodeURIComponent(branchId)}/payments-cfdi/merchant-config`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
  },

  createMercadoPagoIntent(
    branchId: string,
    payload: { orderId: string; channel: MercadoPagoChannel; amountCents?: number },
  ) {
    return apiFetch<{ requestId: string; intent: MercadoPagoIntentRecord }>(
      `/branches/${encodeURIComponent(branchId)}/payments-cfdi/mercadopago/intents`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  recordMercadoPagoBrowserReturn(
    branchId: string,
    intentId: string,
    status: 'success' | 'pending' | 'failure',
  ) {
    return apiFetch<{
      requestId: string;
      intent: MercadoPagoIntentRecord;
      settled: boolean;
      message: string;
    }>(
      `/branches/${encodeURIComponent(branchId)}/payments-cfdi/mercadopago/intents/${encodeURIComponent(intentId)}/browser-return`,
      { method: 'POST', body: JSON.stringify({ status }) },
    );
  },

  signSandboxMercadoPagoWebhook(
    branchId: string,
    payload: {
      eventId: string;
      eventType:
        | 'payment.updated'
        | 'payment.created'
        | 'chargeback.created'
        | 'refund.created';
      eventSequence: number;
      providerPaymentId: string;
      externalReference: string;
      merchantAccountId: string;
      currency: string;
      amountCents: number;
      providerStatus: MercadoPagoPaymentStatus;
      chargebackReason?: string;
    },
  ) {
    return apiFetch<{ requestId: string; signature: string }>(
      `/branches/${encodeURIComponent(branchId)}/payments-cfdi/mercadopago/sign-sandbox-webhook`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  sendMercadoPagoWebhook(
    branchId: string,
    payload: {
      eventId: string;
      eventType:
        | 'payment.updated'
        | 'payment.created'
        | 'chargeback.created'
        | 'refund.created';
      eventSequence: number;
      providerPaymentId: string;
      externalReference: string;
      merchantAccountId: string;
      currency: string;
      amountCents: number;
      providerStatus: MercadoPagoPaymentStatus;
      chargebackReason?: string;
    },
    signature: string,
  ) {
    return apiFetch<{
      requestId: string;
      accepted: boolean;
      outcome: MercadoPagoWebhookLog['outcome'];
      detail: string;
      intent: MercadoPagoIntentRecord | null;
      impactedCash: boolean;
    }>(`/webhooks/mercadopago/${encodeURIComponent(branchId)}`, {
      method: 'POST',
      headers: { 'x-signature': `v1=${signature}` },
      body: JSON.stringify(payload),
    });
  },

  refundMercadoPagoIntent(branchId: string, intentId: string, reason: string) {
    return apiFetch<{ requestId: string; intent: MercadoPagoIntentRecord }>(
      `/branches/${encodeURIComponent(branchId)}/payments-cfdi/mercadopago/intents/${encodeURIComponent(intentId)}/refund`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    );
  },

  updateCfdiTaxpayerConfig(
    branchId: string,
    payload: {
      pacProvider?: PacProviderKind;
      issuerRfc?: string;
      issuerLegalName?: string;
      issuerRegimenFiscal?: CfdiRegimenFiscal;
      issuerPostalCode?: string;
      csdCertificateSerial?: string;
      csdValidUntil?: string;
      csdKeySecret?: string;
      pacApiSecret?: string;
      selfInvoiceWindowHours?: number;
      fiscalValidationApproved?: boolean;
    },
  ) {
    return apiFetch<{ requestId: string; taxpayerConfig: CfdiTaxpayerConfig }>(
      `/branches/${encodeURIComponent(branchId)}/payments-cfdi/taxpayer-config`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
  },

  stampIndividualCfdi(
    branchId: string,
    payload: {
      orderId: string;
      recipientRfc: string;
      recipientName: string;
      recipientPostalCode: string;
      recipientRegimenFiscal: CfdiRegimenFiscal;
      usoCfdi: CfdiUso;
      paymentForm?: string;
      simulatePacTimeout?: boolean;
      pacRequestId?: string;
    },
  ) {
    return apiFetch<{
      requestId: string;
      invoice: CfdiInvoiceRecord;
      recoveredFromPacQuery: boolean;
      pacTimedOut: boolean;
    }>(`/branches/${encodeURIComponent(branchId)}/payments-cfdi/cfdi/individual`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  verifyPendingPacInvoice(branchId: string, invoiceId: string) {
    return apiFetch<{
      requestId: string;
      invoice: CfdiInvoiceRecord;
      recoveredFromPacQuery: boolean;
      pacTimedOut: boolean;
    }>(
      `/branches/${encodeURIComponent(branchId)}/payments-cfdi/cfdi/${encodeURIComponent(invoiceId)}/verify-pac`,
      { method: 'POST' },
    );
  },

  cancelCfdiInvoice(branchId: string, invoiceId: string, reason: CfdiCancellationReason) {
    return apiFetch<{ requestId: string; invoice: CfdiInvoiceRecord }>(
      `/branches/${encodeURIComponent(branchId)}/payments-cfdi/cfdi/${encodeURIComponent(invoiceId)}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    );
  },

  substituteCfdiInvoice(
    branchId: string,
    invoiceId: string,
    payload: {
      recipientRfc: string;
      recipientName: string;
      recipientPostalCode: string;
      recipientRegimenFiscal: CfdiRegimenFiscal;
      usoCfdi: CfdiUso;
    },
  ) {
    return apiFetch<{
      requestId: string;
      previous: CfdiInvoiceRecord;
      replacement: CfdiInvoiceRecord;
    }>(
      `/branches/${encodeURIComponent(branchId)}/payments-cfdi/cfdi/${encodeURIComponent(invoiceId)}/substitute`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  issueGlobalCfdi(branchId: string, periodicity: CfdiGlobalPeriodicity) {
    return apiFetch<{
      requestId: string;
      invoice: CfdiInvoiceRecord;
      excludedOrderIds: string[];
    }>(`/branches/${encodeURIComponent(branchId)}/payments-cfdi/cfdi/global`, {
      method: 'POST',
      body: JSON.stringify({ periodicity }),
    });
  },

  // ---------- Fase 14 · Suscripciones SaaS y Panel /plataforma ----------

  getPublicSaasPlans() {
    return apiFetch<{
      requestId: string;
      plans: SaasPlanVersion[];
      coupons: SaasCoupon[];
      policy: {
        activeShiftProtection: string;
        gracePeriodDays: number;
        readOnlyExportDaysAfterCancel: number;
        totalRetentionDaysBeforePurge: number;
        summary: string;
      };
      pricingNotice: string;
    }>('/public/saas/plans');
  },

  registerSelfServiceRestaurant(payload: {
    restaurantName: string;
    city: string;
    ownerName: string;
    ownerEmail: string;
    planCode: SaasPlanCode;
    branchCount?: number;
    couponCode?: string;
  }) {
    return apiFetch<{
      requestId: string;
      organizationId: string;
      branchId: string;
      ownerEmail: string;
      subscription: SaasSubscriptionRecord;
      loginHint: string;
    }>('/public/saas/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  openStripe(action: 'checkout' | 'portal' | 'connect' | 'direct' | 'discard') {
    return apiFetch<{ url: string }>('/saas/stripe/' + action, { method: 'POST' });
  },

  openMercadoPagoCheckout(payload: {
    planCode: SaasPlanCode;
    branchCount: number;
    couponCode: string | null;
    payerEmail: string;
  }) {
    return apiFetch<{ url: string }>('/saas/mercadopago/checkout', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  changeMercadoPagoPlan(payload: {
    planCode: SaasPlanCode;
    branchCount: number;
    couponCode: string | null;
  }) {
    return apiFetch<{ subscription: SaasSubscriptionRecord }>('/saas/mercadopago/change-plan', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  cancelMercadoPago() {
    return apiFetch<{ subscription: SaasSubscriptionRecord }>('/saas/mercadopago/cancel', {
      method: 'POST',
    });
  },

  syncMercadoPago() {
    return apiFetch<{ subscription: SaasSubscriptionRecord }>('/saas/mercadopago/sync', {
      method: 'POST',
    });
  },

  testPlatformMercadoPago(platformToken: string) {
    return apiFetch<{ ok: true; testAccount: boolean; detail: string }>(
      '/platform/mercadopago/test',
      { method: 'POST' },
      platformToken,
    );
  },

  mercadoPagoWebhookUrl: `${API_BASE}/webhooks/mercadopago-saas`,

  getTenantSubscription() {
    return apiFetch<{
      stripeSandbox: boolean;
      stripeSimulator: boolean;
      stripeLinked: boolean;
      stripeLocked: boolean;
      mercadoPagoAvailable: boolean;
      requestId: string;
      subscription: SaasSubscriptionRecord;
      usage: SaasUsageSummary;
      plans: SaasPlanVersion[];
      coupons: SaasCoupon[];
      events: SaasBillingEvent[];
      policy: {
        activeShiftProtection: string;
        gracePeriodDays: number;
        readOnlyExportDaysAfterCancel: number;
        totalRetentionDaysBeforePurge: number;
        summary: string;
      };
    }>('/saas/subscription');
  },

  changeTenantPlan(payload: {
    planCode: SaasPlanCode;
    branchCount?: number;
    couponCode?: string | null;
    remainingDaysInCycle?: number;
  }) {
    return apiFetch<{ requestId: string; subscription: SaasSubscriptionRecord }>(
      '/saas/subscription/change-plan',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  cancelTenantSubscription(immediate = false) {
    return apiFetch<{ requestId: string; subscription: SaasSubscriptionRecord }>(
      '/saas/subscription/cancel',
      { method: 'POST', body: JSON.stringify({ immediate }) },
    );
  },

  reactivateTenantSubscription() {
    return apiFetch<{ requestId: string; subscription: SaasSubscriptionRecord }>(
      '/saas/subscription/reactivate',
      { method: 'POST' },
    );
  },

  exportTenantSubscriptionData() {
    return apiFetch<{
      requestId: string;
      exportBundle: {
        exportedAt: string;
        counts: {
          branches: number;
          orders: number;
          customers: number;
          invoices: number;
        };
      };
    }>('/saas/subscription/export');
  },

  sendStripeTestWebhook(payload: {
    eventId: string;
    organizationId: string;
    type:
      | 'invoice.paid'
      | 'invoice.payment_failed'
      | 'subscription.trial_expired'
      | 'customer.subscription.deleted';
    amountCents?: number;
  }) {
    return apiFetch<{
      requestId: string;
      duplicateIgnored: boolean;
      subscription: SaasSubscriptionRecord;
      event: SaasBillingEvent | null;
      detail: string;
    }>('/webhooks/stripe-test', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  platformLogin(email: string, password: string) {
    return apiFetch<{
      requestId: string;
      challengeId: string;
      mfaRequired: true;
      hint: string;
    }>('/platform/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  platformVerifyMfa(challengeId: string, mfaCode: string) {
    return apiFetch<{
      requestId: string;
      platformToken: string;
      admin: { email: string; fullName: string; mfaVerified: true };
    }>('/platform/auth/verify-mfa', {
      method: 'POST',
      body: JSON.stringify({ challengeId, mfaCode }),
    });
  },

  getPlatformOverview(platformToken: string) {
    return apiFetch<{ requestId: string } & PlatformOverviewResponse>(
      '/platform/overview',
      undefined,
      platformToken,
    );
  },

  updatePlatformPlan(
    platformToken: string,
    planCode: SaasPlanCode,
    payload: {
      monthlyPricePerBranchCents?: number;
      trialDays?: number;
      published?: boolean;
      autoOverageEnabled?: boolean;
      aiRunsMonthly?: number;
      whatsappMessagesMonthly?: number;
      cfdiStampsMonthly?: number;
      modules?: SaasModuleKey[];
    },
  ) {
    return apiFetch<{ requestId: string; plan: SaasPlanVersion }>(
      `/platform/plans/${encodeURIComponent(planCode)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      platformToken,
    );
  },

  updatePlatformPaymentGateways(
    platformToken: string,
    payload: {
      stripeEnabled?: boolean;
      stripeMode?: 'test' | 'live';
      stripePublishableKey?: string;
      stripeSecretKey?: string;
      stripeWebhookSecret?: string;
      mercadoPagoEnabled?: boolean;
      mercadoPagoMode?: 'sandbox' | 'live';
      mercadoPagoPublicKey?: string;
      mercadoPagoAccessToken?: string;
      mercadoPagoWebhookSecret?: string;
      storePaymentsMode?: 'off' | 'test' | 'live';
      mercadoPagoAppId?: string;
      mercadoPagoClientSecret?: string;
    },
  ) {
    return apiFetch<{
      requestId: string;
      globalPaymentConfig: GlobalPaymentGatewayConfig;
    }>(
      '/platform/payment-gateways',
      { method: 'PATCH', body: JSON.stringify(payload) },
      platformToken,
    );
  },

  getPlatformMetaSignup(platformToken: string) {
    return apiFetch<MetaSignupPlatformState>('/platform/meta-signup', {}, platformToken);
  },

  updatePlatformMetaSignup(
    platformToken: string,
    payload: {
      mode: MetaSignupMode;
      appId: string;
      configId: string;
      pilotOrganizationId: string;
      appSecret?: string;
    },
  ) {
    return apiFetch<MetaSignupPlatformState>(
      '/platform/meta-signup',
      { method: 'PATCH', body: JSON.stringify(payload) },
      platformToken,
    );
  },

  getPlatformAi(platformToken: string) {
    return apiFetch<{ requestId: string; ai: AiPlatformState }>('/platform/ai', {}, platformToken);
  },

  updatePlatformAi(
    platformToken: string,
    payload: { provider?: AiProviderId; key?: string | null; model?: AiModelId },
  ) {
    return apiFetch<{ requestId: string; ai: AiPlatformState }>(
      '/platform/ai',
      { method: 'PATCH', body: JSON.stringify(payload) },
      platformToken,
    );
  },

  upsertPlatformModuleEntitlement(
    platformToken: string,
    payload: {
      organizationId: string;
      branchId?: string | null;
      moduleKey: SaasModuleKey;
      source: ModuleEntitlementSource;
      enabled: boolean;
      expiresAt?: string | null;
      monthlyAddonPriceCents?: number;
      consentRecorded?: boolean;
      reason?: string;
    },
  ) {
    return apiFetch<{
      requestId: string;
      entitlement: SaasModuleEntitlement;
      missingDependencies: SaasModuleKey[];
    }>(
      '/platform/module-entitlements',
      { method: 'POST', body: JSON.stringify(payload) },
      platformToken,
    );
  },

  deletePlatformModuleEntitlement(platformToken: string, entitlementId: string) {
    return apiFetch<{ requestId: string; deleted: boolean }>(
      `/platform/module-entitlements/${encodeURIComponent(entitlementId)}`,
      { method: 'DELETE' },
      platformToken,
    );
  },

  setPlatformTenantStatus(
    platformToken: string,
    organizationId: string,
    status: 'active' | 'past_due' | 'canceled',
    reason?: string,
  ) {
    return apiFetch<{ requestId: string; organizationId: string; status: string }>(
      `/platform/tenants/${encodeURIComponent(organizationId)}/status`,
      { method: 'POST', body: JSON.stringify({ status, reason }) },
      platformToken,
    );
  },

  deletePlatformTenant(platformToken: string, organizationId: string) {
    return apiFetch<{ requestId: string; deleted: true; organizationId: string; name: string }>(
      `/platform/tenants/${encodeURIComponent(organizationId)}`,
      { method: 'DELETE' },
      platformToken,
    );
  },

  // Fase 17B · Recursos Humanos (rh.base)
  getHrOverview(branchId: string) {
    return apiFetch<HrOverviewResponse>(
      `/branches/${encodeURIComponent(branchId)}/hr/overview`,
    );
  },

  createHrEmployer(
    branchId: string,
    payload: {
      legalName: string;
      rfc: string;
      imssRegistryNumber?: string;
      stateCode?: string;
      isnRatePercent?: number;
    },
  ) {
    return apiFetch<{ requestId: string; employer: HrEmployer }>(
      `/branches/${encodeURIComponent(branchId)}/hr/employers`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  createHrEmployee(
    branchId: string,
    payload: {
      employeeCode: string;
      fullName: string;
      email?: string;
      phone?: string;
      emergencyContactName?: string;
      emergencyContactRelationship?: string;
      emergencyContactPhone?: string;
      membershipId?: string | null;
      employerId?: string | null;
      department?: string;
      position?: string;
      contractType?: HrContractType;
      hireDate?: string;
      dailySalaryCents: number;
      payFrequency?: 'semanal' | 'quincenal' | 'mensual';
      curp?: string;
      rfc?: string;
      nss?: string;
      bankName?: string;
      bankClabe?: string;
    },
  ) {
    return apiFetch<{ requestId: string; employee: HrEmployeeView }>(
      `/branches/${encodeURIComponent(branchId)}/hr/employees`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  addHrSalaryChange(
    branchId: string,
    employmentId: string,
    payload: {
      dailySalaryCents: number;
      payFrequency?: 'semanal' | 'quincenal' | 'mensual';
      effectiveDate?: string;
      reason: string;
    },
  ) {
    return apiFetch<{
      requestId: string;
      entry: HrSalaryHistoryEntry;
      employment: HrEmployment;
    }>(
      `/branches/${encodeURIComponent(branchId)}/hr/employees/${encodeURIComponent(employmentId)}/salary`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  terminateOrRehireHrEmployee(
    branchId: string,
    employmentId: string,
    payload: {
      action: 'baja' | 'reingreso';
      effectiveDate?: string;
      reason: string;
      newDailySalaryCents?: number;
    },
  ) {
    return apiFetch<{ requestId: string; employment: HrEmployment }>(
      `/branches/${encodeURIComponent(branchId)}/hr/employees/${encodeURIComponent(employmentId)}/status`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  uploadHrDocument(
    branchId: string,
    employmentId: string,
    payload: {
      kind: HrDocumentKind;
      title: string;
      fileName: string;
      mimeType?: string;
      externalUrl?: string | null;
      fileDataUrl?: string | null;
      fileSizeBytes?: number | null;
      expiresAt?: string | null;
    },
  ) {
    return apiFetch<{ requestId: string; document: HrEmployeeDocument }>(
      `/branches/${encodeURIComponent(branchId)}/hr/employees/${encodeURIComponent(employmentId)}/documents`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  issueHrDocumentLink(branchId: string, documentId: string) {
    return apiFetch<{
      requestId: string;
      temporaryToken: string;
      expiresAt: string;
      document: HrEmployeeDocument;
    }>(
      `/branches/${encodeURIComponent(branchId)}/hr/documents/${encodeURIComponent(documentId)}/temporary-link`,
      { method: 'POST' },
    );
  },

  deleteHrDocument(branchId: string, documentId: string) {
    return apiFetch<{ requestId: string; deleted: true; documentId: string }>(
      `/branches/${encodeURIComponent(branchId)}/hr/documents/${encodeURIComponent(documentId)}`,
      { method: 'DELETE' },
    );
  },

  // Fase 18 · Reloj Checador y Asistencia
  getAttendanceOverview(branchId: string, date?: string) {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    return apiFetch<AttendanceOverviewResponse>(
      `/branches/${encodeURIComponent(branchId)}/attendance/overview${qs}`,
    );
  },

  registerKioskDevice(
    branchId: string,
    payload: {
      name: string;
      offlineAllowed?: boolean;
      offlineValidityHours?: number;
      geoRequired?: boolean;
      geoMaxAccuracyMeters?: number;
    },
  ) {
    return apiFetch<{ requestId: string; device: HrKioskDevice }>(
      `/branches/${encodeURIComponent(branchId)}/attendance/devices`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  setEmployeeAttendancePin(branchId: string, employmentId: string, pin: string) {
    return apiFetch<{ requestId: string; credential: HrEmployeeCredential }>(
      `/branches/${encodeURIComponent(branchId)}/attendance/employees/${encodeURIComponent(employmentId)}/pin`,
      { method: 'POST', body: JSON.stringify({ pin }) },
    );
  },

  createAttendanceAdjustment(
    branchId: string,
    payload: {
      originalEventId: string;
      correctedTimestampUtc: string;
      reason: string;
      requestedBy: string;
    },
  ) {
    return apiFetch<{ requestId: string; adjustment: HrAttendanceAdjustment }>(
      `/branches/${encodeURIComponent(branchId)}/attendance/adjustments`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  getKioskAttendanceStatus(deviceToken: string) {
    return apiFetch<{
      requestId: string;
      deviceId: string;
      deviceName: string;
      organizationName: string;
      branchId: string;
      branchName: string;
      timezone: string;
      offlineAllowed: boolean;
      geoRequired: boolean;
      serverTimestampUtc: string;
    }>('/kiosk/attendance/status', {
      headers: { 'x-kiosk-device-token': deviceToken },
    });
  },

  issueKioskQrChallenge(deviceToken: string) {
    return apiFetch<{ requestId: string; challenge: HrQrChallenge }>(
      '/kiosk/attendance/qr-challenge',
      {
        method: 'POST',
        headers: { 'x-kiosk-device-token': deviceToken },
        body: JSON.stringify({ ttlSeconds: 30 }),
      },
    );
  },

  clockByKioskPin(
    deviceToken: string,
    payload: {
      employeeCode?: string;
      badgeQrToken?: string;
      pin: string;
      kind: AttendanceEventKind;
      clientEventId?: string;
    },
  ) {
    return apiFetch<{
      requestId: string;
      event: HrAttendanceEvent;
      duplicateIgnored: boolean;
      summary: EmployeeDailyAttendanceSummary;
    }>('/kiosk/attendance/clock', {
      method: 'POST',
      headers: { 'x-kiosk-device-token': deviceToken },
      body: JSON.stringify(payload),
    });
  },

  syncKioskOfflineQueue(
    deviceToken: string,
    events: Array<{
      employeeCode: string;
      pin: string;
      kind: AttendanceEventKind;
      clientEventId: string;
      offlineCapturedAt: string;
      offlineSequence: number;
    }>,
  ) {
    return apiFetch<{
      requestId: string;
      synced: number;
      deduplicated: number;
      flagged: number;
      rejected: Array<{ clientEventId: string; reason: string }>;
    }>('/kiosk/attendance/sync-offline', {
      method: 'POST',
      headers: { 'x-kiosk-device-token': deviceToken },
      body: JSON.stringify({ events }),
    });
  },

  // Fase 28A · Recetas → Costeo y Rentabilidad
  getCostingOverview(
    branchId: string,
    params?: { periodMonth?: string; channel?: CostingChannel },
  ) {
    const qs = new URLSearchParams();
    if (params?.periodMonth) qs.set('periodMonth', params.periodMonth);
    if (params?.channel) qs.set('channel', params.channel);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<CostingOverviewResponse>(
      `/branches/${encodeURIComponent(branchId)}/costing/overview${suffix}`,
    );
  },

  saveCostingBudget(
    branchId: string,
    payload: {
      periodMonth: string;
      channel: CostingChannel;
      channelCommissionRateDecimal?: number;
      openDaysPerMonth?: number;
      dailyUnitsLow?: number;
      dailyUnitsBase?: number;
      dailyUnitsHigh?: number;
      allocationMethod?: CostingAllocationMethod;
      semaphoreLowMarginPct?: number;
      semaphoreHealthyMarginPct?: number;
      overheadItems?: CostingOverheadItem[];
      recipes?: CostingRecipeInput[];
    },
  ) {
    return apiFetch<CostingOverviewResponse>(
      `/branches/${encodeURIComponent(branchId)}/costing/budget`,
      { method: 'PUT', body: JSON.stringify(payload) },
    );
  },

  // Fase 19 · Horarios laborales
  getHrSchedulesOverview(branchId: string) {
    return apiFetch<HrSchedulesOverviewResponse>(
      `/branches/${encodeURIComponent(branchId)}/hr/schedules/overview`,
    );
  },

  createHrSchedule(
    branchId: string,
    payload: { weekStartDate: string; label?: string; minCoveragePerShift?: number },
  ) {
    return apiFetch<{ requestId: string; schedule: HrWorkSchedule }>(
      `/branches/${encodeURIComponent(branchId)}/hr/schedules`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  addHrShiftAssignment(
    branchId: string,
    payload: {
      scheduleId: string;
      employmentId: string;
      date: string;
      shiftKind: HrShiftKind;
      startTime: string;
      endTime: string;
      breakMinutes?: number;
      zone?: string;
    },
  ) {
    return apiFetch<{ requestId: string; assignment: HrShiftAssignment }>(
      `/branches/${encodeURIComponent(branchId)}/hr/schedules/assignments`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  publishHrSchedule(branchId: string, scheduleId: string) {
    return apiFetch<{ requestId: string; schedule: HrWorkSchedule }>(
      `/branches/${encodeURIComponent(branchId)}/hr/schedules/${encodeURIComponent(scheduleId)}/publish`,
      { method: 'POST' },
    );
  },

  decideHrShiftSwap(
    branchId: string,
    swapId: string,
    decision: 'aprobado' | 'rechazado',
  ) {
    return apiFetch<{
      requestId: string;
      swap: HrShiftSwapRequest;
      assignment: HrShiftAssignment;
    }>(
      `/branches/${encodeURIComponent(branchId)}/hr/schedules/swaps/${encodeURIComponent(swapId)}/decide`,
      { method: 'POST', body: JSON.stringify({ decision }) },
    );
  },

  // Fase 20 · Incidencias y Vacaciones
  getHrIncidentsOverview(branchId: string) {
    return apiFetch<HrIncidentsOverviewResponse>(
      `/branches/${encodeURIComponent(branchId)}/hr/incidents/overview`,
    );
  },

  createHrIncident(
    branchId: string,
    payload: {
      employmentId: string;
      kind: HrIncidentKind;
      date: string;
      hoursOrUnits?: number;
      notes?: string;
    },
  ) {
    return apiFetch<{ requestId: string; incident: HrIncidentRecord }>(
      `/branches/${encodeURIComponent(branchId)}/hr/incidents`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  decideHrIncident(
    branchId: string,
    incidentId: string,
    decision: 'aprobado' | 'rechazado',
  ) {
    return apiFetch<{ requestId: string; incident: HrIncidentRecord }>(
      `/branches/${encodeURIComponent(branchId)}/hr/incidents/${encodeURIComponent(incidentId)}/decide`,
      { method: 'POST', body: JSON.stringify({ decision }) },
    );
  },

  requestHrVacation(
    branchId: string,
    payload: {
      employmentId: string;
      startDate: string;
      endDate: string;
      reason?: string;
    },
  ) {
    return apiFetch<{
      requestId: string;
      leave: HrLeaveRequest;
      balance: HrVacationBalance;
    }>(`/branches/${encodeURIComponent(branchId)}/hr/vacations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  decideOrCancelHrVacation(
    branchId: string,
    leaveId: string,
    action: 'aprobado' | 'rechazado' | 'cancelado',
  ) {
    return apiFetch<{
      requestId: string;
      leave: HrLeaveRequest;
      balance: HrVacationBalance;
    }>(
      `/branches/${encodeURIComponent(branchId)}/hr/vacations/${encodeURIComponent(leaveId)}/action`,
      { method: 'POST', body: JSON.stringify({ action }) },
    );
  },

  // Fase 21A / 21B / 21C · Prenómina, Propinas, Nómina MX y CFDI 1.2
  getHrPayrollOverview(branchId: string) {
    return apiFetch<HrPayrollOverviewResponse>(
      `/branches/${encodeURIComponent(branchId)}/hr/payroll/overview`,
    );
  },

  createTipPool(
    branchId: string,
    payload: {
      periodLabel: string;
      policyName: string;
      poolTotalCents: number;
      participants: Array<{ employmentId: string; weight: number }>;
    },
  ) {
    return apiFetch<{ requestId: string; tipPool: HrTipPoolRecord }>(
      `/branches/${encodeURIComponent(branchId)}/hr/payroll/tip-pools`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  deliverTipPool(branchId: string, tipPoolId: string) {
    return apiFetch<{ requestId: string; tipPool: HrTipPoolRecord }>(
      `/branches/${encodeURIComponent(branchId)}/hr/payroll/tip-pools/${encodeURIComponent(tipPoolId)}/deliver`,
      { method: 'POST' },
    );
  },

  createLoanAdvance(
    branchId: string,
    payload: {
      employmentId: string;
      kind: 'anticipo' | 'prestamo';
      amountCents: number;
      installmentCents?: number;
      reason: string;
    },
  ) {
    return apiFetch<{ requestId: string; loan: HrLoanAdvanceRecord }>(
      `/branches/${encodeURIComponent(branchId)}/hr/payroll/loans`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  createPayrollPeriod(
    branchId: string,
    payload: {
      employerId?: string | null;
      payrollType: HrPayrollType;
      frequency: HrPayrollFrequency;
      startDate: string;
      endDate: string;
    },
  ) {
    return apiFetch<{
      requestId: string;
      period: HrPayrollPeriod;
      receipts: HrPayrollReceipt[];
    }>(`/branches/${encodeURIComponent(branchId)}/hr/payroll/periods`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  authorizePayrollPeriod(branchId: string, periodId: string) {
    return apiFetch<{ requestId: string; period: HrPayrollPeriod }>(
      `/branches/${encodeURIComponent(branchId)}/hr/payroll/periods/${encodeURIComponent(periodId)}/authorize`,
      { method: 'POST' },
    );
  },

  stampPayrollReceiptSandbox(branchId: string, receiptId: string) {
    return apiFetch<{
      requestId: string;
      cfdi: HrPayrollCfdiRecord;
      queriedExistingOnTimeout: boolean;
    }>(
      `/branches/${encodeURIComponent(branchId)}/hr/payroll/receipts/${encodeURIComponent(receiptId)}/stamp-sandbox`,
      { method: 'POST', body: JSON.stringify({}) },
    );
  },

  reconcilePayrollToFinance(branchId: string, periodId: string) {
    return apiFetch<{
      requestId: string;
      period: HrPayrollPeriod;
      alreadyReconciled: boolean;
      dispersionCsv: string;
      suaSummaryText: string;
    }>(
      `/branches/${encodeURIComponent(branchId)}/hr/payroll/periods/${encodeURIComponent(periodId)}/reconcile-finance`,
      { method: 'POST' },
    );
  },

  grantPlatformSupportAccess(
    platformToken: string,
    payload: { organizationId: string; reason: string; durationMinutes?: number },
  ) {
    return apiFetch<{ requestId: string; grant: PlatformSupportAccessGrant }>(
      '/platform/support-access',
      { method: 'POST', body: JSON.stringify(payload) },
      platformToken,
    );
  },

  revokePlatformSupportAccess(platformToken: string, grantId: string) {
    return apiFetch<{ requestId: string; grant: PlatformSupportAccessGrant }>(
      `/platform/support-access/${encodeURIComponent(grantId)}/revoke`,
      { method: 'POST' },
      platformToken,
    );
  },

  // ---------- Respaldos del servidor (dueño de la plataforma) ----------

  getBackups(platformToken: string) {
    return apiFetch<{ backups: BackupFile[] }>('/platform/backups', {}, platformToken);
  },

  createBackup(platformToken: string) {
    return apiFetch<{ backup: BackupFile }>('/platform/backups', { method: 'POST' }, platformToken);
  },

  async downloadBackup(platformToken: string, name: string): Promise<Blob> {
    const res = await fetch(`${API_BASE}/platform/backups/${encodeURIComponent(name)}`, {
      headers: { Authorization: `Bearer ${platformToken}` },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error('No se pudo descargar el respaldo. Vuelve a entrar a la plataforma.');
    return res.blob();
  },

  // ---------- Fase 22 · Portal del Empleado PWA ----------

  portalEmployeeLogin(payload: {
    organizationSlugOrId: string;
    branchId?: string;
    employeeCode: string;
    pin: string;
    deviceId: string;
    deviceName?: string;
    deviceKind?: PortalDeviceKind;
  }) {
    return apiFetch<{
      requestId: string;
      portalToken: string;
      sessionId: string;
      deviceKind: PortalDeviceKind;
      isSharedTablet: boolean;
    }>('/portal-empleado/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  portalEmployeeLogout(portalToken: string) {
    return apiFetch<{ requestId: string; revoked: boolean }>('/portal-empleado/logout', {
      method: 'POST',
      headers: { 'x-portal-token': portalToken },
    });
  },

  portalGetDashboard(portalToken: string) {
    return apiFetch<{ requestId: string } & PortalDashboardResponse>('/portal-empleado/me', {
      headers: { 'x-portal-token': portalToken },
    });
  },

  portalRequestStepUp(portalToken: string, channel: 'email' | 'sms' = 'email') {
    return apiFetch<{
      requestId: string;
      challengeId: string;
      channel: 'email' | 'sms';
      maskedDestination: string;
      expiresAt: string;
      sandboxCodePreview?: string;
    }>('/portal-empleado/step-up/request', {
      method: 'POST',
      headers: { 'x-portal-token': portalToken },
      body: JSON.stringify({ channel }),
    });
  },

  issueHrStepUpCode(branchId: string, challengeId: string) {
    return apiFetch<{ code: string; employeeName: string; expiresAt: string }>(
      `/branches/${encodeURIComponent(branchId)}/hr/portal/step-up/${encodeURIComponent(challengeId)}/code`,
      { method: 'POST' },
    );
  },

  portalVerifyStepUp(portalToken: string, challengeId: string, code: string) {
    return apiFetch<{ requestId: string; verified: boolean; elevatedUntil: string }>(
      '/portal-empleado/step-up/verify',
      {
        method: 'POST',
        headers: { 'x-portal-token': portalToken },
        body: JSON.stringify({ challengeId, code }),
      },
    );
  },

  portalGetSensitiveProfile(portalToken: string) {
    return apiFetch<{ requestId: string; profile: PortalSensitiveProfile }>(
      '/portal-empleado/sensitive-profile',
      { headers: { 'x-portal-token': portalToken } },
    );
  },

  portalUpdateSensitiveProfile(
    portalToken: string,
    payload: { bankName?: string; bankClabe?: string; rfc?: string; phone?: string; email?: string },
  ) {
    return apiFetch<{ requestId: string; profile: PortalSensitiveProfile }>(
      '/portal-empleado/sensitive-profile',
      {
        method: 'POST',
        headers: { 'x-portal-token': portalToken },
        body: JSON.stringify(payload),
      },
    );
  },

  portalDownloadReceipt(portalToken: string, receiptId: string) {
    return apiFetch<{
      requestId: string;
      receipt: HrPayrollReceipt;
      periodLabel: string;
      xmlPreview: string | null;
      downloadedAt: string;
    }>(`/portal-empleado/receipts/${encodeURIComponent(receiptId)}/download`, {
      headers: { 'x-portal-token': portalToken },
    });
  },

  portalDownloadDocument(portalToken: string, documentId: string) {
    return apiFetch<{
      requestId: string;
      document: HrEmployeeDocument;
      downloadUrl: string;
      downloadedAt: string;
    }>(`/portal-empleado/documents/${encodeURIComponent(documentId)}/download`, {
      headers: { 'x-portal-token': portalToken },
    });
  },

  portalGetOffboardingDelivery(deliveryToken: string) {
    return apiFetch<{
      requestId: string;
      delivery: {
        id: string;
        employeeCode: string;
        employeeName: string;
        reason: string;
        status: string;
        expiresAt: string;
        authorizedBy: string;
      };
      receipts: Array<{
        id: string;
        periodId: string;
        netPayCents: number;
        cfdiUuid: string | null;
        status: string;
      }>;
      documents: Array<{ id: string; kind: string; title: string; fileName: string }>;
    }>(`/portal-empleado/offboarding-delivery/${encodeURIComponent(deliveryToken)}`);
  },

  portalDownloadOffboardingReceipt(deliveryToken: string, receiptId: string) {
    return apiFetch<{
      requestId: string;
      receipt: HrPayrollReceipt;
      downloadedAt: string;
    }>(
      `/portal-empleado/offboarding-delivery/${encodeURIComponent(deliveryToken)}/receipts/${encodeURIComponent(receiptId)}`,
    );
  },

  portalCreateLeaveRequest(
    portalToken: string,
    payload: {
      kind: 'vacaciones' | 'permiso_con_goce' | 'permiso_sin_goce';
      startDate: string;
      endDate: string;
      reason: string;
    },
  ) {
    return apiFetch<{ requestId: string; request: HrLeaveRequest }>(
      '/portal-empleado/leave-requests',
      {
        method: 'POST',
        headers: { 'x-portal-token': portalToken },
        body: JSON.stringify(payload),
      },
    );
  },

  portalCreateCorrection(
    portalToken: string,
    payload: {
      attendanceEventId?: string | null;
      workDate: string;
      requestedTime: string;
      kind: 'entrada' | 'salida' | 'inicio_descanso' | 'fin_descanso';
      reason: string;
    },
  ) {
    return apiFetch<{ requestId: string; correction: HrPortalCorrectionRequest }>(
      '/portal-empleado/corrections',
      {
        method: 'POST',
        headers: { 'x-portal-token': portalToken },
        body: JSON.stringify(payload),
      },
    );
  },

  portalMarkAnnouncementRead(portalToken: string, announcementId: string) {
    return apiFetch<{ requestId: string; announcement: HrPortalAnnouncement }>(
      `/portal-empleado/announcements/${encodeURIComponent(announcementId)}/read`,
      {
        method: 'POST',
        headers: { 'x-portal-token': portalToken },
      },
    );
  },

  portalCompleteCourse(portalToken: string, courseId: string) {
    return apiFetch<{ requestId: string; course: HrPortalCourseAssignment }>(
      `/portal-empleado/courses/${encodeURIComponent(courseId)}/complete`,
      {
        method: 'POST',
        headers: { 'x-portal-token': portalToken },
      },
    );
  },

  getHrPortalAdminOverview(branchId: string) {
    return apiFetch<{ requestId: string } & PortalAdminOverviewResponse>(
      `/branches/${encodeURIComponent(branchId)}/hr/portal/admin`,
    );
  },

  createHrPortalAnnouncement(
    branchId: string,
    payload: { title: string; body: string; priority?: 'normal' | 'importante'; allBranches?: boolean },
  ) {
    return apiFetch<{ requestId: string; announcement: HrPortalAnnouncement }>(
      `/branches/${encodeURIComponent(branchId)}/hr/portal/announcements`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  createHrPortalObjective(
    branchId: string,
    payload: {
      employmentId: string;
      title: string;
      targetLabel: string;
      progressPercent?: number;
      dueDate: string;
    },
  ) {
    return apiFetch<{ requestId: string; objective: HrPortalObjective }>(
      `/branches/${encodeURIComponent(branchId)}/hr/portal/objectives`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  assignHrPortalCourse(
    branchId: string,
    payload: { employmentId: string; title: string; category?: string; durationMinutes?: number },
  ) {
    return apiFetch<{ requestId: string; course: HrPortalCourseAssignment }>(
      `/branches/${encodeURIComponent(branchId)}/hr/portal/courses`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  reviewHrPortalCorrection(
    branchId: string,
    correctionId: string,
    decision: 'aprobada' | 'rechazada',
    note?: string,
  ) {
    return apiFetch<{ requestId: string; correction: HrPortalCorrectionRequest }>(
      `/branches/${encodeURIComponent(branchId)}/hr/portal/corrections/${encodeURIComponent(correctionId)}/review`,
      { method: 'POST', body: JSON.stringify({ decision, note }) },
    );
  },

  // ---------- Fases 51 y 52 · Equipos y Mantenimiento ----------

  getEquipmentOverview(branchId: string) {
    return apiFetch<EquipmentOverviewResponse>(
      `/branches/${encodeURIComponent(branchId)}/equipment/overview`,
    );
  },

  createEquipment(
    branchId: string,
    payload: {
      code: string;
      serialNumber: string;
      name: string;
      category?: EquipmentCategory;
      brand?: string;
      model?: string;
      location: string;
      responsibleName?: string;
      supplierName?: string;
      ownership?: EquipmentOwnership;
      purchaseDate?: string | null;
      purchaseCostCents?: number;
      warrantyUntil?: string | null;
      criticality?: EquipmentCriticality;
    },
  ) {
    return apiFetch<{ requestId: string; equipment: EquipmentAsset }>(
      `/branches/${encodeURIComponent(branchId)}/equipment`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  rotateOrRevokeEquipmentQr(
    branchId: string,
    equipmentId: string,
    action: 'revoke' | 'rotate',
  ) {
    return apiFetch<{ requestId: string; equipment: EquipmentAsset }>(
      `/branches/${encodeURIComponent(branchId)}/equipment/${encodeURIComponent(equipmentId)}/qr`,
      { method: 'POST', body: JSON.stringify({ action }) },
    );
  },

  createMaintenancePlan(
    branchId: string,
    payload: {
      equipmentId: string;
      title: string;
      triggerKind?: 'dias' | 'horas' | 'ciclos';
      intervalValue: number;
      nextDueDate: string;
      defaultTechnician?: string;
    },
  ) {
    return apiFetch<{ requestId: string; plan: MaintenancePlan }>(
      `/branches/${encodeURIComponent(branchId)}/equipment/plans`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  runMaintenanceScheduler(branchId: string, asOfDate?: string) {
    return apiFetch<{
      requestId: string;
      createdOrders: MaintenanceOrder[];
      skippedDuplicates: number;
    }>(`/branches/${encodeURIComponent(branchId)}/equipment/plans/run-scheduler`, {
      method: 'POST',
      body: JSON.stringify({ asOfDate }),
    });
  },

  createMaintenanceOrder(
    branchId: string,
    payload: {
      equipmentId: string;
      kind?: MaintenanceOrderKind;
      priority?: MaintenanceOrderPriority;
      title: string;
      diagnosis?: string;
      assignedTechnician?: string;
      downtimeStartedAt?: string | null;
      downtimeEndedAt?: string | null;
      laborCostCents?: number;
      externalServiceCostCents?: number;
      parts?: Array<{ description: string; quantity: number; unitCostCents: number }>;
    },
  ) {
    return apiFetch<{ requestId: string; order: MaintenanceOrder }>(
      `/branches/${encodeURIComponent(branchId)}/equipment/orders`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  updateMaintenanceOrder(
    branchId: string,
    orderId: string,
    payload: {
      status?: MaintenanceOrderStatus;
      reconciledInvoiceFolio?: string | null;
      reconciledInvoiceAmountCents?: number | null;
      returnEquipmentToService?: boolean;
      approveCapitalization?: boolean;
    },
  ) {
    return apiFetch<{ requestId: string; order: MaintenanceOrder; equipmentStatus: string }>(
      `/branches/${encodeURIComponent(branchId)}/equipment/orders/${encodeURIComponent(orderId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
  },

  // ---------- Fase 37A · Facturama Multiemisor y CSD ----------

  getFiscalEntitiesOverview() {
    return apiFetch<FiscalEntityOverviewResponse>('/fiscal/entities');
  },

  upsertFiscalEntity(payload: {
    rfc: string;
    legalName: string;
    regimenFiscal: '601' | '605' | '612' | '616' | '621' | '626';
    fiscalPostalCode: string;
    defaultSeries?: string;
    notificationEmail?: string;
  }) {
    return apiFetch<{ requestId: string; entity: FiscalEntityCsdRecord }>('/fiscal/entities', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  uploadFacturamaCsdSandbox(
    entityId: string,
    payload: {
      cerBase64: string;
      cerFileName?: string;
      keyBase64: string;
      keyFileName?: string;
      csdPassword: string;
      simulatedCsdRfc?: string;
      simulatedValidUntil?: string;
    },
  ) {
    return apiFetch<{ requestId: string } & FacturamaCsdUploadResponse>(
      `/fiscal/entities/${encodeURIComponent(entityId)}/csd-sandbox`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  // ---------- Fase 34 · Motor Contable, Catálogo y Apertura CSV ----------

  getAccountingOverview(entityId?: string) {
    const qs = entityId ? `?entityId=${encodeURIComponent(entityId)}` : '';
    return apiFetch<AccountingOverviewResponse>(`/accounting/overview${qs}`);
  },

  createAccountingAccount(payload: {
    entityId: string;
    code: string;
    name: string;
    parentCode?: string | null;
    type: AccountType;
    nature: AccountNature;
    isPostable?: boolean;
    satGroupCode?: string;
  }) {
    return apiFetch<{ requestId: string; account: AccountingAccount }>('/accounting/accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  toggleAccountingAccount(accountId: string, active: boolean) {
    return apiFetch<{ requestId: string; account: AccountingAccount }>(
      `/accounting/accounts/${encodeURIComponent(accountId)}/active`,
      { method: 'PATCH', body: JSON.stringify({ active }) },
    );
  },

  setAccountingPeriodStatus(periodId: string, status: 'abierto' | 'cerrado') {
    return apiFetch<{ requestId: string; period: AccountingPeriod }>(
      `/accounting/periods/${encodeURIComponent(periodId)}/status`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
    );
  },

  validateOpeningBalance(payload: {
    entityId: string;
    cutoffDate: string;
    csvText: string;
  }) {
    return apiFetch<{ requestId: string } & OpeningBalanceValidationResult>(
      '/accounting/opening-balance/validate',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  commitOpeningBalance(payload: {
    entityId: string;
    cutoffDate: string;
    csvText: string;
  }) {
    return apiFetch<{
      requestId: string;
      batch: OpeningBalanceBatch;
      canPublishFullStatements: true;
    }>('/accounting/opening-balance/commit', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // ---------- Fase 35 · Pólizas manuales y automáticas ----------

  getAccountingJournals(entityId?: string) {
    const qs = entityId ? `?entityId=${encodeURIComponent(entityId)}` : '';
    return apiFetch<AccountingJournalsOverviewResponse>(`/accounting/journals${qs}`);
  },

  createJournalEntry(payload: {
    entityId?: string;
    entryDate: string;
    type: JournalEntryType;
    concept: string;
    autoPost?: boolean;
    lines: Array<{
      accountCode: string;
      description?: string;
      debitCents: number;
      creditCents: number;
    }>;
  }) {
    return apiFetch<{ requestId: string; entry: JournalEntry; deduplicated: boolean }>(
      '/accounting/journals',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  postJournalEntry(entryId: string) {
    return apiFetch<{ requestId: string; entry: JournalEntry }>(
      `/accounting/journals/${encodeURIComponent(entryId)}/post`,
      { method: 'POST' },
    );
  },

  deleteDraftJournalEntry(entryId: string) {
    return apiFetch<{ requestId: string; deletedId: string; folio: string }>(
      `/accounting/journals/${encodeURIComponent(entryId)}`,
      { method: 'DELETE' },
    );
  },

  reverseJournalEntry(entryId: string, reason: string) {
    return apiFetch<{ requestId: string; original: JournalEntry; reversal: JournalEntry }>(
      `/accounting/journals/${encodeURIComponent(entryId)}/reverse`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    );
  },

  processAccountingEvent(payload: {
    entityId?: string;
    event: string;
    eventDate: string;
    originRef: string;
    amountCents: number;
    ivaRateDecimal?: number;
    tipCents?: number;
    isPartialRefund?: boolean;
    cfdiUuid?: string | null;
    description?: string;
  }) {
    return apiFetch<{
      requestId: string;
      status: 'posted' | 'deduplicated' | 'evidence_attached' | 'exception';
      entry?: JournalEntry;
      exception?: AccountingRuleException;
    }>('/accounting/events', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // ---------- Fase 36 · Libro diario, mayor y auxiliares ----------

  getAccountingBooks(params: {
    entityId?: string;
    dateFrom?: string;
    dateTo?: string;
    folio?: string;
    accountCode?: string;
    cfdiUuid?: string;
  } = {}) {
    const sp = new URLSearchParams();
    if (params.entityId) sp.set('entityId', params.entityId);
    if (params.dateFrom) sp.set('dateFrom', params.dateFrom);
    if (params.dateTo) sp.set('dateTo', params.dateTo);
    if (params.folio) sp.set('folio', params.folio);
    if (params.accountCode) sp.set('accountCode', params.accountCode);
    if (params.cfdiUuid) sp.set('cfdiUuid', params.cfdiUuid);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return apiFetch<AccountingBooksResponse>(`/accounting/books${qs}`);
  },

  exportAccountingBooksCsv(params: {
    entityId?: string;
    accountCode?: string;
  } = {}) {
    const sp = new URLSearchParams();
    if (params.entityId) sp.set('entityId', params.entityId);
    if (params.accountCode) sp.set('accountCode', params.accountCode);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return apiFetch<{ requestId: string; fileName: string; csv: string }>(
      `/accounting/books/export-csv${qs}`,
    );
  },

  // ---------- Fase 41 · Balanza de comprobación multinivel ----------

  getTrialBalance(params: { entityId?: string; dateFrom?: string; dateTo?: string } = {}) {
    const sp = new URLSearchParams();
    if (params.entityId) sp.set('entityId', params.entityId);
    if (params.dateFrom) sp.set('dateFrom', params.dateFrom);
    if (params.dateTo) sp.set('dateTo', params.dateTo);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return apiFetch<TrialBalanceResponse>(`/accounting/trial-balance${qs}`);
  },

  exportTrialBalanceCsv(params: { entityId?: string; dateFrom?: string; dateTo?: string } = {}) {
    const sp = new URLSearchParams();
    if (params.entityId) sp.set('entityId', params.entityId);
    if (params.dateFrom) sp.set('dateFrom', params.dateFrom);
    if (params.dateTo) sp.set('dateTo', params.dateTo);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return apiFetch<{ requestId: string; fileName: string; csv: string }>(
      `/accounting/trial-balance/export-csv${qs}`,
    );
  },

  // ---------- Fase 42 · Estados financieros (BG, ER, Flujo, Capital) ----------

  getFinancialStatements(params: {
    entityId?: string;
    dateFrom?: string;
    dateTo?: string;
    markReviewed?: boolean;
  } = {}) {
    const sp = new URLSearchParams();
    if (params.entityId) sp.set('entityId', params.entityId);
    if (params.dateFrom) sp.set('dateFrom', params.dateFrom);
    if (params.dateTo) sp.set('dateTo', params.dateTo);
    if (params.markReviewed) sp.set('markReviewed', 'true');
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return apiFetch<FinancialStatementsResponse>(`/accounting/financial-statements${qs}`);
  },

  exportFinancialStatementsCsv(params: { entityId?: string; dateFrom?: string; dateTo?: string } = {}) {
    const sp = new URLSearchParams();
    if (params.entityId) sp.set('entityId', params.entityId);
    if (params.dateFrom) sp.set('dateFrom', params.dateFrom);
    if (params.dateTo) sp.set('dateTo', params.dateTo);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return apiFetch<{ requestId: string; fileName: string; csv: string }>(
      `/accounting/financial-statements/export-csv${qs}`,
    );
  },

  // ---------- Fase 38 · Bancos y conciliación ----------

  getBankReconciliationOverview(bankAccountId = 'default') {
    return apiFetch<BankReconciliationOverviewResponse>(
      `/accounting/bank-reconciliation/overview?bankAccountId=${encodeURIComponent(bankAccountId)}`,
    );
  },

  importBankCsv(payload: { bankAccountId: string; fileName?: string; csvText: string }) {
    return apiFetch<{
      requestId: string;
      batch: BankImportBatchSummary;
      importedLines: BankStatementLine[];
    }>('/accounting/bank-reconciliation/import-csv', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  reconcileBankBridge(payload: {
    lineId: string;
    grossAmountCents: number;
    documentedFeeCents: number;
    notes?: string;
  }) {
    return apiFetch<{ requestId: string; line: BankStatementLine }>(
      '/accounting/bank-reconciliation/bridge-settle',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  findBankCandidates(payload: { bankAccountId?: string; txDate: string; amountCents: number }) {
    return apiFetch<{ requestId: string } & BankCandidateMatchResult>(
      '/accounting/bank-reconciliation/candidates',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  // ---------- Fase 43 · Impuestos y obligaciones fiscales ----------

  getTaxObligationsOverview(entityRfc?: string) {
    const qs = entityRfc ? `?entityRfc=${encodeURIComponent(entityRfc)}` : '';
    return apiFetch<TaxObligationsOverviewResponse>(`/accounting/tax/overview${qs}`);
  },

  saveTaxRule(payload: {
    entityRfc: string;
    regimenFiscal: string;
    stateCode: string;
    ivaRateDecimal: number;
    isnRateDecimal: number;
    validFrom: string;
    sourceRef: string;
  }) {
    return apiFetch<{ requestId: string; rule: TaxRuleConfig }>(
      '/accounting/tax/rules',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  generateTaxWorkpaper(payload: {
    entityRfc: string;
    periodLabel: string;
    ivaTransferredChargedCents?: number;
    ivaTransferredPendingCents?: number;
    ivaCreditablePaidCents?: number;
    ivaCreditablePendingCents?: number;
    isrProvisionalCents?: number;
    withholdingsCents?: number;
    imssInfonavitCents?: number;
    payrollBaseCents?: number;
    creditOperationTotalCents?: number;
    creditPartialPaidCents?: number;
  }) {
    return apiFetch<{ requestId: string; workpaper: TaxWorkpaperRecord }>(
      '/accounting/tax/workpapers',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  approveTaxWorkpaper(workpaperId: string) {
    return apiFetch<{ requestId: string; workpaper: TaxWorkpaperRecord }>(
      `/accounting/tax/workpapers/${encodeURIComponent(workpaperId)}/approve`,
      { method: 'POST' },
    );
  },

  // ---------- Fase 39 · Cartera (CxC / CxP) ----------

  getPortfolioOverview() {
    return apiFetch<PortfolioOverviewResponse>('/accounting/portfolio/overview');
  },

  createPortfolioDocument(payload: {
    direction: 'cxc' | 'cxp';
    counterpartyName: string;
    counterpartyRfc?: string;
    reference: string;
    issueDate: string;
    dueDate: string;
    originalAmountCents: number;
  }) {
    return apiFetch<{ requestId: string; document: PortfolioAccountDocument }>(
      '/accounting/portfolio/documents',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  applyPortfolioMovement(payload: {
    documentId: string;
    kind: 'pago' | 'nota_credito';
    amountCents: number;
  }) {
    return apiFetch<{ requestId: string; document: PortfolioAccountDocument }>(
      '/accounting/portfolio/movements',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  registerPortfolioUnappliedPayment(payload: {
    direction: 'cxc' | 'cxp';
    counterpartyName: string;
    amountCents: number;
    paymentDate: string;
    reference?: string;
  }) {
    return apiFetch<{ requestId: string; payment: PortfolioUnappliedPayment }>(
      '/accounting/portfolio/unapplied-payments',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  // ---------- Fases V3 40 y 44-50 · Activos y suite contable ----------

  getAccountingSuiteOverview(entityId?: string) {
    const qs = entityId ? `?entityId=${encodeURIComponent(entityId)}` : '';
    return apiFetch<AccountingSuiteOverviewResponse>(`/accounting/suite/overview${qs}`);
  },

  createFixedAsset(payload: {
    code: string;
    name: string;
    ownership: 'propio' | 'arrendado';
    inServiceDate: string;
    costCents: number;
    residualValueCents?: number;
    usefulLifeMonths: number;
    acquisition?: FixedAssetRecord['acquisition'];
  }) {
    return apiFetch<{ requestId: string; asset: FixedAssetRecord }>(
      '/accounting/assets',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  depreciateFixedAsset(assetId: string, periodLabel: string) {
    return apiFetch<{ requestId: string; asset: FixedAssetRecord; skipped: boolean; reason?: string }>(
      `/accounting/assets/${encodeURIComponent(assetId)}/depreciate`,
      { method: 'POST', body: JSON.stringify({ periodLabel }) },
    );
  },

  disposeFixedAsset(assetId: string, status: 'baja' | 'vendido' = 'baja') {
    return apiFetch<{ requestId: string; asset: FixedAssetRecord }>(
      `/accounting/assets/${encodeURIComponent(assetId)}/dispose`,
      { method: 'POST', body: JSON.stringify({ status }) },
    );
  },

  exportAnnex24Xml(kind: 'catalogo' | 'balanza' | 'polizas', entityId: string, periodLabel: string) {
    const sp = new URLSearchParams({ kind, periodLabel, entityId });
    return apiFetch<{ requestId: string; fileName: string; xml: string }>(
      `/accounting/annex24/xml?${sp.toString()}`,
    );
  },

  upsertAccountingBudget(payload: {
    costCenterCode: string;
    periodLabel: string;
    accountCode: string;
    budgetedCents: number;
    actualCents?: number;
  }) {
    return apiFetch<{ requestId: string; budget: BudgetLineRecord }>(
      '/accounting/budgets',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  grantAccountingFirmAccess(payload: { firmName: string; contactEmail: string; entityRfc: string }) {
    return apiFetch<{ requestId: string; grant: ExternalFirmGrant }>(
      '/accounting/firms',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  askAccountingAiReadOnly(question: string, entityId?: string) {
    return apiFetch<{ requestId: string; readOnly: true; answer: string; metrics: Record<string, number> }>(
      '/accounting/ai-assistant',
      { method: 'POST', body: JSON.stringify({ question, entityId }) },
    );
  },

  exportAccountingSoftware(target: AccountingExportTarget, entityId?: string) {
    const sp = new URLSearchParams({ target });
    if (entityId) sp.set('entityId', entityId);
    return apiFetch<{ requestId: string; target: AccountingExportTarget; fileName: string; content: string }>(
      `/accounting/export-software?${sp.toString()}`,
    );
  },

  // ---------- Fase 37C · Ciclo fiscal avanzado, nómina y timbres ----------

  getFiscalCycleOverview(branchId: string, entityRfc?: string) {
    const sp = new URLSearchParams({ branchId });
    if (entityRfc) sp.set('entityRfc', entityRfc);
    return apiFetch<FiscalCycleOverviewResponse>(`/fiscal/cycle/overview?${sp.toString()}`);
  },

  topUpFiscalStamps(payload: {
    branchId: string;
    entityRfc?: string;
    quantity: number;
    providerCostCents?: number;
    salePriceCents?: number;
    lowBalanceThreshold?: number;
    notes?: string;
    idempotencyKey?: string;
  }) {
    return apiFetch<{
      requestId: string;
      pool: StampPoolAccount;
      ledgerEntry: StampLedgerEntry;
      deduplicated: boolean;
    }>('/fiscal/cycle/stamps/top-up', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  reconcileFiscalStamps(payload: {
    branchId: string;
    entityRfc?: string;
    providerReportedBalance: number;
    notes?: string;
  }) {
    return apiFetch<{ requestId: string; pool: StampPoolAccount; diff: number }>(
      '/fiscal/cycle/stamps/reconcile',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  getFiscalGlobalPreviewV3(branchId: string, periodicity: '01' | '02' | '03' | '04', periodLabel: string) {
    const sp = new URLSearchParams({ branchId, periodicity, periodLabel });
    return apiFetch<GlobalPreviewV3Response>(`/fiscal/cycle/global-preview?${sp.toString()}`);
  },

  requestGlobalTicketCorrection(payload: {
    branchId: string;
    orderId: string;
    recipientRfc: string;
    recipientName: string;
    reason: string;
  }) {
    return apiFetch<{ requestId: string; correction: GlobalTicketCorrectionRequest }>(
      '/fiscal/cycle/global-corrections',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  createFiscalPaymentComplement(payload: {
    branchId: string;
    originRef: string;
    totalOperationCents: number;
    paidAmountCents: number;
    paymentForm?: string;
    paymentDate: string;
    simulateRejection?: boolean;
  }) {
    return apiFetch<{ requestId: string; complement: PaymentComplementRecord; pool: StampPoolAccount }>(
      '/fiscal/cycle/payment-complements',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  createFiscalCreditNote(payload: {
    branchId: string;
    originUuid?: string | null;
    recipientRfc: string;
    amountCents: number;
    reason: string;
    refundMoneyExecuted?: boolean;
    accountingReversalExecuted?: boolean;
  }) {
    return apiFetch<{ requestId: string; creditNote: CreditNoteRecord; pool: StampPoolAccount }>(
      '/fiscal/cycle/credit-notes',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  requestFiscalCancellationWorkflow(payload: {
    branchId: string;
    invoiceId: string;
    reason: '01' | '02' | '03' | '04';
    requiresReceiverAcceptance?: boolean;
    replacementUuid?: string | null;
    actionCancelCfdi?: boolean;
    actionRefundMoney?: boolean;
    actionReverseAccounting?: boolean;
    notes?: string;
  }) {
    return apiFetch<{ requestId: string; workflow: FiscalCancellationWorkflow }>(
      '/fiscal/cycle/cancellations',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  stampFiscalPayrollReceipt(payload: {
    branchId: string;
    payrollPeriodId: string;
    payrollReceiptId: string;
    simulateRejection?: boolean;
  }) {
    return apiFetch<{ requestId: string; payrollStamp: PayrollStampRecord; pool: StampPoolAccount }>(
      '/fiscal/cycle/payroll-stamps',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  // ---------- Fase 37D · Bóveda CFDI (XML/ZIP) y conector SAT ------------

  getCfdiVaultOverview(branchId: string, entityRfc?: string) {
    const sp = new URLSearchParams({ branchId });
    if (entityRfc) sp.set('entityRfc', entityRfc);
    return apiFetch<CfdiVaultOverviewResponse>(`/fiscal/vault/overview?${sp.toString()}`);
  },

  importCfdiVaultXml(payload: {
    branchId: string;
    entityRfc?: string;
    xmlContent: string;
    reportedSatStatus?: 'vigente' | 'cancelado' | 'desconocido';
    matchedPurchaseRef?: string | null;
    expenseCategory?: string;
  }) {
    return apiFetch<{ requestId: string; record: CfdiVaultRecord; deduplicated: boolean }>(
      '/fiscal/vault/import-xml',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  registerMissingCfdiXml(payload: {
    branchId: string;
    uuid: string;
    issuerRfc: string;
    issuerName: string;
    totalCents: number;
    issueDate: string;
    notes?: string;
  }) {
    return apiFetch<{ requestId: string; record: CfdiVaultRecord }>(
      '/fiscal/vault/missing-xml',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  approveCfdiVaultRecord(recordId: string, notes?: string) {
    return apiFetch<{ requestId: string; record: CfdiVaultRecord }>(
      `/fiscal/vault/${encodeURIComponent(recordId)}/approve`,
      { method: 'POST', body: JSON.stringify({ notes }) },
    );
  },

  configureSatDownloadConnector(payload: {
    branchId: string;
    consentGranted: boolean;
    hasSeparateDownloadCredentials?: boolean;
  }) {
    return apiFetch<{ requestId: string; satConnector: SatDownloadConnectorConfig }>(
      '/fiscal/vault/sat-connector',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  createSatDownloadBatchRequest(payload: {
    branchId: string;
    dateFrom: string;
    dateTo: string;
    direction: 'recibido' | 'emitido';
  }) {
    return apiFetch<{ requestId: string; request: SatDownloadBatchRequest }>(
      '/fiscal/vault/sat-requests',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
};
