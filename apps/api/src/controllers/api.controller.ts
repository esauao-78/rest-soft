import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  Sse,
  type MessageEvent,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { map, type Observable } from 'rxjs';
import type {
  UpdateOwnerAssistantInput,
  BranchFloorResponse,
  BranchOperationalConfig,
  CatalogProduct,
  CouponInput,
  DemoCoupon,
  DemoPromotion,
  FloorState,
  GeoPoint,
  KdsStationKind,
  KdsTicketStatus,
  MembershipRole,
  ModifierGroup,
  OnboardingState,
  OrderChannel,
  OrderStage,
  PaymentMethod,
  SalesChannel,
  SessionContext,
  StoreDesign,
  StoreListingSettings,
  UserViewKey,
  AiProviderId,
  SubcategoryInput,
} from '@mesa-norte/contracts';
import {
  ROLE_LABELS,
  canManageAdministrators,
  isAdministrator,
  resolveMemberAllowedViews,
} from '@mesa-norte/contracts';
import { AiProviderService, type UpdateAiPlatformInput } from '../ai/ai-provider.service';
import {
  AiWhatsappService,
  type InboundWhatsAppEventInput,
  type RunSpecialistAgentInput,
  type UpdateWhatsAppConfigInput,
} from '../ai/ai-whatsapp.service';
import { VoiceService } from '../ai/voice.service';
import { OwnerAssistantService } from '../ai/owner-assistant.service';
import {
  MetaSignupService,
  type MetaSignupInput,
  type UpdateMetaSignupInput,
} from '../ai/meta-signup.service';
import { WhatsappInboxService } from '../ai/whatsapp-inbox.service';
import { AuthService } from '../auth/auth.service';
import {
  MercadoPagoBillingService,
  type MercadoPagoCheckoutInput,
} from '../saas/mercadopago-billing.service';
import {
  CashService,
  type AddCashMovementInput,
  type CloseCashSessionInput,
  type OpenCashSessionInput,
  type PayOrderInput,
  type PostCloseAdjustmentInput,
  type RefundOrderInput,
} from '../cash/cash.service';
import { DeliveryLogisticsService } from '../delivery/delivery-logistics.service';
import { DriverRunService, type DriverCutInput } from '../delivery/driver-run.service';
import {
  CommerceService,
  type StorefrontCartItemInput,
  type StorefrontCheckoutInput,
  type StorefrontQuoteInput,
} from '../commerce/commerce.service';
import { withPhotoLinks } from '../commerce/product-photo';
import { StoreDesignService } from '../commerce/store-design.service';
import { StoreDirectoryService } from '../commerce/store-directory.service';
import { StorePaymentsService } from '../commerce/store-payments.service';
import {
  CrmService,
  type CreateReservationInput,
  type LoyaltyEventInput,
  type UpsertCustomerInput,
} from '../crm/crm.service';
import { AutomationsService } from '../crm/automations.service';
import {
  FinanceService,
  type CreateArApInput,
  type CreateExpenseInput,
  type ImportBankStatementInput,
  type InternalTransferInput,
} from '../finance/finance.service';
import {
  InventoryService,
  type ApplyOrderInventoryEventInput,
  type CreateSupplierInput,
  type ProductStockInput,
  type RecordPurchaseInput,
  type RecordStockCountInput,
  type RecordWasteInput,
  type SaveProductRecipeInput,
  type SaveSubRecipeInput,
  type TransferInventoryInput,
  type UpsertIngredientInput,
} from '../inventory/inventory.service';
import { KdsService } from '../kds/kds.service';
import {
  PrintingService,
  type EnqueuePrintJobInput,
  type PairAgentInput,
  type UpdateContingencyPolicyInput,
  type UpsertPrinterInput,
} from '../printing/printing.service';
import {
  OrdersService,
  type AddRoundInput,
  type CancelLineInput,
  type CancelOrderInput,
  type CreateOrderInput,
  type UpdateOrderDetailsInput,
  type TransferTableInput,
} from '../orders/orders.service';
import { testShortcutsAllowed } from '../common/runtime-env';
import { publicApiOrigin } from '../common/web-origin';
import { RequiresPac, TestOnly } from '../common/test-only.guard';
import { BackupsService } from '../ops/backups.service';
import { OpsService } from '../ops/ops.service';
import {
  PilotService,
  type CreatePilotIncidentInput,
  type CreatePilotRestaurantInput,
  type UpdatePilotRestaurantInput,
} from '../pilot/pilot.service';
import {
  PaymentsCfdiService,
  type CreateMercadoPagoIntentInput,
  type MercadoPagoWebhookPayload,
  type SelfInvoiceInput,
  type StampIndividualCfdiInput,
  type UpdateMerchantPaymentConfigInput,
  type UpdateTaxpayerConfigInput,
} from '../payments-cfdi/payments-cfdi.service';
import {
  SaasBillingService,
  type ChangeSubscriptionPlanInput,
  type GrantSupportAccessInput,
  type SelfServiceRegisterInput,
  type StripeTestWebhookInput,
  type UpdateGlobalPaymentGatewayInput,
  type UpdatePlanPriceInput,
  type UpsertModuleEntitlementInput,
} from '../saas/saas-billing.service';
import {
  CostingService,
  type SaveCostingBudgetInput,
} from '../costing/costing.service';
import {
  EquipmentService,
  type CreateEquipmentInput,
  type CreateMaintenanceOrderInput,
  type CreateMaintenancePlanInput,
  type UpdateMaintenanceOrderInput,
} from '../equipment/equipment.service';
import {
  AccountingService,
  type CreateAccountInput,
  type CreateJournalEntryInput,
  type ImportOpeningBalanceInput,
  type ProcessAccountingEventInput,
} from '../accounting/accounting.service';
import {
  BankReconciliationService,
  type ImportBankCsvInput,
  type ReconcileBridgeSettlementInput,
} from '../accounting/bank-reconciliation.service';
import {
  TaxWorkpapersService,
  type GenerateTaxWorkpaperInput,
  type SaveTaxRuleInput,
} from '../accounting/tax-workpapers.service';
import {
  PortfolioService,
  type ApplyPortfolioMovementInput,
  type CreatePortfolioDocumentInput,
  type RegisterUnappliedPaymentInput,
} from '../accounting/portfolio.service';
import { FixedAssetsService, type CreateFixedAssetInput } from '../accounting/fixed-assets.service';
import { AccountingSuiteV3Service } from '../accounting/accounting-suite-v3.service';
import { PostgresRedisService } from '../store/postgres-redis.service';
import { getStatePersistence } from '../store/state-persistence';
import {
  FiscalCycleService,
  type CreateCreditNoteInput,
  type CreatePaymentComplementInput,
  type ReconcileStampsInput,
  type RequestCancellationWorkflowInput,
  type RequestGlobalCorrectionInput,
  type ReserveStampInput,
  type StampPayrollReceiptInput,
  type TopUpStampsInput,
} from '../payments-cfdi/fiscal-cycle.service';
import {
  CfdiVaultService,
  type ConfigureSatDownloadInput,
  type CreateSatDownloadRequestInput,
  type ImportCfdiXmlInput,
  type RegisterMissingXmlInput,
} from '../payments-cfdi/cfdi-vault.service';
import {
  FacturamaCsdService,
  type UploadFacturamaCsdInput,
  type UpsertFiscalEntityInput,
} from '../payments-cfdi/facturama-csd.service';
import {
  AttendanceService,
  type CreateAttendanceAdjustmentInput,
  type DynamicQrClockInput,
  type KioskClockInput,
  type OfflineQueueEventInput,
  type RegisterKioskDeviceInput,
} from '../hr/attendance.service';
import {
  HrIncidentsService,
  type CreateIncidentInput,
  type CreateLeaveRequestInput,
} from '../hr/hr-incidents.service';
import {
  HrPayrollService,
  type CreateLoanAdvanceInput,
  type CreatePayrollPeriodInput,
  type CreateTipPoolInput,
} from '../hr/hr-payroll.service';
import {
  HrPortalService,
  type PortalCreateCorrectionInput,
  type PortalCreateLeaveInput,
  type PortalCreateSwapInput,
  type PortalLoginInput,
  type PortalSensitiveUpdateInput,
} from '../hr/hr-portal.service';
import {
  HrSchedulesService,
  type AddShiftAssignmentInput,
  type CreateScheduleInput,
  type CreateShiftSwapInput,
} from '../hr/hr-schedules.service';
import {
  HrService,
  type AddSalaryChangeInput,
  type CreateHrEmployeeInput,
  type CreateHrEmployerInput,
  type TerminateOrRehireInput,
  type UploadHrDocumentInput,
} from '../hr/hr.service';
import { TenantStoreService } from '../store/tenant-store.service';

type RequestWithId = Request & { requestId?: string };

const ADMIN_ROLES: readonly MembershipRole[] = ['owner', 'manager'];

@Controller()
export class ApiController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(KdsService) private readonly kds: KdsService,
    @Inject(CashService) private readonly cash: CashService,
    @Inject(DeliveryLogisticsService) private readonly logistics: DeliveryLogisticsService,
    @Inject(DriverRunService) private readonly driverRun: DriverRunService,
    @Inject(PrintingService) private readonly printing: PrintingService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(FinanceService) private readonly finance: FinanceService,
    @Inject(CrmService) private readonly crm: CrmService,
    @Inject(AutomationsService) private readonly automations: AutomationsService,
    @Inject(CommerceService) private readonly commerce: CommerceService,
    @Inject(StorePaymentsService) private readonly storePayments: StorePaymentsService,
    @Inject(StoreDesignService) private readonly storeDesign: StoreDesignService,
    @Inject(StoreDirectoryService) private readonly storeDirectory: StoreDirectoryService,
    @Inject(AiWhatsappService) private readonly aiWhatsapp: AiWhatsappService,
    @Inject(WhatsappInboxService) private readonly whatsappInbox: WhatsappInboxService,
    @Inject(MetaSignupService) private readonly metaSignup: MetaSignupService,
    @Inject(OwnerAssistantService) private readonly ownerAssistant: OwnerAssistantService,
    @Inject(AiProviderService) private readonly aiProvider: AiProviderService,
    @Inject(VoiceService) private readonly voice: VoiceService,
    @Inject(MercadoPagoBillingService) private readonly mpBilling: MercadoPagoBillingService,
    @Inject(PaymentsCfdiService) private readonly paymentsCfdi: PaymentsCfdiService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(HrService) private readonly hr: HrService,
    @Inject(AttendanceService) private readonly attendance: AttendanceService,
    @Inject(HrSchedulesService) private readonly hrSchedules: HrSchedulesService,
    @Inject(HrIncidentsService) private readonly hrIncidents: HrIncidentsService,
    @Inject(HrPayrollService) private readonly hrPayroll: HrPayrollService,
    @Inject(HrPortalService) private readonly hrPortal: HrPortalService,
    @Inject(CostingService) private readonly costing: CostingService,
    @Inject(EquipmentService) private readonly equipment: EquipmentService,
    @Inject(FacturamaCsdService) private readonly facturamaCsd: FacturamaCsdService,
    @Inject(AccountingService) private readonly accounting: AccountingService,
    @Inject(BankReconciliationService) private readonly bankRecon: BankReconciliationService,
    @Inject(TaxWorkpapersService) private readonly taxWorkpapers: TaxWorkpapersService,
    @Inject(PortfolioService) private readonly portfolio: PortfolioService,
    @Inject(FixedAssetsService) private readonly fixedAssets: FixedAssetsService,
    @Inject(AccountingSuiteV3Service) private readonly accountingSuite: AccountingSuiteV3Service,
    @Inject(PostgresRedisService) private readonly infra: PostgresRedisService,
    @Inject(FiscalCycleService) private readonly fiscalCycle: FiscalCycleService,
    @Inject(CfdiVaultService) private readonly cfdiVault: CfdiVaultService,
    @Inject(OpsService) private readonly ops: OpsService,
    @Inject(BackupsService) private readonly backups: BackupsService,
    @Inject(PilotService) private readonly pilot: PilotService,
  ) {}

  private requireSession(authHeader?: string): SessionContext {
    return this.auth.authenticateHeader(authHeader);
  }

  /** Dirección pública del servidor, a la que avisan Mercado Pago y WhatsApp */
  private apiOrigin(req: RequestWithId): string | null {
    return publicApiOrigin(req);
  }

  private assertPublicOrdersOpen(organizationId: string): void {
    if (this.saas.isBlocked(organizationId)) {
      throw new ConflictException(
        'Este restaurante no está recibiendo pedidos ni reservaciones en línea por ahora.',
      );
    }
  }

  /** Un gerente no cambia a un administrador */
  private assertCanChangeMember(session: SessionContext, membershipId: string): void {
    const target = this.store.findMembershipById(membershipId);
    if (
      target?.organizationId === session.organization.id &&
      isAdministrator(target) &&
      !canManageAdministrators(session)
    ) {
      throw new ForbiddenException('Solo el dueño u otro administrador puede cambiar a un administrador.');
    }
  }

  private requireAdmin(session: SessionContext): void {
    if (!ADMIN_ROLES.includes(session.role)) {
      throw new ForbiddenException(
        'Solo el dueño o gerente puede realizar esta operación administrativa.',
      );
    }
  }

  private toActor(session: SessionContext) {
    return { userId: session.user.id, fullName: session.user.fullName };
  }

  private assertBranchAccess(session: SessionContext, branchId: string): void {
    const allowed = session.allowedBranches.some((b) => b.id === branchId);
    if (!allowed) {
      throw new ForbiddenException(
        'No tienes acceso a esta sucursal o pertenece a otra empresa.',
      );
    }
  }

  @Get('health')
  health(@Req() req: RequestWithId) {
    return {
      ok: true,
      requestId: req.requestId ?? 'req-health',
      authProvider: this.auth.provider,
      storageMode: getStatePersistence() ? 'postgres' : 'local_file',
      phase: '02',
    };
  }

  @Get('auth/test-accounts')
  listTestAccounts(@Req() req: RequestWithId) {
    this.auth.assertPasswordlessLoginAllowed();
    return {
      requestId: req.requestId ?? 'req-accounts',
      authProvider: this.auth.provider,
      accounts: this.store.listTestAccounts(),
    };
  }

  @Post('auth/login')
  login(@Body() body: { email?: string }, @Req() req: RequestWithId) {
    if (!body?.email || typeof body.email !== 'string') {
      throw new BadRequestException('Ingresa un correo electrónico válido.');
    }
    const result = this.auth.loginByEmail(body.email);
    return {
      requestId: req.requestId ?? 'req-login',
      ...result,
    };
  }

  @Post('auth/clerk-exchange')
  async clerkExchange(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const result = await this.auth.exchangeClerkToken(authHeader);
    return {
      requestId: req.requestId ?? 'req-clerk-exchange',
      ...result,
    };
  }

  @Post('auth/pin-switch')
  pinSwitch(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: { identifier?: string; pin?: string; deviceLabel?: string },
    @Req() req: RequestWithId,
  ) {
    const currentSession = this.requireSession(authHeader);
    if (!body?.identifier || !body?.pin) {
      throw new BadRequestException('Ingresa código/correo de empleado y PIN.');
    }
    const result = this.auth.switchEmployeeByPin(currentSession, {
      identifier: body.identifier,
      pin: body.pin,
      deviceLabel: body.deviceLabel,
    });
    const defaultBranchId = result.session.allowedBranches[0]?.id ?? null;
    const enabledModules = this.saas.getEffectiveModules(
      result.session.organization.id,
      defaultBranchId,
    );
    return {
      requestId: req.requestId ?? 'req-pin-switch',
      token: result.token,
      session: {
        ...result.session,
        enabledModules,
        subscriptionNotice: this.saas.getSubscriptionNotice(result.session.organization.id),
      },
    };
  }

  @Get('auth/me')
  me(@Headers('authorization') authHeader: string | undefined, @Req() req: RequestWithId) {
    const session = this.requireSession(authHeader);
    const defaultBranchId = session.allowedBranches[0]?.id ?? null;
    const enabledModules = this.saas.getEffectiveModules(
      session.organization.id,
      defaultBranchId,
    );
    return {
      requestId: req.requestId ?? 'req-me',
      session: {
        ...session,
        enabledModules,
        subscriptionNotice: this.saas.getSubscriptionNotice(session.organization.id),
      },
    };
  }

  @Get('branches/:branchId/floor')
  getBranchFloor(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ): BranchFloorResponse {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);

    const branch = this.store.findBranchScoped(session.organization.id, branchId);
    const floor = this.store.getFloorScoped(session.organization.id, branchId);
    if (!branch || !floor) {
      throw new NotFoundException('Sucursal no encontrada en tu empresa.');
    }

    return {
      requestId: req.requestId ?? 'req-floor',
      branch,
      floor,
    };
  }

  @Put('branches/:branchId/floor')
  saveBranchFloor(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { floor?: FloorState },
    @Req() req: RequestWithId,
  ): BranchFloorResponse {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);

    if (!body?.floor || !Array.isArray(body.floor.tables)) {
      throw new BadRequestException('El estado del salón enviado no es válido.');
    }

    const branch = this.store.findBranchScoped(session.organization.id, branchId);
    const saved = this.store.saveFloorScoped(
      session.organization.id,
      branchId,
      body.floor,
      this.toActor(session),
      this.auth.hasOperationalAction(session, 'descuentos.aplicar'),
    );
    if (!saved.ok) {
      throw new BadRequestException(
        saved.error ?? 'No se pudo guardar el salón de esta sucursal.',
      );
    }
    if (!branch || !saved.floor) {
      throw new NotFoundException('No se pudo guardar el salón de esta sucursal.');
    }

    return {
      requestId: req.requestId ?? 'req-floor-save',
      branch,
      floor: saved.floor,
    };
  }

  @Get('branches/:branchId/catalog')
  getBranchCatalog(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-catalog',
      branchId,
      ...this.store.getBranchCatalog(session.organization.id, branchId),
    };
  }

  @Post('branches/:branchId/catalog/categories')
  createCategory(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { name?: string; subcategories?: SubcategoryInput[] },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);

    const res = this.store.createCategory(
      session.organization.id,
      body?.name ?? '',
      this.toActor(session),
      Array.isArray(body?.subcategories) ? body.subcategories : undefined,
    );
    if (!res.ok) throw new BadRequestException(res.error);
    return { requestId: req.requestId ?? 'req-cat-create', category: res.category };
  }

  @Patch('branches/:branchId/catalog/categories/:categoryId')
  updateCategory(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('categoryId') categoryId: string,
    @Body() body: { name?: string; onlineVisible?: boolean; subcategories?: SubcategoryInput[] },
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    const res = this.store.updateCategory(
      session.organization.id,
      categoryId,
      body ?? {},
      this.toActor(session),
    );
    if (!res.ok) throw new BadRequestException(res.error);
    return { category: res.category };
  }

  @Delete('branches/:branchId/catalog/categories/:categoryId')
  deleteCategory(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('categoryId') categoryId: string,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    const res = this.store.deleteCategory(
      session.organization.id,
      categoryId,
      this.toActor(session),
    );
    if (!res.ok) throw new ConflictException(res.error);
    return { ok: true };
  }

  @Post('branches/:branchId/catalog/prep-areas')
  createPrepArea(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { name?: string; kind?: string },
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    const res = this.store.createPrepArea(
      session.organization.id,
      branchId,
      body ?? {},
      this.toActor(session),
    );
    if (!res.ok) throw new BadRequestException(res.error);
    return { prepArea: res.prepArea };
  }

  @Post('branches/:branchId/catalog/products')
  createProduct(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: Partial<CatalogProduct>,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);

    const res = this.store.upsertProduct(
      session.organization.id,
      body ?? {},
      this.toActor(session),
    );
    if (!res.ok) throw new BadRequestException(res.error);
    return { requestId: req.requestId ?? 'req-prod-create', product: res.product };
  }

  @Patch('branches/:branchId/catalog/products/:productId')
  updateProduct(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('productId') productId: string,
    @Body() body: Partial<CatalogProduct>,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);

    const res = this.store.upsertProduct(
      session.organization.id,
      { ...(body ?? {}), id: productId },
      this.toActor(session),
    );
    if (!res.ok) throw new BadRequestException(res.error);
    return { requestId: req.requestId ?? 'req-prod-update', product: res.product };
  }

  @Delete('branches/:branchId/catalog/products/:productId')
  deleteProduct(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('productId') productId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);

    const res = this.store.deleteProduct(
      session.organization.id,
      productId,
      this.toActor(session),
    );
    if (!res.ok) throw new NotFoundException(res.error);
    return { requestId: req.requestId ?? 'req-prod-delete', ok: true };
  }

  @Post('branches/:branchId/catalog/modifier-templates')
  saveModifierTemplate(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: ModifierGroup,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);

    const res = this.store.saveModifierTemplate(
      session.organization.id,
      body,
      this.toActor(session),
    );
    if (!res.ok) throw new BadRequestException(res.error);
    return { requestId: req.requestId ?? 'req-tpl-save', template: res.template };
  }

  @Delete('branches/:branchId/catalog/modifier-templates/:templateId')
  deleteModifierTemplate(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('templateId') templateId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);

    const res = this.store.deleteModifierTemplate(
      session.organization.id,
      templateId,
      this.toActor(session),
    );
    if (!res.ok) throw new NotFoundException(res.error);
    return { requestId: req.requestId ?? 'req-tpl-delete', ok: true };
  }

  @Post('branches/:branchId/catalog/import-csv/preview')
  previewCsv(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { csvText?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);

    const rows = this.store.previewCsvImport(
      session.organization.id,
      body?.csvText ?? '',
    );
    const validRows = rows.filter((r) => r.valid).length;
    return {
      requestId: req.requestId ?? 'req-csv-preview',
      totalRows: rows.length,
      validRows,
      invalidRows: rows.length - validRows,
      rows,
    };
  }

  @Post('branches/:branchId/catalog/import-csv/commit')
  commitCsv(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { csvText?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);

    const summary = this.store.commitCsvImport(
      session.organization.id,
      body?.csvText ?? '',
      this.toActor(session),
    );
    return {
      requestId: req.requestId ?? 'req-csv-commit',
      ...summary,
    };
  }

  @Post('branches/:branchId/catalog/validate-selection')
  validateSelection(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body()
    body: {
      productId?: string;
      channel?: SalesChannel;
      variantId?: string | null;
      selectedOptionIds?: string[];
    },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);

    if (!body?.productId) {
      throw new BadRequestException('Debes indicar el producto a validar.');
    }

    const res = this.store.validateProductSelection(
      session.organization.id,
      branchId,
      {
        productId: body.productId,
        channel: body.channel ?? 'mesa',
        variantId: body.variantId ?? null,
        selectedOptionIds: Array.isArray(body.selectedOptionIds)
          ? body.selectedOptionIds
          : [],
      },
    );

    if (!res.ok) {
      throw new BadRequestException(res.error ?? 'Selección de extras no válida.');
    }

    return {
      requestId: req.requestId ?? 'req-validate-selection',
      unitPriceCents: res.unitPriceCents,
      summaryNote: res.summaryNote,
    };
  }

  @Get('branches/:branchId/config')
  getBranchConfig(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);

    const db = this.store.getRawDatabase();
    const sf = db.storefrontByBranch[branchId];

    return {
      requestId: req.requestId ?? 'req-config-get',
      config: this.store.getBranchConfig(session.organization.id, branchId),
      profile: {
        organizationName: session.organization.name,
        branchName:
          session.allowedBranches.find((b) => b.id === branchId)?.name ?? 'Sucursal',
        brandTitle: sf?.brandTitle ?? session.organization.name,
        scheduleLabel: sf?.scheduleLabel ?? 'Lun–Dom 09:00 a 22:00',
        slug: sf?.slug ?? session.organization.slug,
        subdomain: sf?.subdomain ?? `${session.organization.slug}.restia.mx`,
      },
    };
  }

  @Patch('branches/:branchId/profile')
  updateBranchProfile(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body()
    body: {
      organizationName?: string;
      branchName?: string;
      brandTitle?: string;
      scheduleLabel?: string;
      slug?: string;
    },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);

    const updated = this.store.updateRestaurantProfile({
      organizationId: session.organization.id,
      branchId,
      organizationName: body?.organizationName,
      branchName: body?.branchName,
      brandTitle: body?.brandTitle,
      scheduleLabel: body?.scheduleLabel,
      slug: body?.slug,
      actor: this.toActor(session),
    });

    return {
      requestId: req.requestId ?? 'req-profile-update',
      ...updated,
    };
  }

  @Put('branches/:branchId/config')
  saveBranchConfig(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { config?: BranchOperationalConfig },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);

    if (!body?.config) {
      throw new BadRequestException('Configuración operativa inválida.');
    }

    const saved = this.store.saveBranchConfig(
      session.organization.id,
      branchId,
      body.config,
      this.toActor(session),
    );
    if (!saved) throw new NotFoundException('Sucursal no encontrada.');
    return {
      requestId: req.requestId ?? 'req-config-save',
      config: saved,
    };
  }

  // ===== FASE 04 · PEDIDOS, RONDAS Y COMANDAS PERSISTENTES =====

  @Get('branches/:branchId/orders')
  listOrders(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Query('channel') channel: OrderChannel | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-orders-list',
      orders: this.orders.listOrders(session.organization.id, branchId, channel),
    };
  }

  @Post('branches/:branchId/orders')
  createOrder(
    @Headers('authorization') authHeader: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateOrderInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    const result = this.orders.createOrder(
      session.organization.id,
      branchId,
      body,
      this.toActor(session),
      idempotencyKey,
    );
    return {
      requestId: req.requestId ?? 'req-order-create',
      ...result,
    };
  }

  @Get('branches/:branchId/orders/:orderId')
  getOrder(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-order-get',
      order: this.orders.getOrder(session.organization.id, branchId, orderId),
    };
  }

  @Post('branches/:branchId/orders/:orderId/rounds')
  addRound(
    @Headers('authorization') authHeader: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body() body: AddRoundInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    const result = this.orders.addRound(
      session.organization.id,
      branchId,
      orderId,
      body,
      this.toActor(session),
      idempotencyKey,
    );
    return {
      requestId: req.requestId ?? 'req-order-round',
      ...result,
    };
  }

  @Post('branches/:branchId/orders/:orderId/transfer')
  transferOrMerge(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body() body: TransferTableInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    const result = this.orders.transferOrMergeTable(
      session.organization.id,
      branchId,
      orderId,
      body,
      this.toActor(session),
    );
    return {
      requestId: req.requestId ?? 'req-order-transfer',
      ...result,
    };
  }

  @Post('branches/:branchId/orders/:orderId/cancel-line')
  cancelOrderLine(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body() body: CancelLineInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    const order = this.orders.cancelLine(
      session.organization.id,
      branchId,
      orderId,
      body,
      this.toActor(session),
      () =>
        this.auth.authorizeProtectedAction(
          session,
          branchId,
          'comandas.cancelar_enviada',
          body.managerPin,
        ),
    );
    return {
      requestId: req.requestId ?? 'req-order-cancel-line',
      order,
    };
  }

  @Post('branches/:branchId/orders/:orderId/cancel')
  cancelOrder(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body() body: CancelOrderInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    const order = this.orders.cancelOrder(
      session.organization.id,
      branchId,
      orderId,
      body,
      this.toActor(session),
      () =>
        this.auth.authorizeProtectedAction(
          session,
          branchId,
          'comandas.cancelar_enviada',
          body.managerPin,
        ),
    );
    return { requestId: req.requestId ?? 'req-order-cancel', order };
  }

  @Post('branches/:branchId/orders/remove-canceled')
  removeCanceledOrders(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { orderIds: string[] },
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return this.orders.removeCanceled(
      session.organization.id,
      branchId,
      body.orderIds,
      this.toActor(session),
    );
  }

  @Post('branches/:branchId/orders/:orderId/split')
  splitOrder(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body() body: { mode: 'personas' | 'productos'; people?: number; groups?: string[][] },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    const result = this.orders.splitOrder(
      session.organization.id,
      branchId,
      orderId,
      body,
    );
    return {
      requestId: req.requestId ?? 'req-order-split',
      ...result,
    };
  }

  @Patch('branches/:branchId/orders/:orderId/tag')
  setOrderTag(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body() body: { tag?: string | null },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    const order = this.orders.setOrderTag(
      session.organization.id,
      branchId,
      orderId,
      body?.tag ?? null,
      this.toActor(session),
    );
    return {
      requestId: req.requestId ?? 'req-order-tag',
      order,
    };
  }

  /** Cliente, repartidor, tiempo estimado, costo de envío y forma de pago acordada */
  @Patch('branches/:branchId/orders/:orderId/details')
  updateOrderDetails(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body() body: UpdateOrderDetailsInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-order-details',
      order: this.orders.updateDetails(
        session.organization.id,
        branchId,
        orderId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/orders/:orderId/stage')
  advanceOrderStage(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body()
    body: { stage: OrderStage; expectedVersion?: number; driverId?: string; pin?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-order-stage',
      order: this.logistics.advanceOrder(session, branchId, orderId, body),
    };
  }

  @Post('branches/:branchId/orders/:orderId/discount')
  setOrderDiscount(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body()
    body: {
      expectedVersion: number;
      discountCents: number;
      discountReason?: string | null;
      customerId?: string | null;
      couponCode?: string | null;
      couponLineId?: string | null;
      managerPin?: string;
    },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    const { managerPin, ...input } = body;
    return {
      requestId: req.requestId ?? 'req-order-discount',
      order: this.cash.setOrderDiscount(
        session.organization.id,
        branchId,
        orderId,
        input,
        this.toActor(session),
        () =>
          this.auth.authorizeProtectedAction(session, branchId, 'descuentos.aplicar', managerPin),
      ),
    };
  }

  @Get('branches/:branchId/orders/:orderId/coupons')
  orderCoupons(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Query('customerId') customerId: string | undefined,
    @Query('code') code: string | undefined,
    @Query('lineId') lineId: string | undefined,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      coupons: this.cash.orderCoupons(session.organization.id, branchId, orderId, {
        customerId,
        code,
        lineId,
      }),
    };
  }

  @Put('branches/:branchId/benefits')
  saveBenefits(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { promotions?: DemoPromotion[]; coupons?: CouponInput[] },
  ): { promotions: DemoPromotion[]; coupons: DemoCoupon[] } {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.auth.assertOperationalAction(session, 'descuentos.aplicar');
    return this.store.saveBenefits(
      session.organization.id,
      branchId,
      body ?? {},
      this.toActor(session),
    );
  }

  @Get('branches/:branchId/delivery-drivers')
  listDeliveryDrivers(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-delivery-drivers',
      drivers: this.logistics.listDrivers(session, branchId),
    };
  }

  @Post('branches/:branchId/cash/drawer-open')
  recordDrawerOpen(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.auth.assertOperationalAction(session, 'caja.cobrar');
    return {
      requestId: req.requestId ?? 'req-cash-drawer',
      ...this.cash.recordDrawerOpen(session.organization.id, branchId, this.toActor(session)),
    };
  }

  // ===== FASE 05 · COCINA EN TIEMPO REAL (KDS), TRANSICIONES Y SSE =====

  @Get('branches/:branchId/kds/tickets')
  listKdsTickets(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Query('stationKind') stationKind: KdsStationKind | 'todas' | undefined,
    @Query('channel') channel: OrderChannel | 'todos' | undefined,
    @Query('includeHistory') includeHistory: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'kds');
    const data = this.kds.listTickets(session.organization.id, branchId, {
      stationKind: stationKind || 'todas',
      channel: channel || 'todos',
      includeHistory: includeHistory === 'true',
    });
    return {
      requestId: req.requestId ?? 'req-kds-list',
      ...data,
    };
  }

  @Patch('branches/:branchId/kitchen-tickets/:ticketId')
  updateKitchenTicket(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('ticketId') ticketId: string,
    @Body()
    body: {
      status?: KdsTicketStatus;
      expectedVersion?: number;
      expectedStationKind?: KdsStationKind;
    },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    if (!body?.status || typeof body.expectedVersion !== 'number') {
      throw new BadRequestException(
        'Debes indicar el estado destino y expectedVersion de la comanda.',
      );
    }

    const res = this.kds.updateTicketStatus(
      session.organization.id,
      branchId,
      ticketId,
      {
        status: body.status,
        expectedVersion: body.expectedVersion,
        expectedStationKind: body.expectedStationKind,
      },
      this.toActor(session),
    );
    return {
      requestId: req.requestId ?? 'req-kds-patch',
      ...res,
    };
  }

  @Post('branches/:branchId/kds/notifications/:notificationId/read')
  markKdsNotificationRead(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('notificationId') notificationId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.kds.markNotificationRead(session.organization.id, branchId, notificationId);
    return { requestId: req.requestId ?? 'req-kds-notif-read', ok: true };
  }

  @Sse('branches/:branchId/kds/stream')
  streamKds(
    @Headers('authorization') authHeader: string | undefined,
    @Query('token') queryToken: string | undefined,
    @Param('branchId') branchId: string,
  ): Observable<MessageEvent> {
    const effectiveAuth =
      authHeader || (queryToken ? `Bearer ${queryToken}` : undefined);
    const session = this.requireSession(effectiveAuth);
    this.assertBranchAccess(session, branchId);
    return this.kds
      .getBranchStream(session.organization.id, branchId)
      .pipe(map((data) => ({ data })));
  }

  @Get('team/members')
  listTeam(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);

    return {
      requestId: req.requestId ?? 'req-team',
      organization: session.organization,
      branches: session.allowedBranches,
      members: this.store.listOrganizationMembers(session.organization.id),
      invitations: this.store.listOrganizationInvitations(session.organization.id),
    };
  }

  @Post('team/invitations')
  createInvitation(
    @Headers('authorization') authHeader: string | undefined,
    @Body()
    body: {
      email?: string;
      fullName?: string;
      role?: MembershipRole | 'administrador';
      branchIds?: string[];
      allowedViews?: UserViewKey[];
    },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);

    if (!body?.email || !body.email.includes('@')) {
      throw new BadRequestException('Ingresa un correo electrónico válido para invitar.');
    }
    const administrator = body.role === 'administrador';
    const role: MembershipRole =
      body.role === 'administrador' ? 'manager' : (body.role ?? 'waiter');
    if (!Object.hasOwn(ROLE_LABELS, role) || (role === 'owner' && session.role !== 'owner')) {
      throw new BadRequestException('Elige el rol del colaborador.');
    }
    if (administrator && !canManageAdministrators(session)) {
      throw new ForbiddenException('Solo el dueño o un administrador puede nombrar administradores.');
    }
    const email = body.email.trim().toLowerCase();
    const known = this.store
      .listOrganizationMembers(session.organization.id)
      .find((m) => m.email.toLowerCase() === email);
    if (known) this.assertCanChangeMember(session, known.membershipId);
    const branchIds =
      Array.isArray(body.branchIds) && body.branchIds.length > 0
        ? body.branchIds
        : session.allowedBranches.map((b) => b.id);

    const invitation = this.store.createInvitation({
      organizationId: session.organization.id,
      email: body.email,
      fullName: body.fullName,
      role,
      branchIds,
      allowedViews: body.allowedViews,
      administrator,
      canGrantCopilot: canManageAdministrators(session),
      actor: this.toActor(session),
    });

    return {
      requestId: req.requestId ?? 'req-invite',
      invitation,
    };
  }

  @Delete('team/members/:membershipId')
  deleteMember(
    @Headers('authorization') authHeader: string | undefined,
    @Param('membershipId') membershipId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertCanChangeMember(session, membershipId);

    const res = this.store.deleteMember({
      organizationId: session.organization.id,
      membershipId,
      actor: this.toActor(session),
    });

    if (!res.ok) {
      throw new ForbiddenException(res.error ?? 'No se pudo eliminar el usuario.');
    }

    return {
      requestId: req.requestId ?? 'req-delete-member',
      deleted: true,
    };
  }

  @Post('team/members/:membershipId/revoke')
  revokeMember(
    @Headers('authorization') authHeader: string | undefined,
    @Param('membershipId') membershipId: string,
    @Body() body: { reason?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertCanChangeMember(session, membershipId);

    const res = this.store.setMembershipStatus({
      organizationId: session.organization.id,
      membershipId,
      status: 'revoked',
      reason: body?.reason || 'Revocación de acceso por gerencia',
      actor: this.toActor(session),
    });

    if (!res.ok) {
      throw new ForbiddenException(res.error ?? 'No se pudo revocar el acceso.');
    }

    return {
      requestId: req.requestId ?? 'req-revoke',
      member: res.member,
    };
  }

  @Post('team/members/:membershipId/close-sessions')
  closeMemberSessions(
    @Headers('authorization') authHeader: string | undefined,
    @Param('membershipId') membershipId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertCanChangeMember(session, membershipId);
    const closed = this.store.closeSessions({
      organizationId: session.organization.id,
      membershipId,
      actor: this.toActor(session),
    });
    if (closed === 0) throw new NotFoundException('Miembro no encontrado en tu empresa.');
    return { requestId: req.requestId ?? 'req-close-sessions', closed };
  }

  /** Para una tableta perdida: también cierra la sesión de quien lo pide. */
  @Post('team/close-sessions')
  closeAllSessions(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    const closed = this.store.closeSessions({
      organizationId: session.organization.id,
      actor: this.toActor(session),
    });
    return { requestId: req.requestId ?? 'req-close-all-sessions', closed };
  }

  @Post('team/members/:membershipId/restore')
  restoreMember(
    @Headers('authorization') authHeader: string | undefined,
    @Param('membershipId') membershipId: string,
    @Body() body: { reason?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertCanChangeMember(session, membershipId);

    const res = this.store.setMembershipStatus({
      organizationId: session.organization.id,
      membershipId,
      status: 'active',
      reason: body?.reason || 'Reactivación de acceso por gerencia',
      actor: this.toActor(session),
    });

    if (!res.ok) {
      throw new ForbiddenException(res.error ?? 'No se pudo reactivar el acceso.');
    }

    return {
      requestId: req.requestId ?? 'req-restore',
      member: res.member,
    };
  }

  @Patch('team/members/:membershipId/branches')
  updateMemberBranches(
    @Headers('authorization') authHeader: string | undefined,
    @Param('membershipId') membershipId: string,
    @Body() body: { branchIds?: string[] },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertCanChangeMember(session, membershipId);

    if (!Array.isArray(body?.branchIds)) {
      throw new BadRequestException('Selecciona al menos una lista válida de sucursales.');
    }

    const res = this.store.updateMembershipBranches({
      organizationId: session.organization.id,
      membershipId,
      branchIds: body.branchIds,
      actor: this.toActor(session),
    });

    if (!res.ok) {
      throw new ForbiddenException(res.error ?? 'No se pudieron actualizar sucursales.');
    }

    return {
      requestId: req.requestId ?? 'req-branches',
      member: res.member,
    };
  }

  @Patch('team/members/:membershipId/pin')
  updateMemberPin(
    @Headers('authorization') authHeader: string | undefined,
    @Param('membershipId') membershipId: string,
    @Body() body: { pinCode?: string | null },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertCanChangeMember(session, membershipId);

    try {
      const member = this.store.updateMemberPin(
        session.organization.id,
        membershipId,
        body?.pinCode ?? null,
        this.toActor(session),
      );
      return {
        requestId: req.requestId ?? 'req-member-pin',
        member,
      };
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'No se pudo guardar el PIN del colaborador.',
      );
    }
  }

  @Patch('team/members/:membershipId/views')
  updateMemberViews(
    @Headers('authorization') authHeader: string | undefined,
    @Param('membershipId') membershipId: string,
    @Body() body: { allowedViews?: string[] },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertCanChangeMember(session, membershipId);

    if (!Array.isArray(body?.allowedViews)) {
      throw new BadRequestException('Envía la lista de pantallas permitidas.');
    }
    const current = this.store.findMembershipById(membershipId);
    if (
      current &&
      !canManageAdministrators(session) &&
      body.allowedViews.includes('copiloto') !==
        resolveMemberAllowedViews(current.role, current.allowedViews).includes('copiloto')
    ) {
      throw new ForbiddenException('Solo el dueño o un administrador puede activar o quitar el copiloto.');
    }

    try {
      const member = this.store.updateMemberViews(
        session.organization.id,
        membershipId,
        body.allowedViews as never[],
        this.toActor(session),
      );
      return {
        requestId: req.requestId ?? 'req-member-views',
        member,
      };
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'No se pudieron actualizar los permisos.',
      );
    }
  }

  @Patch('team/members/:membershipId/operational-profile')
  updateMemberOperationalProfile(
    @Headers('authorization') authHeader: string | undefined,
    @Param('membershipId') membershipId: string,
    @Body()
    body: {
      profileKey?: string;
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
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertCanChangeMember(session, membershipId);

    if (!body?.profileKey) {
      throw new BadRequestException('Selecciona un perfil operativo.');
    }
    if (body.profileKey === 'administrador' && !canManageAdministrators(session)) {
      throw new ForbiddenException('Solo el dueño o un administrador puede nombrar administradores.');
    }

    try {
      const member = this.store.updateMemberOperationalProfile(
        session.organization.id,
        membershipId,
        {
          profileKey: body.profileKey as never,
          homeRoute: body.homeRoute,
          allowedZones: body.allowedZones,
          allowedStations: body.allowedStations,
          allowedActions: body.allowedActions as never,
          accessStartTime: body.accessStartTime,
          accessEndTime: body.accessEndTime,
          validFrom: body.validFrom,
          validUntil: body.validUntil,
          strictWorkspaceMode: body.strictWorkspaceMode,
          deviceCode: body.deviceCode,
          operationalPin: body.operationalPin,
        },
        this.toActor(session),
      );
      return {
        requestId: req.requestId ?? 'req-member-op-profile',
        member,
      };
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'No se pudo actualizar el perfil operativo.',
      );
    }
  }

  @Get('onboarding')
  getOnboarding(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-onboarding',
      onboarding: this.store.getOnboarding(session.organization.id),
    };
  }

  @Patch('onboarding')
  updateOnboarding(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: Partial<OnboardingState> & { markCompleted?: boolean },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);

    const updated = this.store.updateOnboarding(
      session.organization.id,
      body ?? {},
      this.toActor(session),
    );

    return {
      requestId: req.requestId ?? 'req-onboarding-save',
      onboarding: updated,
    };
  }

  // ---------- Fase 06 · Caja y control de ventas ----------

  @Get('branches/:branchId/cash')
  getCashState(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    const canSeeFinance = this.auth.hasOperationalAction(session, 'finanzas.ver');
    if (!canSeeFinance) this.auth.assertOperationalAction(session, 'caja.cobrar');
    return {
      requestId: req.requestId ?? 'req-cash-state',
      ...this.cash.listCashState(session.organization.id, branchId, canSeeFinance),
    };
  }

  @Post('branches/:branchId/cash/sessions')
  openCashSession(
    @Headers('authorization') authHeader: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: OpenCashSessionInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.auth.assertOperationalAction(session, 'caja.cobrar');
    const res = this.cash.openSession(
      session.organization.id,
      branchId,
      body,
      this.toActor(session),
      idempotencyKey,
    );
    return { requestId: req.requestId ?? 'req-cash-open', ...res };
  }

  @Post('branches/:branchId/cash/sessions/:sessionId/movements')
  addCashMovement(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('sessionId') sessionId: string,
    @Body() body: AddCashMovementInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.auth.assertOperationalAction(session, 'caja.cobrar');
    const res = this.cash.addMovement(
      session.organization.id,
      branchId,
      sessionId,
      body,
      this.toActor(session),
    );
    return { requestId: req.requestId ?? 'req-cash-mov', ...res };
  }

  @Post('branches/:branchId/cash/sessions/:sessionId/close')
  closeCashSession(
    @Headers('authorization') authHeader: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Param('branchId') branchId: string,
    @Param('sessionId') sessionId: string,
    @Body() body: CloseCashSessionInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.auth.assertOperationalAction(session, 'caja.cobrar');
    const res = this.cash.closeSessionBlind(
      session.organization.id,
      branchId,
      sessionId,
      body,
      this.toActor(session),
      idempotencyKey,
    );
    return { requestId: req.requestId ?? 'req-cash-close', ...res };
  }

  @Post('branches/:branchId/cash/sessions/:sessionId/adjustments')
  addCashPostCloseAdjustment(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('sessionId') sessionId: string,
    @Body() body: PostCloseAdjustmentInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    const res = this.cash.addPostCloseAdjustment(
      session.organization.id,
      branchId,
      sessionId,
      body,
      { ...this.toActor(session), role: session.role },
    );
    return { requestId: req.requestId ?? 'req-cash-adj', ...res };
  }

  @Post('branches/:branchId/orders/:orderId/payments')
  payOrder(
    @Headers('authorization') authHeader: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body() body: PayOrderInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.auth.assertOperationalAction(session, 'caja.cobrar');
    // El PIN no forma parte de la huella de idempotencia ni se guarda
    const { managerPin, ...input } = body;
    const res = this.cash.payOrder(
      session.organization.id,
      branchId,
      orderId,
      input,
      this.toActor(session),
      idempotencyKey,
      () =>
        this.auth.authorizeProtectedAction(session, branchId, 'descuentos.aplicar', managerPin),
    );
    return { requestId: req.requestId ?? 'req-cash-pay', ...res };
  }

  @Post('branches/:branchId/orders/:orderId/refunds')
  async refundOrder(
    @Headers('authorization') authHeader: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body() body: RefundOrderInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.auth.assertOperationalAction(session, 'caja.cobrar');
    const { managerPin, ...input } = body;
    const authorizedBy = this.auth.authorizeProtectedAction(
      session,
      branchId,
      'caja.reembolsar',
      managerPin,
    );
    const actor = { ...this.toActor(session), authorizedBy };
    const online = this.storePayments.paymentForOrder(session.organization.id, orderId);
    const res =
      online && online.branchId === branchId
        ? await this.storePayments.refund(online, input, actor, idempotencyKey)
        : this.cash.refundOrder(
            session.organization.id,
            branchId,
            orderId,
            input,
            actor,
            idempotencyKey,
          );
    return { requestId: req.requestId ?? 'req-cash-refund', ...res };
  }

  @Get('branches/:branchId/orders/:orderId/ticket')
  getOrderTicket(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-order-ticket',
      ticket: this.cash.getOrderTicket(session.organization.id, branchId, orderId),
    };
  }

  // ---------- Fase 07 · Impresión ESC/POS y contingencias ----------

  @Get('branches/:branchId/printing')
  getBranchPrinting(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-printing-state',
      ...this.printing.getBranchPrintingState(session.organization.id, branchId),
    };
  }

  @Post('branches/:branchId/printing/pair')
  @TestOnly()
  pairWindowsPrintAgent(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: PairAgentInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-printing-pair',
      ...this.printing.pairWindowsAgent(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/printing/printers')
  upsertPrinter(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: UpsertPrinterInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-printer-save',
      ...this.printing.upsertPrinter(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/printing/jobs')
  @TestOnly()
  enqueuePrintJob(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: EnqueuePrintJobInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-print-job',
      ...this.printing.enqueuePrintJob(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/printing/jobs/:jobId/reprint')
  @TestOnly()
  reprintJob(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('jobId') jobId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-print-reprint',
      ...this.printing.reprintJobMarked(
        session.organization.id,
        branchId,
        jobId,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/printing/jobs/:jobId/resolve')
  @TestOnly()
  resolvePrintJob(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('jobId') jobId: string,
    @Body() body: { mode?: 'retry' | 'confirm_printed' },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-print-resolve',
      ...this.printing.retryOrConfirmJob(
        session.organization.id,
        branchId,
        jobId,
        body?.mode === 'confirm_printed' ? 'confirm_printed' : 'retry',
        this.toActor(session),
      ),
    };
  }

  @Patch('branches/:branchId/contingency-policy')
  updateContingencyPolicy(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: UpdateContingencyPolicyInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-contingency-policy',
      ...this.printing.updateContingencyPolicy(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  // ---------- Fase 08 · Recetas, proveedores e inventario ----------

  @Get('branches/:branchId/inventory')
  getBranchInventory(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-state',
      ...this.inventory.getBranchInventoryState(session.organization.id, branchId),
    };
  }

  @Post('branches/:branchId/inventory/ingredients')
  upsertIngredient(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: UpsertIngredientInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-ing',
      ...this.inventory.upsertIngredient(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  /** Agrega una categoría, o le cambia el nombre si llega `previous` */
  @Post('branches/:branchId/inventory/ingredient-categories')
  saveIngredientCategory(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { name?: unknown; previous?: unknown },
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return this.inventory.saveIngredientCategory(
      session.organization.id,
      branchId,
      body ?? {},
      this.toActor(session),
    );
  }

  @Delete('branches/:branchId/inventory/ingredient-categories/:name')
  deleteIngredientCategory(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('name') name: string,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return this.inventory.deleteIngredientCategory(
      session.organization.id,
      branchId,
      name,
      this.toActor(session),
    );
  }

  @Post('branches/:branchId/inventory/subrecipes')
  saveSubRecipe(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SaveSubRecipeInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-sub',
      ...this.inventory.saveSubRecipe(
        session.organization.id,
        body,
        this.toActor(session),
      ),
    };
  }

  @Put('branches/:branchId/inventory/recipes/:productId')
  saveProductRecipe(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('productId') productId: string,
    @Body() body: SaveProductRecipeInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-rec',
      ...this.inventory.saveProductRecipe(
        session.organization.id,
        branchId,
        productId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Put('branches/:branchId/inventory/product-stock/:productId')
  setProductStock(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('productId') productId: string,
    @Body() body: ProductStockInput,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return this.inventory.setProductStock(
      session.organization.id,
      branchId,
      productId,
      body ?? {},
      this.toActor(session),
    );
  }

  @Delete('branches/:branchId/inventory/recipes/:productId')
  deleteProductRecipe(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('productId') productId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-rec-del',
      ...this.inventory.deleteProductRecipe(
        session.organization.id,
        branchId,
        productId,
        this.toActor(session),
      ),
    };
  }

  @Delete('branches/:branchId/inventory/ingredients/:ingredientId')
  deleteIngredient(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('ingredientId') ingredientId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-ing-del',
      ...this.inventory.deleteIngredient(
        session.organization.id,
        branchId,
        ingredientId,
        this.toActor(session),
      ),
    };
  }

  @Delete('branches/:branchId/inventory/subrecipes/:subRecipeId')
  deleteSubRecipe(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('subRecipeId') subRecipeId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-sub-del',
      ...this.inventory.deleteSubRecipe(
        session.organization.id,
        branchId,
        subRecipeId,
        this.toActor(session),
      ),
    };
  }

  @Patch('branches/:branchId/inventory/suppliers/:supplierId')
  updateSupplier(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('supplierId') supplierId: string,
    @Body() body: CreateSupplierInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-sup-upd',
      ...this.inventory.updateSupplier(
        session.organization.id,
        supplierId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Delete('branches/:branchId/inventory/suppliers/:supplierId')
  deleteSupplier(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('supplierId') supplierId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-sup-del',
      ...this.inventory.deleteSupplier(
        session.organization.id,
        supplierId,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/inventory/suppliers')
  createSupplier(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateSupplierInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-sup',
      ...this.inventory.createSupplier(
        session.organization.id,
        body,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/inventory/purchases')
  recordPurchase(
    @Headers('authorization') authHeader: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: RecordPurchaseInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-pur',
      ...this.inventory.recordPurchaseOrReturn(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
        idempotencyKey,
      ),
    };
  }

  @Delete('branches/:branchId/inventory/purchases/:purchaseId')
  deletePurchase(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('purchaseId') purchaseId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-pur-del',
      ...this.inventory.deletePurchaseOrReturn(
        session.organization.id,
        branchId,
        purchaseId,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/inventory/counts')
  recordStockCount(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: RecordStockCountInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-cnt',
      ...this.inventory.recordStockCount(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/inventory/waste')
  recordWaste(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: RecordWasteInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-wst',
      ...this.inventory.recordManualWaste(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/inventory/transfers')
  transferInventory(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: TransferInventoryInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    this.assertBranchAccess(session, body.toBranchId);
    return {
      requestId: req.requestId ?? 'req-inv-trf',
      ...this.inventory.transferBetweenBranches(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/inventory/order-events')
  applyOrderInventoryEvent(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: ApplyOrderInventoryEventInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-inv-evt',
      ...this.inventory.applyOrderInventoryEvent(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  // ---------- Fase 09 · Gastos, finanzas y reportes ----------

  @Get('branches/:branchId/finance/overview')
  getFinanceOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Query('period') period: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'finanzas');
    const safePeriod =
      period === 'dia' ||
      period === 'semana' ||
      period === 'quincena' ||
      period === 'mensual' ||
      period === 'anual'
        ? period
        : 'mensual';
    return {
      requestId: req.requestId ?? 'req-fin-overview',
      ...this.finance.getOverview(session.organization.id, branchId, safePeriod),
    };
  }

  @Post('branches/:branchId/finance/expenses')
  createExpense(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateExpenseInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-fin-exp',
      ...this.finance.createExpense(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/finance/ar-ap')
  createArAp(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateArApInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-fin-arap',
      ...this.finance.createArAp(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/finance/ar-ap/:recordId/settle')
  settleArAp(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('recordId') recordId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-fin-arap-settle',
      ...this.finance.settleArAp(
        session.organization.id,
        branchId,
        recordId,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/finance/transfers')
  transferInternal(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: InternalTransferInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-fin-trf',
      ...this.finance.transferInternal(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/finance/bank-import')
  importBankStatement(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: ImportBankStatementInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-fin-import',
      ...this.finance.importBankStatementCsv(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Get('branches/:branchId/finance/export')
  exportFinanceReport(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Query('format') format: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    const safeFormat: 'csv' | 'excel' | 'pdf' =
      format === 'excel' || format === 'pdf' ? format : 'csv';
    return {
      requestId: req.requestId ?? 'req-fin-export',
      ...this.finance.exportReport(session.organization.id, branchId, safeFormat),
    };
  }

  // ---------- Fase 10 · Clientes, fidelización y reservas ----------

  @Get('branches/:branchId/crm')
  getBranchCrm(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'crm');
    return {
      requestId: req.requestId ?? 'req-crm-state',
      ...this.crm.getBranchCrmState(session.organization.id, branchId),
    };
  }

  @Post('branches/:branchId/crm/customers')
  upsertCustomer(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: UpsertCustomerInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    // El descuento automático se cobra sin PIN: solo lo fija quien puede dar descuentos
    if (!this.auth.hasOperationalAction(session, 'descuentos.aplicar')) {
      const requested = Number(body.autoDiscountPercent ?? 0) || 0;
      const current =
        this.store
          .getRawDatabase()
          .customersByOrg[session.organization.id]?.find((c) => c.id === body.id)
          ?.autoDiscountPercent ?? 0;
      if (requested > 0 && requested !== current) {
        throw new ForbiddenException(
          'El descuento automático de un cliente solo lo asigna quien tiene permiso de descuentos.',
        );
      }
      delete body.autoDiscountPercent;
    }
    return {
      requestId: req.requestId ?? 'req-crm-cust',
      ...this.crm.upsertCustomer(session.organization.id, body, this.toActor(session)),
    };
  }

  @Delete('branches/:branchId/crm/customers/:customerId')
  deleteCustomer(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('customerId') customerId: string,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return this.crm.deleteCustomer(session.organization.id, customerId, this.toActor(session));
  }

  @Get('branches/:branchId/crm/customers/:customerId/last-order')
  getCustomerLastOrder(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('customerId') customerId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-crm-last-order',
      order: this.crm.getCustomerLastOrder(session.organization.id, branchId, customerId),
    };
  }

  @Post('branches/:branchId/crm/customers/import')
  importCustomersCsv(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { csvText?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-crm-imp',
      ...this.crm.importCustomersCsv(
        session.organization.id,
        body?.csvText ?? '',
        this.toActor(session),
      ),
    };
  }

  @Get('branches/:branchId/crm/campaigns/audience')
  getCampaignAudience(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Query('channel') channel: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    const safeChannel =
      channel === 'email' || channel === 'sms' ? channel : 'whatsapp';
    return {
      requestId: req.requestId ?? 'req-crm-aud',
      ...this.crm.getCampaignAudience(session.organization.id, safeChannel),
    };
  }

  @Post('branches/:branchId/crm/loyalty/events')
  applyLoyaltyEvent(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: LoyaltyEventInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-crm-loy',
      ...this.crm.applyLoyaltyEvent(session.organization.id, body, this.toActor(session)),
    };
  }

  @Patch('branches/:branchId/crm/loyalty/config')
  updateLoyaltyConfig(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body()
    body: {
      enabled?: boolean;
      pesosPerPoint?: number;
      rewards?: Array<{
        id: string;
        name: string;
        pointsCost: number;
        rewardType: 'producto_gratis' | 'descuento_fijo';
        productId: string | null;
        discountCents: number;
        active: boolean;
      }>;
    },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-crm-loy-cfg',
      ...this.crm.updateLoyaltyConfig(
        session.organization.id,
        body ?? {},
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/crm/loyalty/redeem')
  redeemLoyaltyReward(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { customerId: string; rewardId: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-crm-loy-red',
      ...this.crm.redeemReward(
        session.organization.id,
        body.customerId,
        body.rewardId,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/reservations')
  async createReservation(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateReservationInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    const { reservation } = this.crm.createReservation(
      session.organization.id,
      branchId,
      body,
      this.toActor(session),
    );
    await this.automations.reservationCreated(reservation);
    return { requestId: req.requestId ?? 'req-res-create', reservation };
  }

  /** Datos del portal de reservas; acepta la sucursal o el nombre de la tienda en línea */
  @Get('public/reservations/:ref')
  publicReservationPortal(@Param('ref') ref: string) {
    const db = this.store.getRawDatabase();
    const branch =
      db.branches.find((b) => b.id === ref) ??
      db.branches.find((b) => b.id === this.commerce.getPublicStorefront(ref).config.branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');
    return {
      branchId: branch.id,
      branchName: branch.name,
      businessName: db.organizations.find((o) => o.id === branch.organizationId)?.name ?? '',
    };
  }

  @Post('public/reservations/:branchId')
  createPublicReservation(
    @Param('branchId') branchId: string,
    @Body() body: CreateReservationInput,
    @Req() req: RequestWithId,
  ) {
    const db = this.store.getRawDatabase();
    const branch = db.branches.find((b) => b.id === branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');
    this.assertPublicOrdersOpen(branch.organizationId);
    const { reservation } = this.crm.createReservation(
      branch.organizationId,
      branch.id,
      { ...body, source: 'portal_web' },
      { userId: 'public-portal', fullName: 'Portal Web de Reservas' },
    );
    // El cliente no espera a que WhatsApp responda
    void this.automations.reservationCreated(reservation);
    return { requestId: req.requestId ?? 'req-res-pub', reservation: { ...reservation } };
  }

  @Patch('branches/:branchId/reservations/:reservationId/status')
  updateReservationStatus(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('reservationId') reservationId: string,
    @Body()
    body: {
      action:
        | 'confirmada'
        | 'lista_espera'
        | 'llegada'
        | 'cancelada'
        | 'ausencia'
        | 'recordatorio';
    },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    const wasActive = this.crm
      .listReservations(session.organization.id, branchId)
      .some(
        (r) =>
          r.id === reservationId && (r.status === 'confirmada' || r.status === 'lista_espera'),
      );
    const result = this.crm.updateReservationStatus(
      session.organization.id,
      branchId,
      reservationId,
      body.action,
      this.toActor(session),
    );
    if (body.action === 'cancelada' && wasActive) {
      void this.automations.reservationCancelled(result.reservation, false);
    }
    return { requestId: req.requestId ?? 'req-res-status', ...result };
  }

  // ---------- Fase 11 · Tienda en línea, Carta QR y Reparto ----------

  @Get('public/restaurants')
  searchRestaurants(@Query('q') q: string | undefined, @Query('cp') cp: string | undefined) {
    return { restaurants: this.storeDirectory.search({ q, cp }) };
  }

  @Get('branches/:branchId/store-listing')
  getStoreListing(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const session = this.designSession(auth, branchId);
    return { listing: this.storeDirectory.overview(session, branchId) };
  }

  @Put('branches/:branchId/store-listing')
  saveStoreListing(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: Partial<StoreListingSettings>,
  ) {
    const session = this.designSession(auth, branchId);
    return { listing: this.storeDirectory.save(session, branchId, body ?? {}) };
  }

  @Get('public/storefront/:slug')
  getPublicStorefront(@Param('slug') slug: string, @Req() req: RequestWithId) {
    const { paymentMethods, ...storefront } = this.commerce.getPublicStorefront(slug);
    const { organizationId } = storefront.config;
    const mercadoPagoEnabled = this.storePayments.isActive(organizationId);
    return {
      requestId: req.requestId ?? 'req-sf-pub',
      ...storefront,
      products: withPhotoLinks(storefront.products, publicApiOrigin(req)),
      invoiceUrl: this.storeDesign.invoiceLink(storefront.config),
      paymentMethods: {
        ...paymentMethods,
        mercadoPagoEnabled,
        mercadoPagoTest: mercadoPagoEnabled && this.storePayments.isTest(organizationId),
      },
    };
  }

  @Get('public/store-image/:imageId')
  getStoreImage(@Param('imageId') imageId: string, @Res() res: Response) {
    const { mime, data } = this.storeDesign.readImage(imageId);
    // Cada imagen nueva tiene otro identificador: el navegador puede guardarla para siempre
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.type(mime).send(data);
  }

  @Get('public/product-image/:productId')
  getProductImage(
    @Param('productId') productId: string,
    @Query('v') version: string | undefined,
    @Res() res: Response,
  ) {
    const photo = this.storeDesign.readProductPhoto(productId);
    // La dirección cambia al editar el producto: el navegador puede guardar la foto
    res.setHeader('Cache-Control', `public, max-age=${version ? 31_536_000 : 300}`);
    return res.type(photo.mime).send(photo.data);
  }

  @Get('branches/:branchId/store-design')
  getStoreDesign(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    return { storeDesign: this.storeDesign.overview(this.designSession(auth, branchId), branchId) };
  }

  @Post('branches/:branchId/store-design/images')
  addStoreImage(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { kind?: unknown; data?: unknown },
  ) {
    const session = this.designSession(auth, branchId);
    return { storeDesign: this.storeDesign.addImage(session, branchId, body) };
  }

  @Delete('branches/:branchId/store-design/images/:imageId')
  removeStoreImage(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('imageId') imageId: string,
  ) {
    const session = this.designSession(auth, branchId);
    return { storeDesign: this.storeDesign.removeImage(session, branchId, imageId) };
  }

  @Post('branches/:branchId/store-design/generate')
  async generateStoreDesign(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { brief?: unknown },
  ) {
    const session = this.designSession(auth, branchId);
    return { storeDesign: await this.storeDesign.generate(session, branchId, body) };
  }

  @Put('branches/:branchId/store-design')
  publishStoreDesign(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { design?: Partial<StoreDesign> },
  ) {
    const session = this.designSession(auth, branchId);
    return { storeDesign: this.storeDesign.publish(session, branchId, body?.design ?? {}) };
  }

  @Put('branches/:branchId/store-design/contact')
  saveStoreContact(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const session = this.designSession(auth, branchId);
    return { storeDesign: this.storeDesign.saveContact(session, branchId, body ?? {}) };
  }

  @Post('branches/:branchId/store-design/restore')
  restoreStoreDesign(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    return { storeDesign: this.storeDesign.restore(this.designSession(auth, branchId), branchId) };
  }

  private designSession(auth: string | undefined, branchId: string): SessionContext {
    const session = this.requireSession(auth);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return session;
  }

  @Get('public/club/:slug')
  getPublicClub(
    @Param('slug') slug: string,
    @Query('phone') phone: string | undefined,
    @Query('code') code: string | undefined,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-club-pub',
      ...this.commerce.getPublicClub(slug, { phone, code }),
    };
  }

  @Post('public/club/:slug/register')
  registerPublicClubMember(
    @Param('slug') slug: string,
    @Body()
    body: {
      name?: string;
      phone?: string;
      email?: string;
      birthday?: string;
      acceptsPromos?: boolean;
    },
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-club-reg',
      ...this.commerce.registerClubMember(slug, {
        name: body?.name ?? '',
        phone: body?.phone ?? '',
        email: body?.email,
        birthday: body?.birthday,
        acceptsPromos: body?.acceptsPromos,
      }),
    };
  }

  @Post('public/storefront/:slug/quote')
  quotePublicStorefront(
    @Param('slug') slug: string,
    @Body() body: StorefrontQuoteInput,
    @Req() req: RequestWithId,
  ) {
    this.assertPublicOrdersOpen(this.commerce.storefrontOrganizationId(slug));
    return {
      requestId: req.requestId ?? 'req-sf-quote',
      quote: this.commerce.quoteStorefront(slug, body),
    };
  }

  @Post('public/storefront/:slug/checkout')
  checkoutPublicStorefront(
    @Param('slug') slug: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: StorefrontCheckoutInput,
    @Req() req: RequestWithId,
  ) {
    this.assertPublicOrdersOpen(this.commerce.storefrontOrganizationId(slug));
    return {
      requestId: req.requestId ?? 'req-sf-checkout',
      ...this.commerce.checkoutStorefront(slug, body, idempotencyKey),
    };
  }

  /** Guarda el carrito y abre Mercado Pago; el pedido nace al confirmarse el pago */
  @Post('public/storefront/:slug/pay')
  payPublicStorefront(
    @Param('slug') slug: string,
    @Headers('idempotency-key') requestKey: string | undefined,
    @Headers('origin') webOrigin: string | undefined,
    @Body() body: StorefrontCheckoutInput,
    @Req() req: RequestWithId,
  ) {
    this.assertPublicOrdersOpen(this.commerce.storefrontOrganizationId(slug));
    return this.storePayments.start(slug, body, {
      requestKey,
      webOrigin,
      apiOrigin: this.apiOrigin(req),
    });
  }

  @Get('public/storefront-payment/:token')
  async getPublicStorePayment(
    @Param('token') token: string,
    @Query('payment_id') paymentId: string | undefined,
  ) {
    return { payment: await this.storePayments.publicState(token, paymentId) };
  }

  @Post('webhooks/mercadopago-tienda/:reference')
  @HttpCode(200)
  receiveStorePayment(
    @Param('reference') reference: string,
    @Req() req: RequestWithId,
    @Body() body: { type?: unknown; data?: { id?: unknown } } | undefined,
  ) {
    const query = req.query as Record<string, unknown>;
    const text = (value: unknown) =>
      typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
    return this.storePayments.receive(reference, {
      topic: text(query.type) ?? text(query.topic) ?? text(body?.type),
      dataId: text(query['data.id']) ?? text(body?.data?.id),
    });
  }

  @Get('store-payments')
  getStorePayments(@Headers('authorization') auth: string | undefined) {
    return { storePayments: this.storePayments.overview(this.requireSession(auth)) };
  }

  @Post('store-payments/connect')
  connectStorePayments(
    @Headers('authorization') auth: string | undefined,
    @Headers('origin') origin: string | undefined,
  ) {
    return this.storePayments.connect(this.requireSession(auth), origin);
  }

  @Post('store-payments/complete')
  async completeStorePayments(
    @Headers('authorization') auth: string | undefined,
    @Body() body: { code?: string; state?: string },
  ) {
    return {
      storePayments: await this.storePayments.completeConnection(this.requireSession(auth), body),
    };
  }

  @Post('store-payments/disconnect')
  disconnectStorePayments(@Headers('authorization') auth: string | undefined) {
    return { storePayments: this.storePayments.disconnect(this.requireSession(auth)) };
  }

  @Get('public/track/:trackingToken')
  async trackPublicOrder(
    @Param('trackingToken') trackingToken: string,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-sf-track',
      tracking: {
        ...this.commerce.trackPublicOrder(trackingToken),
        live: await this.driverRun.liveDelivery(trackingToken),
      },
    };
  }

  @Get('public/qr/:token')
  getPublicQrMenu(@Param('token') token: string, @Req() req: RequestWithId) {
    const menu = this.commerce.getPublicQrMenu(token);
    return {
      requestId: req.requestId ?? 'req-qr-pub',
      ...menu,
      products: withPhotoLinks(menu.products, publicApiOrigin(req)),
    };
  }

  @Post('public/qr/:token/order')
  placePublicQrOrder(
    @Param('token') token: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: { items?: StorefrontCartItemInput[] },
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-qr-ord',
      ...this.commerce.placePublicQrOrder(token, body?.items ?? [], idempotencyKey),
    };
  }

  @Post('public/qr/:token/request-bill')
  requestBillFromQr(@Param('token') token: string, @Req() req: RequestWithId) {
    return {
      requestId: req.requestId ?? 'req-qr-bill',
      ...this.commerce.requestBillFromQr(token),
    };
  }

  @Get('branches/:branchId/commerce')
  getBranchCommerce(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-comm-state',
      ...this.commerce.getBranchCommerceState(session.organization.id, branchId),
    };
  }

  @Post('branches/:branchId/qr/sessions')
  rotateTableQr(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { tableId: string; ttlMinutes?: number },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-qr-rot',
      ...this.commerce.createOrRotateTableQr(
        session.organization.id,
        branchId,
        body.tableId,
        body.ttlMinutes ?? 120,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/commerce/drivers')
  createOwnDriver(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { name: string; phone: string; vehicle: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-drv-create',
      ...this.commerce.createOwnDriver(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/commerce/assign')
  assignDriver(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { orderId: string; driverId: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-drv-assign',
      ...this.commerce.assignDriverToOrder(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/commerce/connectors/:provider/enable')
  enableExternalConnector(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('provider') provider: 'uber_direct' | 'uber_eats' | 'didi_food' | 'rappi',
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-conn-en',
      ...this.commerce.attemptEnableExternalConnector(
        session.organization.id,
        branchId,
        provider,
      ),
    };
  }

  // ---------- Fase 12 · WhatsApp y agentes de IA ----------

  @Get('branches/:branchId/ai-whatsapp')
  async getBranchAiWhatsapp(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'whatsapp_ia');
    const state = await this.aiWhatsapp.getBranchAiState(session.organization.id, branchId);
    await this.whatsappInbox.ensureEvolution(branchId, this.apiOrigin(req));
    const isAdmin = ADMIN_ROLES.includes(session.role);
    return {
      requestId: req.requestId ?? 'req-ai-state',
      ...state,
      // Con estos datos se podrían simular mensajes: solo los ve quien administra
      reception: isAdmin
        ? this.whatsappInbox.receptionSetup(branchId, this.apiOrigin(req))
        : null,
      metaSignup: isAdmin ? this.metaSignup.offer(session.organization.id) : null,
      ownerAssistant:
        session.role === 'owner'
          ? this.ownerAssistant.state(session.organization.id, branchId)
          : null,
    };
  }

  /** Quien reciba estos avisos ve las finanzas: solo el Dueño decide a qué número llegan */
  private requireOwnerAssistant(authHeader: string | undefined, branchId: string): SessionContext {
    const session = this.requireSession(authHeader);
    if (session.role !== 'owner') {
      throw new ForbiddenException('Solo el Dueño puede configurar su asistente de WhatsApp.');
    }
    this.assertBranchAccess(session, branchId);
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'whatsapp_ia');
    return session;
  }

  @Post('branches/:branchId/ai-whatsapp/owner/code')
  createOwnerCode(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const session = this.requireOwnerAssistant(authHeader, branchId);
    return this.ownerAssistant.createCode(
      session.organization.id,
      branchId,
      this.toActor(session),
    );
  }

  @Patch('branches/:branchId/ai-whatsapp/owner')
  updateOwnerAssistant(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: UpdateOwnerAssistantInput,
  ) {
    const session = this.requireOwnerAssistant(authHeader, branchId);
    return this.ownerAssistant.update(
      session.organization.id,
      branchId,
      body ?? {},
      this.toActor(session),
    );
  }

  @Post('branches/:branchId/ai-whatsapp/owner/remove')
  removeOwnerNumber(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const session = this.requireOwnerAssistant(authHeader, branchId);
    return this.ownerAssistant.removeNumber(
      session.organization.id,
      branchId,
      this.toActor(session),
    );
  }

  @Post('branches/:branchId/ai-whatsapp/owner/summary')
  ownerSummary(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { send?: boolean },
  ) {
    const session = this.requireOwnerAssistant(authHeader, branchId);
    return this.ownerAssistant.summaryNow(session.organization.id, branchId, body?.send === true);
  }

  @Patch('branches/:branchId/ai-whatsapp/config')
  updateWhatsAppConfig(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: UpdateWhatsAppConfigInput,
    @Headers('origin') origin: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    if (origin) {
      // Los enlaces que el asistente envía llevan a la web desde la que se configura
      const config = this.aiWhatsapp.getOrInitConfig(session.organization.id, branchId);
      if (/^https:\/\/[a-z0-9.-]+$/i.test(origin)) config.webOrigin = origin;
    }
    return {
      requestId: req.requestId ?? 'req-ai-cfg',
      ...this.aiWhatsapp.updateConfig(
        session.organization.id,
        branchId,
        body,
        this.toActor(session),
      ),
    };
  }

  /** Comprueba el número de Meta y activa la entrega de mensajes a Restia */
  @Post('branches/:branchId/ai-whatsapp/meta/activate')
  activateWhatsAppMeta(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'whatsapp_ia');
    return this.whatsappInbox.activateMeta(
      session.organization.id,
      branchId,
      this.apiOrigin(req),
      this.toActor(session),
    );
  }

  /** Termina la conexión hecha en la ventana de Meta */
  @Post('branches/:branchId/ai-whatsapp/meta/connect')
  connectWhatsAppMeta(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: MetaSignupInput,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'whatsapp_ia');
    return this.metaSignup.connect(
      session.organization.id,
      branchId,
      body,
      this.toActor(session),
    );
  }

  @Post('branches/:branchId/ai-whatsapp/meta/disconnect')
  async disconnectWhatsAppMeta(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    await this.metaSignup.disconnect(session.organization.id, branchId, this.toActor(session));
    return { disconnected: true };
  }

  @Get('webhooks/whatsapp/restia')
  @Header('Content-Type', 'text/plain')
  verifyRestiaMeta(@Req() req: RequestWithId) {
    const query = req.query as Record<string, unknown>;
    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    return this.metaSignup.verify(
      text(query['hub.mode']),
      text(query['hub.verify_token']),
      text(query['hub.challenge']),
    );
  }

  /** Mensajes de todos los restaurantes conectados con la app de Meta de Restia */
  @Post('webhooks/whatsapp/restia')
  @HttpCode(200)
  receiveRestiaMeta(
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Req() req: RequestWithId & { rawBody?: Buffer },
    @Body() body: unknown,
  ) {
    this.metaSignup.receive(req.rawBody, signature ?? '', body);
    return { received: true };
  }

  @Get('webhooks/whatsapp/meta/:branchId')
  @Header('Content-Type', 'text/plain')
  verifyWhatsAppMeta(@Param('branchId') branchId: string, @Req() req: RequestWithId) {
    const query = req.query as Record<string, unknown>;
    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    return this.whatsappInbox.verifyMeta(
      branchId,
      text(query['hub.mode']),
      text(query['hub.verify_token']),
      text(query['hub.challenge']),
    );
  }

  /** Mensajes de clientes firmados por Meta */
  @Post('webhooks/whatsapp/meta/:branchId')
  @HttpCode(200)
  receiveWhatsAppMeta(
    @Param('branchId') branchId: string,
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Req() req: RequestWithId & { rawBody?: Buffer },
    @Body() body: unknown,
  ) {
    this.whatsappInbox.receiveMeta(branchId, req.rawBody, signature ?? '', body);
    return { received: true };
  }

  /** Mensajes del celular vinculado por QR; la clave va en la dirección */
  @Post('webhooks/whatsapp/evolution/:branchId/:token')
  @HttpCode(200)
  receiveWhatsAppEvolution(
    @Param('branchId') branchId: string,
    @Param('token') token: string,
    @Body() body: unknown,
  ) {
    this.whatsappInbox.receiveEvolution(branchId, token, body);
    return { received: true };
  }

  /** Voces de ElevenLabs para las respuestas habladas */
  @Get('branches/:branchId/ai-whatsapp/voices')
  async aiVoices(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    this.assertBranchAccess(session, branchId);
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'whatsapp_ia');
    return { voices: await this.voice.voices(session.organization.id, branchId) };
  }

  @Patch('branches/:branchId/ai-whatsapp/provider-key')
  async updateAiProviderKey(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { provider: AiProviderId; key: string | null },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'whatsapp_ia');
    return {
      requestId: req.requestId ?? 'req-ai-key',
      account: await this.aiProvider.updateOrganizationKey(
        session,
        branchId,
        body?.provider,
        body?.key,
      ),
    };
  }

  @Post('branches/:branchId/ai-whatsapp/inbound')
  @TestOnly()
  async processInboundWhatsApp(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: InboundWhatsAppEventInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'whatsapp_ia');
    return {
      requestId: req.requestId ?? 'req-ai-in',
      ...(await this.aiWhatsapp.processInboundMessage(session.organization.id, branchId, body)),
    };
  }

  @Patch('branches/:branchId/ai-whatsapp/conversations/:conversationId/pause')
  toggleWhatsAppBotPause(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('conversationId') conversationId: string,
    @Body() body: { paused: boolean },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-ai-pause',
      ...this.aiWhatsapp.setBotPaused(
        session.organization.id,
        branchId,
        conversationId,
        Boolean(body?.paused),
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/ai-whatsapp/conversations/:conversationId/human-reply')
  async sendWhatsAppHumanReply(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('conversationId') conversationId: string,
    @Body() body: { content: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-ai-hum',
      ...(await this.whatsappInbox.sendHumanReply(
        session,
        branchId,
        conversationId,
        body?.content,
      )),
    };
  }

  @Post('branches/:branchId/ai-whatsapp/agents/run')
  async runSpecialistAgent(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: RunSpecialistAgentInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'whatsapp_ia');
    return {
      requestId: req.requestId ?? 'req-ai-agent',
      result: await this.aiWhatsapp.runSpecialistAgent(
        session.organization.id,
        branchId,
        body,
        { ...this.toActor(session), role: session.role },
      ),
    };
  }

  @Post('branches/:branchId/ai-whatsapp/qr/generate')
  async generateWhatsAppQr(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'whatsapp_ia');
    return {
      requestId: req.requestId ?? 'req-wa-qr-gen',
      ...(await this.aiWhatsapp.generateWhatsAppQr(
        session.organization.id,
        branchId,
        this.toActor(session),
        (instanceName) =>
          this.whatsappInbox.registerEvolution(branchId, instanceName, this.apiOrigin(req)),
      )),
    };
  }

  @Post('branches/:branchId/ai-whatsapp/qr/confirm')
  @TestOnly()
  confirmWhatsAppQr(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { phoneNumber?: string; deviceLabel?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'whatsapp_ia');
    return {
      requestId: req.requestId ?? 'req-wa-qr-confirm',
      ...this.aiWhatsapp.confirmWhatsAppQrConnection(
        session.organization.id,
        branchId,
        body ?? {},
        this.toActor(session),
      ),
    };
  }

  @Post('branches/:branchId/ai-whatsapp/qr/disconnect')
  async disconnectWhatsAppQr(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.saas.assertModuleEntitled(session.organization.id, branchId, 'whatsapp_ia');
    return {
      requestId: req.requestId ?? 'req-wa-qr-disc',
      ...(await this.aiWhatsapp.disconnectWhatsAppQr(
        session.organization.id,
        branchId,
        this.toActor(session),
      )),
    };
  }

  // ---------- Fase 13 · Pagos del restaurante (Mercado Pago) y CFDI 4.0 ----------

  @Get('branches/:branchId/payments-cfdi')
  getPaymentsCfdiOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-pay-cfdi-overview',
      ...this.paymentsCfdi.getBranchOverview(session, branchId),
    };
  }

  @Patch('branches/:branchId/payments-cfdi/merchant-config')
  updateMerchantPaymentConfig(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: UpdateMerchantPaymentConfigInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-mp-cfg',
      merchantConfig: this.paymentsCfdi.updateMerchantConfig(session, branchId, body),
    };
  }

  @Post('branches/:branchId/payments-cfdi/mercadopago/intents')
  createMercadoPagoIntent(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateMercadoPagoIntentInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-mp-intent',
      intent: this.paymentsCfdi.createPaymentIntent(session, branchId, body),
    };
  }

  @Post('branches/:branchId/payments-cfdi/mercadopago/intents/:intentId/browser-return')
  recordMercadoPagoBrowserReturn(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('intentId') intentId: string,
    @Body() body: { status: 'success' | 'pending' | 'failure' },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-mp-return',
      ...this.paymentsCfdi.recordBrowserReturn(
        session,
        branchId,
        intentId,
        body?.status ?? 'success',
      ),
    };
  }

  @Post('branches/:branchId/payments-cfdi/mercadopago/sign-sandbox-webhook')
  signSandboxMercadoPagoWebhook(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: MercadoPagoWebhookPayload,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-mp-sign',
      ...this.paymentsCfdi.signSandboxWebhook(session, branchId, body),
    };
  }

  @Post('webhooks/mercadopago/:branchId')
  handleMercadoPagoWebhook(
    @Param('branchId') branchId: string,
    @Headers('x-signature') signatureHeader: string | undefined,
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: MercadoPagoWebhookPayload,
    @Req() req: RequestWithId,
  ) {
    const session = authHeader ? this.requireSession(authHeader) : undefined;
    return {
      requestId: req.requestId ?? 'req-mp-webhook',
      ...this.paymentsCfdi.processMercadoPagoWebhook(
        branchId,
        body,
        signatureHeader,
        session,
      ),
    };
  }

  @Post('branches/:branchId/payments-cfdi/mercadopago/intents/:intentId/refund')
  refundMercadoPagoIntent(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('intentId') intentId: string,
    @Body() body: { reason?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-mp-refund',
      intent: this.paymentsCfdi.refundMercadoPagoIntent(
        session,
        branchId,
        intentId,
        body?.reason ?? 'Reembolso Mercado Pago sandbox',
      ),
    };
  }

  @Patch('branches/:branchId/payments-cfdi/taxpayer-config')
  updateCfdiTaxpayerConfig(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: UpdateTaxpayerConfigInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-cfdi-cfg',
      taxpayerConfig: this.paymentsCfdi.updateTaxpayerConfig(session, branchId, body),
    };
  }

  @Post('branches/:branchId/payments-cfdi/cfdi/individual')
  @RequiresPac()
  stampIndividualCfdi(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: StampIndividualCfdiInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-cfdi-ind',
      ...this.paymentsCfdi.stampIndividualCfdi(session, branchId, body),
    };
  }

  @Post('branches/:branchId/payments-cfdi/cfdi/:invoiceId/verify-pac')
  @RequiresPac()
  verifyPendingPacInvoice(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('invoiceId') invoiceId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-cfdi-verify',
      ...this.paymentsCfdi.verifyPendingPacInvoice(session, branchId, invoiceId),
    };
  }

  @Post('branches/:branchId/payments-cfdi/cfdi/:invoiceId/cancel')
  @RequiresPac()
  cancelCfdiInvoice(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('invoiceId') invoiceId: string,
    @Body() body: { reason?: '01' | '02' | '03' | '04' },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-cfdi-cancel',
      invoice: this.paymentsCfdi.cancelCfdi(
        session,
        branchId,
        invoiceId,
        body?.reason ?? '02',
      ),
    };
  }

  @Post('branches/:branchId/payments-cfdi/cfdi/:invoiceId/substitute')
  @RequiresPac()
  substituteCfdiInvoice(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('invoiceId') invoiceId: string,
    @Body()
    body: {
      recipientRfc: string;
      recipientName: string;
      recipientPostalCode: string;
      recipientRegimenFiscal: '601' | '605' | '612' | '616' | '621' | '626';
      usoCfdi: 'G03' | 'S01' | 'CP01' | 'P01' | 'D01';
    },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-cfdi-sub',
      ...this.paymentsCfdi.substituteCfdi(session, branchId, invoiceId, body),
    };
  }

  @Post('branches/:branchId/payments-cfdi/cfdi/global')
  @RequiresPac()
  issueGlobalCfdi(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { periodicity?: '01' | '02' | '03' | '04' },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    return {
      requestId: req.requestId ?? 'req-cfdi-global',
      ...this.paymentsCfdi.issueGlobalCfdi(
        session,
        branchId,
        body?.periodicity ?? '01',
      ),
    };
  }

  @Get('public/self-invoice/:ticketToken')
  @RequiresPac()
  lookupPublicSelfInvoiceTicket(
    @Param('ticketToken') ticketToken: string,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-self-inv-lookup',
      ticket: this.paymentsCfdi.lookupSelfInvoiceTicket(ticketToken),
    };
  }

  @Post('public/self-invoice')
  @RequiresPac()
  issuePublicSelfInvoice(
    @Body() body: SelfInvoiceInput,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-self-inv-issue',
      invoice: this.paymentsCfdi.selfInvoiceByTicket(body),
    };
  }

  // ---------- Fase 14 · Suscripciones SaaS y Panel /plataforma ----------

  @Get('public/saas/plans')
  getPublicSaasPlans(@Req() req: RequestWithId) {
    return {
      requestId: req.requestId ?? 'req-saas-plans',
      ...this.saas.getPublicPlansAndPolicy(),
    };
  }

  @Post('public/saas/register')
  registerSelfServiceRestaurant(
    @Body() body: SelfServiceRegisterInput,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-saas-reg',
      ...this.saas.registerSelfService(body),
    };
  }

  @Get('saas/subscription')
  getTenantSubscription(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-saas-sub',
      ...this.saas.getTenantBillingOverview(session),
    };
  }

  @Post('saas/subscription/change-plan')
  changeTenantPlan(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: ChangeSubscriptionPlanInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-saas-change',
      ...this.saas.changePlan(session, body),
    };
  }

  @Post('saas/subscription/cancel')
  cancelTenantSubscription(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: { immediate?: boolean },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-saas-cancel',
      ...this.saas.cancelSubscription(session, Boolean(body?.immediate)),
    };
  }

  @Post('saas/subscription/reactivate')
  reactivateTenantSubscription(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-saas-reactivate',
      ...this.saas.reactivateSubscription(session),
    };
  }

  @Get('saas/subscription/export')
  exportTenantSubscriptionData(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-saas-export',
      exportBundle: this.saas.exportTenantData(session),
    };
  }

  @Post('saas/mercadopago/checkout')
  async mercadoPagoCheckout(
    @Headers('authorization') auth: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Body() body: MercadoPagoCheckoutInput,
  ) {
    return this.mpBilling.checkout(this.requireSession(auth), body, origin);
  }

  @Post('saas/mercadopago/change-plan')
  async mercadoPagoChangePlan(
    @Headers('authorization') auth: string | undefined,
    @Body() body: MercadoPagoCheckoutInput,
  ) {
    return { subscription: await this.mpBilling.changePlan(this.requireSession(auth), body) };
  }

  @Post('saas/mercadopago/cancel')
  async mercadoPagoCancel(@Headers('authorization') auth: string | undefined) {
    return { subscription: await this.mpBilling.cancel(this.requireSession(auth)) };
  }

  @Post('saas/mercadopago/sync')
  async mercadoPagoSync(@Headers('authorization') auth: string | undefined) {
    return { subscription: await this.mpBilling.sync(this.requireSession(auth)) };
  }

  @Post('platform/mercadopago/test')
  testMercadoPago(@Headers('authorization') auth: string | undefined) {
    return this.mpBilling.testConnection(auth);
  }

  /** Avisos firmados por Mercado Pago sobre las suscripciones a Restia */
  @Post('webhooks/mercadopago-saas')
  @HttpCode(200)
  receiveMercadoPagoSaas(
    @Req() req: RequestWithId,
    @Headers('x-signature') signature: string | undefined,
    @Headers('x-request-id') requestId: string | undefined,
    @Body() body: { type?: string; data?: { id?: string | number } } | undefined,
  ) {
    const query = req.query as Record<string, unknown>;
    const text = (value: unknown) =>
      typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
    return this.mpBilling.receive({
      signature,
      requestId,
      dataId: text(query['data.id']) ?? text(body?.data?.id),
      topic: text(query.type) ?? text(body?.type),
    });
  }

  @Post('saas/stripe/:action')
  openSandboxStripe(@Headers('authorization') auth: string | undefined, @Param('action') action: string) {
    return this.saas.openSandbox(this.requireSession(auth), action);
  }

  @Post('webhooks/stripe')
  receiveSandboxStripe(@Req() req: RequestWithId & { rawBody?: Buffer }, @Headers('stripe-signature') signature?: string) {
    return this.saas.receiveStripe(req.rawBody, signature);
  }

  @Post('webhooks/stripe-test')
  handleStripeTestWebhook(
    @Body() body: StripeTestWebhookInput,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-stripe-wh',
      ...this.saas.simulateStripe(this.requireSession(req.headers.authorization), body),
    };
  }

  @Post('platform/auth/login')
  platformLogin(
    @Body() body: { email: string; password: string },
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-plat-login',
      ...this.saas.platformLoginStart(body?.email ?? '', body?.password ?? ''),
    };
  }

  @Post('platform/auth/verify-mfa')
  platformVerifyMfa(
    @Body() body: { challengeId: string; mfaCode: string },
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-plat-mfa',
      ...this.saas.platformVerifyMfa(body?.challengeId ?? '', body?.mfaCode ?? ''),
    };
  }

  @Get('platform/overview')
  getPlatformOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-plat-overview',
      ...this.saas.getPlatformOverview(authHeader),
    };
  }

  @Get('platform/backups')
  listPlatformBackups(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    this.saas.assertPlatformAdmin(authHeader);
    return { requestId: req.requestId ?? 'req-plat-backups', backups: this.backups.list() };
  }

  @Post('platform/backups')
  createPlatformBackup(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    this.saas.assertPlatformAdmin(authHeader);
    return { requestId: req.requestId ?? 'req-plat-backup', backup: this.backups.create() };
  }

  @Get('platform/backups/:name')
  downloadPlatformBackup(
    @Headers('authorization') authHeader: string | undefined,
    @Param('name') name: string,
    @Res() res: Response,
  ) {
    this.saas.assertPlatformAdmin(authHeader);
    const file = this.backups.read(name);
    res
      .set({
        'Content-Type': 'application/gzip',
        'Content-Disposition': `attachment; filename="${name}"`,
        'Cache-Control': 'no-store',
      })
      .send(file);
  }

  @Patch('platform/plans/:planCode')
  updatePlatformPlan(
    @Headers('authorization') authHeader: string | undefined,
    @Param('planCode') planCode: 'basico' | 'profesional' | 'premium_ia',
    @Body() body: UpdatePlanPriceInput,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-plat-plan',
      plan: this.saas.updatePlanVersion(authHeader, planCode, body),
    };
  }

  @Get('platform/ai')
  getPlatformAi(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-plat-ai',
      ai: this.aiProvider.getPlatformState(authHeader),
    };
  }

  @Patch('platform/ai')
  async updatePlatformAi(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: UpdateAiPlatformInput,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-plat-ai',
      ai: await this.aiProvider.updatePlatform(authHeader, body),
    };
  }

  @Get('platform/meta-signup')
  getPlatformMetaSignup(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    return this.metaSignup.platformState(authHeader, this.apiOrigin(req));
  }

  @Patch('platform/meta-signup')
  updatePlatformMetaSignup(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: UpdateMetaSignupInput,
    @Req() req: RequestWithId,
  ) {
    return this.metaSignup.updatePlatform(authHeader, body, this.apiOrigin(req));
  }

  @Patch('platform/payment-gateways')
  updatePlatformPaymentGateways(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: UpdateGlobalPaymentGatewayInput,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-plat-pay',
      globalPaymentConfig: this.saas.updateGlobalPaymentConfig(authHeader, body),
    };
  }

  @Post('platform/module-entitlements')
  upsertPlatformModuleEntitlement(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: UpsertModuleEntitlementInput,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-plat-ent',
      ...this.saas.upsertModuleEntitlement(authHeader, body),
    };
  }

  @Delete('platform/module-entitlements/:entitlementId')
  deletePlatformModuleEntitlement(
    @Headers('authorization') authHeader: string | undefined,
    @Param('entitlementId') entitlementId: string,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-plat-ent-del',
      ...this.saas.deleteModuleEntitlement(authHeader, entitlementId),
    };
  }

  @Post('platform/tenants/:organizationId/status')
  setPlatformTenantStatus(
    @Headers('authorization') authHeader: string | undefined,
    @Param('organizationId') organizationId: string,
    @Body() body: { status: 'active' | 'past_due' | 'canceled'; reason?: string },
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-plat-ten-st',
      ...this.saas.setTenantStatus(authHeader, organizationId, body.status, body.reason),
    };
  }

  @Delete('platform/tenants/:organizationId')
  deletePlatformTenant(
    @Headers('authorization') authHeader: string | undefined,
    @Param('organizationId') organizationId: string,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-plat-ten-del',
      ...this.saas.deleteTenant(authHeader, organizationId),
    };
  }

  // ---------- Fase 17B · Recursos Humanos (rh.base) ----------

  @Get('branches/:branchId/hr/overview')
  getHrOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.hr.getOverview(session, branchId, req.requestId ?? 'req-hr-ov');
  }

  @Post('branches/:branchId/hr/employers')
  createHrEmployer(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateHrEmployerInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-hr-emp-pat',
      ...this.hr.createEmployer(session, branchId, body),
    };
  }

  @Post('branches/:branchId/hr/employees')
  createHrEmployee(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateHrEmployeeInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-hr-emp',
      ...this.hr.createEmployee(session, branchId, body),
    };
  }

  @Post('branches/:branchId/hr/employees/:employmentId/salary')
  addHrSalaryChange(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('employmentId') employmentId: string,
    @Body() body: AddSalaryChangeInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-hr-sal',
      ...this.hr.addSalaryChange(session, branchId, employmentId, body),
    };
  }

  @Post('branches/:branchId/hr/employees/:employmentId/status')
  terminateOrRehireHrEmployee(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('employmentId') employmentId: string,
    @Body() body: TerminateOrRehireInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-hr-stat',
      ...this.hr.terminateOrRehire(session, branchId, employmentId, body),
    };
  }

  @Post('branches/:branchId/hr/employees/:employmentId/documents')
  uploadHrDocument(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('employmentId') employmentId: string,
    @Body() body: UploadHrDocumentInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-hr-doc',
      ...this.hr.uploadDocument(session, branchId, employmentId, body),
    };
  }

  @Post('branches/:branchId/hr/documents/:documentId/temporary-link')
  issueHrDocumentLink(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('documentId') documentId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-hr-doc-link',
      ...this.hr.issueTemporaryDocumentLink(session, branchId, documentId),
    };
  }

  @Delete('branches/:branchId/hr/documents/:documentId')
  deleteHrDocument(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('documentId') documentId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-hr-doc-del',
      ...this.hr.deleteDocument(session, branchId, documentId),
    };
  }

  // ---------- Fase 18 · Reloj Checador y Asistencia (rh.asistencia) ----------

  @Get('branches/:branchId/attendance/overview')
  getAttendanceOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Query('date') date: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.attendance.getOverview(
      session,
      branchId,
      date,
      req.requestId ?? 'req-att-ov',
    );
  }

  @Post('branches/:branchId/attendance/devices')
  registerKioskDevice(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: RegisterKioskDeviceInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-att-dev',
      ...this.attendance.registerDevice(session, branchId, body),
    };
  }

  @Post('branches/:branchId/attendance/employees/:employmentId/pin')
  setEmployeeAttendancePin(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('employmentId') employmentId: string,
    @Body() body: { pin?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-att-pin',
      ...this.attendance.setEmployeePin(session, branchId, employmentId, body?.pin ?? ''),
    };
  }

  @Post('branches/:branchId/attendance/adjustments')
  createAttendanceAdjustment(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateAttendanceAdjustmentInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-att-adj',
      ...this.attendance.createAdjustment(session, branchId, body),
    };
  }

  @Post('attendance/qr-clock')
  clockByDynamicQr(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: DynamicQrClockInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-att-qr',
      ...this.attendance.clockByDynamicQr(session, body),
    };
  }

  @Get('kiosk/attendance/status')
  getKioskAttendanceStatus(
    @Headers('x-kiosk-device-token') deviceToken: string | undefined,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-ksk-st',
      ...this.attendance.getKioskStatus(deviceToken ?? ''),
    };
  }

  @Post('kiosk/attendance/qr-challenge')
  issueKioskQrChallenge(
    @Headers('x-kiosk-device-token') deviceToken: string | undefined,
    @Body() body: { ttlSeconds?: number },
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-ksk-qr',
      ...this.attendance.issueDynamicQrChallenge(deviceToken ?? '', body?.ttlSeconds),
    };
  }

  @Post('kiosk/attendance/clock')
  clockByKioskPin(
    @Headers('x-kiosk-device-token') deviceToken: string | undefined,
    @Body() body: KioskClockInput,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-ksk-clk',
      ...this.attendance.clockByKioskPin(deviceToken ?? '', body),
    };
  }

  @Post('kiosk/attendance/sync-offline')
  syncKioskOfflineQueue(
    @Headers('x-kiosk-device-token') deviceToken: string | undefined,
    @Body() body: { events?: OfflineQueueEventInput[] },
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-ksk-sync',
      ...this.attendance.syncOfflineQueue(deviceToken ?? '', body?.events ?? []),
    };
  }

  // ---------- Fase 28A · Recetas → Costeo y Rentabilidad (recetas.costeo) ----------

  @Get('branches/:branchId/costing/overview')
  getCostingOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Query('periodMonth') periodMonth: string | undefined,
    @Query('channel') channel: 'mesa_domicilio' | 'tienda_propia' | 'plataformas' | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.costing.getOverview(
      session,
      branchId,
      periodMonth,
      channel,
      req.requestId ?? 'req-cost-ov',
    );
  }

  @Put('branches/:branchId/costing/budget')
  saveCostingBudget(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SaveCostingBudgetInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.costing.saveBudget(
      session,
      branchId,
      body,
      req.requestId ?? 'req-cost-save',
    );
  }

  // ---------- Fase 19 · Horarios laborales (rh.horarios) ----------

  @Get('branches/:branchId/hr/schedules/overview')
  getHrSchedulesOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.hrSchedules.getOverview(session, branchId, req.requestId ?? 'req-sch-ov');
  }

  @Post('branches/:branchId/hr/schedules')
  createHrSchedule(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateScheduleInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-sch-new',
      ...this.hrSchedules.createSchedule(session, branchId, body),
    };
  }

  @Post('branches/:branchId/hr/schedules/assignments')
  addHrShiftAssignment(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: AddShiftAssignmentInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-sch-asg',
      ...this.hrSchedules.addAssignment(session, branchId, body),
    };
  }

  @Post('branches/:branchId/hr/schedules/:scheduleId/publish')
  publishHrSchedule(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('scheduleId') scheduleId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-sch-pub',
      ...this.hrSchedules.publishSchedule(session, branchId, scheduleId),
    };
  }

  @Post('branches/:branchId/hr/schedules/swaps')
  requestHrShiftSwap(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateShiftSwapInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-sch-swp',
      ...this.hrSchedules.requestSwap(session, branchId, body),
    };
  }

  @Post('branches/:branchId/hr/schedules/swaps/:swapId/decide')
  decideHrShiftSwap(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('swapId') swapId: string,
    @Body() body: { decision: 'aprobado' | 'rechazado' },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-sch-swp-dec',
      ...this.hrSchedules.decideSwap(session, branchId, swapId, body.decision),
    };
  }

  // ---------- Fase 20 · Incidencias y vacaciones (rh.incidencias) ----------

  @Get('branches/:branchId/hr/incidents/overview')
  getHrIncidentsOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.hrIncidents.getOverview(session, branchId, req.requestId ?? 'req-inc-ov');
  }

  @Post('branches/:branchId/hr/incidents')
  createHrIncident(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateIncidentInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-inc-new',
      ...this.hrIncidents.createIncident(session, branchId, body),
    };
  }

  @Post('branches/:branchId/hr/incidents/:incidentId/decide')
  decideHrIncident(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('incidentId') incidentId: string,
    @Body() body: { decision: 'aprobado' | 'rechazado' },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-inc-dec',
      ...this.hrIncidents.decideIncident(session, branchId, incidentId, body.decision),
    };
  }

  @Post('branches/:branchId/hr/vacations')
  requestHrVacation(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateLeaveRequestInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-vac-new',
      ...this.hrIncidents.requestLeave(session, branchId, body),
    };
  }

  @Post('branches/:branchId/hr/vacations/:leaveId/action')
  decideOrCancelHrVacation(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('leaveId') leaveId: string,
    @Body() body: { action: 'aprobado' | 'rechazado' | 'cancelado' },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-vac-act',
      ...this.hrIncidents.decideOrCancelLeave(session, branchId, leaveId, body.action),
    };
  }

  // ---------- Fase 21A / 21B / 21C · Prenómina, Propinas, Nómina MX y CFDI 1.2 ----------

  @Get('branches/:branchId/hr/payroll/overview')
  getHrPayrollOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.hrPayroll.getOverview(session, branchId, req.requestId ?? 'req-pay-ov');
  }

  @Post('branches/:branchId/hr/payroll/tip-pools')
  createTipPool(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateTipPoolInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-tip-new',
      ...this.hrPayroll.createAndDistributeTipPool(session, branchId, body),
    };
  }

  @Post('branches/:branchId/hr/payroll/tip-pools/:tipPoolId/deliver')
  deliverTipPool(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('tipPoolId') tipPoolId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-tip-del',
      ...this.hrPayroll.markTipPoolDelivered(session, branchId, tipPoolId),
    };
  }

  @Post('branches/:branchId/hr/payroll/loans')
  createLoanAdvance(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateLoanAdvanceInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-ln-new',
      ...this.hrPayroll.createLoanAdvance(session, branchId, body),
    };
  }

  @Post('branches/:branchId/hr/payroll/periods')
  createPayrollPeriod(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreatePayrollPeriodInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-prp-new',
      ...this.hrPayroll.createAndCalculatePeriod(session, branchId, body),
    };
  }

  @Post('branches/:branchId/hr/payroll/periods/:periodId/recalculate')
  recalculatePayrollPeriod(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('periodId') periodId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-prp-rec',
      ...this.hrPayroll.recalculatePeriod(session, branchId, periodId),
    };
  }

  @Post('branches/:branchId/hr/payroll/periods/:periodId/authorize')
  authorizePayrollPeriod(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('periodId') periodId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-prp-auth',
      ...this.hrPayroll.authorizePeriod(session, branchId, periodId),
    };
  }

  @Post('branches/:branchId/hr/payroll/receipts/:receiptId/stamp-sandbox')
  @RequiresPac()
  stampPayrollReceiptSandbox(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('receiptId') receiptId: string,
    @Body() body: { pacRequestId?: string; simulateTimeoutFirst?: boolean },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-prp-cfdi',
      ...this.hrPayroll.stampReceiptSandbox(session, branchId, receiptId, body),
    };
  }

  @Post('branches/:branchId/hr/payroll/receipts/:receiptId/substitute-cfdi')
  @RequiresPac()
  substitutePayrollReceiptCfdi(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('receiptId') receiptId: string,
    @Body() body: { reason?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-prp-sub',
      ...this.hrPayroll.substituteReceiptCfdi(
        session,
        branchId,
        receiptId,
        body?.reason || 'Sustitución fiscal documentada',
      ),
    };
  }

  @Post('branches/:branchId/hr/payroll/periods/:periodId/reconcile-finance')
  reconcilePayrollToFinance(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('periodId') periodId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-prp-fin',
      ...this.hrPayroll.reconcilePeriodToFinance(session, branchId, periodId),
    };
  }

  @Post('platform/support-access')
  grantPlatformSupportAccess(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: GrantSupportAccessInput,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-plat-sup',
      grant: this.saas.grantTemporarySupportAccess(authHeader, body),
    };
  }

  @Post('platform/support-access/:grantId/revoke')
  revokePlatformSupportAccess(
    @Headers('authorization') authHeader: string | undefined,
    @Param('grantId') grantId: string,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-plat-sup-rev',
      grant: this.saas.revokeSupportAccess(authHeader, grantId),
    };
  }

  @Get('audit')
  listAudit(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);

    return {
      requestId: req.requestId ?? 'req-audit',
      logs: this.store.listAuditLogs(session.organization.id),
    };
  }

  // ===== FASE 15 · SEGURIDAD, DESPLIEGUE DE PRUEBA Y RECUPERACIÓN =====

  @Get('health/live')
  healthLive(@Req() req: RequestWithId) {
    return {
      requestId: req.requestId ?? 'req-health-live',
      ...this.ops.getHealthLive(),
    };
  }

  @Get('health/ready')
  healthReady(@Req() req: RequestWithId) {
    return {
      requestId: req.requestId ?? 'req-health-ready',
      ...(testShortcutsAllowed()
        ? this.ops.getHealthReady()
        : { ...this.ops.getHealthLive(), ready: true }),
    };
  }

  @Get('ops/overview')
  @TestOnly()
  getOpsOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    return {
      requestId: req.requestId ?? 'req-ops-overview',
      ...this.ops.getOverview(),
    };
  }

  @Post('ops/backups/create')
  @TestOnly()
  createOpsBackup(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    return {
      requestId: req.requestId ?? 'req-ops-backup',
      backup: this.ops.createEncryptedBackup(this.toActor(session)),
    };
  }

  @Post('ops/backups/:backupId/restore-drill')
  @TestOnly()
  runOpsRestoreDrill(
    @Headers('authorization') authHeader: string | undefined,
    @Param('backupId') backupId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    return {
      requestId: req.requestId ?? 'req-ops-restore-drill',
      drill: this.ops.runRestoreDrill(backupId, this.toActor(session)),
    };
  }

  @Post('ops/resilience/simulate')
  @TestOnly()
  simulateOpsResilience(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    return {
      requestId: req.requestId ?? 'req-ops-resilience',
      simulation: this.ops.simulateResilience(this.toActor(session)),
    };
  }

  @Post('ops/benchmarks/load-test')
  @TestOnly()
  async runOpsLoadBenchmark(
    @Headers('authorization') authHeader: string | undefined,
    @Body()
    body: {
      companies?: number;
      operatorsPerCompany?: number;
      roundsPerOperator?: number;
    },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    return {
      requestId: req.requestId ?? 'req-ops-benchmark',
      benchmark: await this.ops.runLoadBenchmark(body ?? {}, this.toActor(session)),
    };
  }

  @Post('ops/deployments/rollback')
  @TestOnly()
  rollbackOpsDeployment(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: { reason?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    return {
      requestId: req.requestId ?? 'req-ops-rollback',
      deployment: this.ops.rollbackDeployment(body?.reason ?? '', this.toActor(session)),
    };
  }

  // ===== FASE 16 · PILOTO ESCALONADO MAZATLÁN Y SALIDA COMERCIAL =====

  @Get('pilot/overview')
  @TestOnly()
  getPilotOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    return {
      requestId: req.requestId ?? 'req-pilot-overview',
      ...this.pilot.getOverview(),
    };
  }

  @Post('pilot/restaurants')
  @TestOnly()
  addPilotRestaurant(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: CreatePilotRestaurantInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    return {
      requestId: req.requestId ?? 'req-pilot-add',
      restaurant: this.pilot.addPilotRestaurant(body, this.toActor(session)),
    };
  }

  @Patch('pilot/restaurants/:pilotId/stage')
  @TestOnly()
  updatePilotRestaurant(
    @Headers('authorization') authHeader: string | undefined,
    @Param('pilotId') pilotId: string,
    @Body() body: UpdatePilotRestaurantInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    return {
      requestId: req.requestId ?? 'req-pilot-update',
      restaurant: this.pilot.updatePilotRestaurant(pilotId, body ?? {}, this.toActor(session)),
    };
  }

  @Post('pilot/incidents')
  @TestOnly()
  createPilotIncident(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: CreatePilotIncidentInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    return {
      requestId: req.requestId ?? 'req-pilot-inc',
      incident: this.pilot.createIncident(body, this.toActor(session)),
    };
  }

  @Patch('pilot/incidents/:incidentId/resolve')
  @TestOnly()
  resolvePilotIncident(
    @Headers('authorization') authHeader: string | undefined,
    @Param('incidentId') incidentId: string,
    @Body() body: { resolutionNote?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    return {
      requestId: req.requestId ?? 'req-pilot-inc-res',
      incident: this.pilot.resolveIncident(
        incidentId,
        body?.resolutionNote ?? '',
        this.toActor(session),
      ),
    };
  }

  @Post('pilot/e2e-shift-check')
  @TestOnly()
  runPilotEndToEndShiftCheck(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    return {
      requestId: req.requestId ?? 'req-pilot-e2e',
      validation: this.pilot.runEndToEndShiftCheck(this.toActor(session)),
    };
  }

  // ---------- Fase 22 · Portal del Empleado PWA (rh.portal) ----------

  @Post('portal-empleado/login')
  portalEmployeeLogin(
    @Body() body: PortalLoginInput,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-login',
      ...this.hrPortal.login(body),
    };
  }

  @Post('portal-empleado/logout')
  portalEmployeeLogout(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-logout',
      ...this.hrPortal.logout(portalToken),
    };
  }

  @Get('portal-empleado/me')
  portalEmployeeDashboard(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-me',
      ...this.hrPortal.getDashboard(portalToken),
    };
  }

  @Post('portal-empleado/step-up/request')
  portalRequestStepUp(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Body() body: { channel?: 'email' | 'sms' },
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-stepup-req',
      ...this.hrPortal.requestStepUp(portalToken, body?.channel ?? 'email'),
    };
  }

  @Post('portal-empleado/step-up/verify')
  portalVerifyStepUp(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Body() body: { challengeId?: string; code?: string },
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-stepup-ver',
      ...this.hrPortal.verifyStepUp(
        portalToken,
        body?.challengeId ?? '',
        body?.code ?? '',
      ),
    };
  }

  @Get('portal-empleado/sensitive-profile')
  portalGetSensitiveProfile(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-sens-get',
      profile: this.hrPortal.getSensitiveProfile(portalToken),
    };
  }

  @Post('portal-empleado/sensitive-profile')
  portalUpdateSensitiveProfile(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Body() body: PortalSensitiveUpdateInput,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-sens-upd',
      profile: this.hrPortal.updateSensitiveProfile(portalToken, body ?? {}),
    };
  }

  @Get('portal-empleado/receipts/:receiptId/download')
  portalDownloadReceipt(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Param('receiptId') receiptId: string,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-rec-dl',
      ...this.hrPortal.downloadOwnReceipt(portalToken, receiptId),
    };
  }

  @Get('portal-empleado/documents/:documentId/download')
  portalDownloadDocument(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Param('documentId') documentId: string,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-doc-dl',
      ...this.hrPortal.downloadOwnDocument(portalToken, documentId),
    };
  }

  @Get('portal-empleado/offboarding-delivery/:deliveryToken')
  portalGetOffboardingDelivery(
    @Param('deliveryToken') deliveryToken: string,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-offb-get',
      ...this.hrPortal.getOffboardingDelivery(deliveryToken),
    };
  }

  @Get('portal-empleado/offboarding-delivery/:deliveryToken/receipts/:receiptId')
  portalDownloadOffboardingReceipt(
    @Param('deliveryToken') deliveryToken: string,
    @Param('receiptId') receiptId: string,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-offb-dl',
      ...this.hrPortal.downloadOffboardingReceipt(deliveryToken, receiptId),
    };
  }

  @Post('portal-empleado/leave-requests')
  portalCreateLeaveRequest(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Body() body: PortalCreateLeaveInput,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-leave',
      ...this.hrPortal.createPortalLeaveRequest(portalToken, body),
    };
  }

  @Post('portal-empleado/corrections')
  portalCreateCorrection(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Body() body: PortalCreateCorrectionInput,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-corr',
      ...this.hrPortal.createCorrectionRequest(portalToken, body),
    };
  }

  @Post('portal-empleado/shift-swaps')
  portalCreateShiftSwap(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Body() body: PortalCreateSwapInput,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-swap',
      ...this.hrPortal.createPortalShiftSwap(portalToken, body),
    };
  }

  @Post('portal-empleado/announcements/:announcementId/read')
  portalReadAnnouncement(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Param('announcementId') announcementId: string,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-ann-read',
      ...this.hrPortal.markAnnouncementRead(portalToken, announcementId),
    };
  }

  @Post('portal-empleado/courses/:courseId/complete')
  portalCompleteCourse(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Param('courseId') courseId: string,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-portal-crs-done',
      ...this.hrPortal.completeCourse(portalToken, courseId),
    };
  }

  @Get('branches/:branchId/hr/portal/admin')
  getHrPortalAdminOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-hr-portal-admin',
      ...this.hrPortal.getAdminOverview(session, branchId),
    };
  }

  @Post('branches/:branchId/hr/portal/step-up/:challengeId/code')
  issueHrPortalStepUpCode(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('challengeId') challengeId: string,
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-hr-portal-code',
      ...this.hrPortal.issueStepUpCode(this.requireSession(authHeader), branchId, challengeId),
    };
  }

  @Post('branches/:branchId/hr/portal/announcements')
  createHrPortalAnnouncement(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body()
    body: {
      title?: string;
      body?: string;
      priority?: 'normal' | 'importante';
      allBranches?: boolean;
    },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-hr-portal-ann',
      ...this.hrPortal.createAnnouncement(session, branchId, {
        title: body?.title ?? '',
        body: body?.body ?? '',
        priority: body?.priority,
        allBranches: body?.allBranches,
      }),
    };
  }

  @Post('branches/:branchId/hr/portal/objectives')
  createHrPortalObjective(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body()
    body: {
      employmentId?: string;
      title?: string;
      targetLabel?: string;
      progressPercent?: number;
      dueDate?: string;
    },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-hr-portal-obj',
      ...this.hrPortal.createObjective(session, branchId, {
        employmentId: body?.employmentId ?? '',
        title: body?.title ?? '',
        targetLabel: body?.targetLabel ?? '',
        progressPercent: body?.progressPercent,
        dueDate: body?.dueDate ?? new Date().toISOString().slice(0, 10),
      }),
    };
  }

  @Post('branches/:branchId/hr/portal/courses')
  assignHrPortalCourse(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body()
    body: {
      employmentId?: string;
      title?: string;
      category?: string;
      durationMinutes?: number;
    },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-hr-portal-crs',
      ...this.hrPortal.assignCourse(session, branchId, {
        employmentId: body?.employmentId ?? '',
        title: body?.title ?? '',
        category: body?.category,
        durationMinutes: body?.durationMinutes,
      }),
    };
  }

  @Post('branches/:branchId/hr/portal/corrections/:correctionId/review')
  reviewHrPortalCorrection(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('correctionId') correctionId: string,
    @Body() body: { decision?: 'aprobada' | 'rechazada'; note?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-hr-portal-corr-rev',
      ...this.hrPortal.reviewCorrection(
        session,
        branchId,
        correctionId,
        body?.decision === 'rechazada' ? 'rechazada' : 'aprobada',
        body?.note,
      ),
    };
  }

  // ---------- Fases 51 y 52 · Equipos y Mantenimiento (equipos.mantenimiento) ----------

  @Get('branches/:branchId/equipment/overview')
  getEquipmentOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.equipment.getOverview(session, branchId, req.requestId ?? 'req-eq-ov');
  }

  @Post('branches/:branchId/equipment')
  createEquipment(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateEquipmentInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-eq-add',
      ...this.equipment.createEquipment(session, branchId, body),
    };
  }

  @Post('branches/:branchId/equipment/:equipmentId/qr')
  rotateOrRevokeEquipmentQr(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('equipmentId') equipmentId: string,
    @Body() body: { action?: 'revoke' | 'rotate' },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-eq-qr',
      ...this.equipment.rotateOrRevokeQr(
        session,
        branchId,
        equipmentId,
        body?.action === 'revoke' ? 'revoke' : 'rotate',
      ),
    };
  }

  @Post('branches/:branchId/equipment/:equipmentId/transfer')
  transferEquipment(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('equipmentId') equipmentId: string,
    @Body() body: { toBranchId?: string; toLocation?: string; reason?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-eq-tr',
      ...this.equipment.transferEquipment(session, branchId, equipmentId, {
        toBranchId: body?.toBranchId ?? branchId,
        toLocation: body?.toLocation ?? '',
        reason: body?.reason ?? '',
      }),
    };
  }

  @Post('branches/:branchId/equipment/plans')
  createMaintenancePlan(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateMaintenancePlanInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-mto-plan',
      ...this.equipment.createPlan(session, branchId, body),
    };
  }

  @Post('branches/:branchId/equipment/plans/run-scheduler')
  runMaintenanceScheduler(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { asOfDate?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-mto-sched',
      ...this.equipment.runPreventiveScheduler(session, branchId, body?.asOfDate),
    };
  }

  @Post('branches/:branchId/equipment/orders')
  createMaintenanceOrder(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: CreateMaintenanceOrderInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-mto-ord',
      ...this.equipment.createOrder(session, branchId, body),
    };
  }

  @Patch('branches/:branchId/equipment/orders/:orderId')
  updateMaintenanceOrder(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body() body: UpdateMaintenanceOrderInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-mto-upd',
      ...this.equipment.updateOrder(session, branchId, orderId, body ?? {}),
    };
  }

  @Get('public/equipment-qr/:qrToken')
  getPublicEquipmentQr(@Param('qrToken') qrToken: string, @Req() req: RequestWithId) {
    return {
      requestId: req.requestId ?? 'req-eq-pub',
      equipment: this.equipment.getPublicQrInfo(qrToken),
    };
  }

  @Post('public/equipment-qr/:qrToken/report')
  reportEquipmentFailureQr(
    @Param('qrToken') qrToken: string,
    @Body()
    body: { title?: string; diagnosis?: string; photoUrl?: string | null; reporterName?: string },
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-eq-pub-rep',
      ...this.equipment.reportFailureByQr(qrToken, {
        title: body?.title ?? '',
        diagnosis: body?.diagnosis,
        photoUrl: body?.photoUrl,
        reporterName: body?.reporterName,
      }),
    };
  }

  // ---------- Fase 37A · Facturama Multiemisor y CSD (fiscal.facturama) ----------

  @Get('fiscal/entities')
  getFiscalEntities(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.facturamaCsd.getOverview(session, req.requestId ?? 'req-fac-ov');
  }

  @Post('fiscal/entities')
  upsertFiscalEntity(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: UpsertFiscalEntityInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-fac-ent',
      ...this.facturamaCsd.upsertEntity(session, body),
    };
  }

  @Post('fiscal/entities/:entityId/csd-sandbox')
  @RequiresPac()
  uploadFacturamaCsdSandbox(
    @Headers('authorization') authHeader: string | undefined,
    @Param('entityId') entityId: string,
    @Body() body: UploadFacturamaCsdInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-fac-csd',
      ...this.facturamaCsd.uploadCsdSandbox(session, entityId, body),
    };
  }

  // ---------- Fase 34 · Motor Contable, Catálogo y Apertura CSV ----------

  @Get('accounting/overview')
  getAccountingOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Query('entityId') entityId: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.accounting.getOverview(session, entityId, req.requestId ?? 'req-acc-ov');
  }

  @Post('accounting/accounts')
  createAccountingAccount(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: CreateAccountInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-acc-add',
      ...this.accounting.createAccount(session, body),
    };
  }

  @Patch('accounting/accounts/:accountId/active')
  toggleAccountingAccount(
    @Headers('authorization') authHeader: string | undefined,
    @Param('accountId') accountId: string,
    @Body() body: { active?: boolean },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-acc-tog',
      ...this.accounting.toggleAccountActive(session, accountId, Boolean(body?.active)),
    };
  }

  @Patch('accounting/periods/:periodId/status')
  setAccountingPeriodStatus(
    @Headers('authorization') authHeader: string | undefined,
    @Param('periodId') periodId: string,
    @Body() body: { status?: 'abierto' | 'cerrado' },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-acc-per',
      ...this.accounting.setPeriodStatus(
        session,
        periodId,
        body?.status === 'cerrado' ? 'cerrado' : 'abierto',
      ),
    };
  }

  @Post('accounting/opening-balance/validate')
  validateOpeningBalance(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: ImportOpeningBalanceInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-acc-op-val',
      ...this.accounting.validateOpeningBalance(session, body),
    };
  }

  @Post('accounting/opening-balance/commit')
  commitOpeningBalance(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: ImportOpeningBalanceInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-acc-op-com',
      ...this.accounting.commitOpeningBalance(session, body),
    };
  }

  // ---------- Fase 35 · Pólizas manuales y automáticas ----------

  @Get('accounting/journals')
  getAccountingJournals(
    @Headers('authorization') authHeader: string | undefined,
    @Query('entityId') entityId: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.accounting.getJournalsOverview(
      session,
      entityId,
      req.requestId ?? 'req-acc-je-ov',
    );
  }

  @Post('accounting/journals')
  createJournalEntry(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: CreateJournalEntryInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-acc-je-add',
      ...this.accounting.createJournalEntry(session, body),
    };
  }

  @Post('accounting/journals/:entryId/post')
  postJournalEntry(
    @Headers('authorization') authHeader: string | undefined,
    @Param('entryId') entryId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-acc-je-post',
      ...this.accounting.postJournalEntry(session, entryId),
    };
  }

  @Patch('accounting/journals/:entryId')
  updateJournalConcept(
    @Headers('authorization') authHeader: string | undefined,
    @Param('entryId') entryId: string,
    @Body() body: { concept?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-acc-je-upd',
      ...this.accounting.updateJournalConcept(session, entryId, body?.concept ?? ''),
    };
  }

  @Delete('accounting/journals/:entryId')
  deleteDraftJournalEntry(
    @Headers('authorization') authHeader: string | undefined,
    @Param('entryId') entryId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-acc-je-del',
      ...this.accounting.deleteDraftJournalEntry(session, entryId),
    };
  }

  @Post('accounting/journals/:entryId/reverse')
  reverseJournalEntry(
    @Headers('authorization') authHeader: string | undefined,
    @Param('entryId') entryId: string,
    @Body() body: { reason?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-acc-je-rev',
      ...this.accounting.reverseJournalEntry(session, entryId, body?.reason ?? ''),
    };
  }

  @Post('accounting/events')
  processAccountingEvent(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: ProcessAccountingEventInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-acc-ev',
      ...this.accounting.processAccountingEvent(session, body),
    };
  }

  // ---------- Fase 36 · Libro diario, mayor y auxiliares ----------

  @Get('accounting/books')
  getAccountingBooks(
    @Headers('authorization') authHeader: string | undefined,
    @Query('entityId') entityId: string | undefined,
    @Query('dateFrom') dateFrom: string | undefined,
    @Query('dateTo') dateTo: string | undefined,
    @Query('folio') folio: string | undefined,
    @Query('accountCode') accountCode: string | undefined,
    @Query('thirdPartyRfc') thirdPartyRfc: string | undefined,
    @Query('cfdiUuid') cfdiUuid: string | undefined,
    @Query('branchId') branchId: string | undefined,
    @Query('costCenterCode') costCenterCode: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.accounting.getBooksOverview(
      session,
      { entityId, dateFrom, dateTo, folio, accountCode, thirdPartyRfc, cfdiUuid, branchId, costCenterCode },
      req.requestId ?? 'req-acc-books',
    );
  }

  @Get('accounting/books/export-csv')
  exportAccountingBooksCsv(
    @Headers('authorization') authHeader: string | undefined,
    @Query('entityId') entityId: string | undefined,
    @Query('dateFrom') dateFrom: string | undefined,
    @Query('dateTo') dateTo: string | undefined,
    @Query('accountCode') accountCode: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-acc-csv',
      ...this.accounting.exportBooksCsv(session, { entityId, dateFrom, dateTo, accountCode }),
    };
  }

  // ── Fase 41 · Balanza de comprobación multinivel ─────────────────────────

  @Get('accounting/trial-balance')
  getTrialBalance(
    @Headers('authorization') authHeader: string | undefined,
    @Query('entityId') entityId: string | undefined,
    @Query('dateFrom') dateFrom: string | undefined,
    @Query('dateTo') dateTo: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.accounting.getTrialBalance(
      session,
      { entityId, dateFrom, dateTo },
      req.requestId ?? 'req-acc-tb',
    );
  }

  @Get('accounting/trial-balance/export-csv')
  exportTrialBalanceCsv(
    @Headers('authorization') authHeader: string | undefined,
    @Query('entityId') entityId: string | undefined,
    @Query('dateFrom') dateFrom: string | undefined,
    @Query('dateTo') dateTo: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-acc-tb-csv',
      ...this.accounting.exportTrialBalanceCsv(session, { entityId, dateFrom, dateTo }),
    };
  }

  // ── Fase 42 · Estados financieros (BG, ER, Flujo, Capital) ───────────────

  @Get('accounting/financial-statements')
  getFinancialStatements(
    @Headers('authorization') authHeader: string | undefined,
    @Query('entityId') entityId: string | undefined,
    @Query('dateFrom') dateFrom: string | undefined,
    @Query('dateTo') dateTo: string | undefined,
    @Query('markReviewed') markReviewed: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.accounting.getFinancialStatements(
      session,
      { entityId, dateFrom, dateTo, markReviewed: markReviewed === 'true' },
      req.requestId ?? 'req-acc-fs',
    );
  }

  @Get('accounting/financial-statements/export-csv')
  exportFinancialStatementsCsv(
    @Headers('authorization') authHeader: string | undefined,
    @Query('entityId') entityId: string | undefined,
    @Query('dateFrom') dateFrom: string | undefined,
    @Query('dateTo') dateTo: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-acc-fs-csv',
      ...this.accounting.exportFinancialStatementsCsv(session, { entityId, dateFrom, dateTo }),
    };
  }

  // ── Fase 37C · Ciclo fiscal avanzado, nómina y libro de timbres ──────────

  @Get('fiscal/cycle/overview')
  getFiscalCycleOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Query('branchId') branchId: string,
    @Query('entityRfc') entityRfc: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.fiscalCycle.getOverview(
      session,
      branchId,
      entityRfc,
      req.requestId ?? 'req-fc-ov',
    );
  }

  @Post('fiscal/cycle/stamps/top-up')
  @RequiresPac()
  topUpFiscalStamps(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: TopUpStampsInput & { branchId: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-fc-topup',
      ...this.fiscalCycle.topUpStamps(session, body.branchId, body),
    };
  }

  @Post('fiscal/cycle/stamps/reconcile')
  @RequiresPac()
  reconcileFiscalStamps(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: ReconcileStampsInput & { branchId: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-fc-rec',
      ...this.fiscalCycle.reconcileStamps(session, body.branchId, body),
    };
  }

  @Post('fiscal/cycle/stamps/reserve')
  @RequiresPac()
  reserveFiscalStamp(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: ReserveStampInput & { branchId: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-fc-res',
      ...this.fiscalCycle.reserveOneStamp(session, body.branchId, body),
    };
  }

  @Post('fiscal/cycle/stamps/reservations/:reservationId/release')
  releaseFiscalStampReservation(
    @Headers('authorization') authHeader: string | undefined,
    @Param('reservationId') reservationId: string,
    @Body() body: { branchId: string; notes?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-fc-rel',
      ...this.fiscalCycle.releaseReservation(
        session,
        body.branchId,
        reservationId,
        body.notes,
      ),
    };
  }

  @Get('fiscal/cycle/global-preview')
  previewFiscalGlobalV3(
    @Headers('authorization') authHeader: string | undefined,
    @Query('branchId') branchId: string,
    @Query('periodicity') periodicity: '01' | '02' | '03' | '04' = '01',
    @Query('periodLabel') periodLabel = '',
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.fiscalCycle.previewGlobalV3(
      session,
      branchId,
      periodicity,
      periodLabel,
      req.requestId ?? 'req-fc-gprev',
    );
  }

  @Post('fiscal/cycle/global-corrections')
  @RequiresPac()
  requestGlobalTicketCorrection(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: RequestGlobalCorrectionInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-fc-gcor',
      ...this.fiscalCycle.requestGlobalTicketCorrection(session, body),
    };
  }

  @Post('fiscal/cycle/payment-complements')
  @RequiresPac()
  createFiscalPaymentComplement(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: CreatePaymentComplementInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-fc-pc',
      ...this.fiscalCycle.createPaymentComplement(session, body),
    };
  }

  @Post('fiscal/cycle/credit-notes')
  @RequiresPac()
  createFiscalCreditNote(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: CreateCreditNoteInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-fc-nc',
      ...this.fiscalCycle.createCreditNote(session, body),
    };
  }

  @Post('fiscal/cycle/cancellations')
  @RequiresPac()
  requestFiscalCancellationWorkflow(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: RequestCancellationWorkflowInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-fc-can',
      ...this.fiscalCycle.requestCancellationWorkflow(session, body),
    };
  }

  @Post('fiscal/cycle/payroll-stamps')
  @RequiresPac()
  stampFiscalPayrollReceipt(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: StampPayrollReceiptInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-fc-nom',
      ...this.fiscalCycle.stampPayrollReceipt(session, body),
    };
  }

  // ── Fase 37D · Bóveda CFDI recibidos/emitidos y conector SAT separado ────

  @Get('fiscal/vault/overview')
  getCfdiVaultOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Query('branchId') branchId: string,
    @Query('entityRfc') entityRfc: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.cfdiVault.getOverview(
      session,
      branchId,
      entityRfc,
      req.requestId ?? 'req-vault-ov',
    );
  }

  @Post('fiscal/vault/import-xml')
  importCfdiVaultXml(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: ImportCfdiXmlInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-vault-xml',
      ...this.cfdiVault.importXml(session, body),
    };
  }

  @Post('fiscal/vault/missing-xml')
  registerMissingCfdiXml(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: RegisterMissingXmlInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-vault-miss',
      ...this.cfdiVault.registerMissingXml(session, body),
    };
  }

  @Post('fiscal/vault/:recordId/approve')
  approveCfdiVaultRecord(
    @Headers('authorization') authHeader: string | undefined,
    @Param('recordId') recordId: string,
    @Body() body: { notes?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-vault-app',
      ...this.cfdiVault.approveRecord(session, recordId, body?.notes),
    };
  }

  @Post('fiscal/vault/sat-connector')
  @RequiresPac()
  configureSatDownloadConnector(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: ConfigureSatDownloadInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-vault-satcfg',
      ...this.cfdiVault.configureSatDownload(session, body),
    };
  }

  @Post('fiscal/vault/sat-requests')
  @RequiresPac()
  createSatDownloadBatchRequest(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: CreateSatDownloadRequestInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-vault-satreq',
      ...this.cfdiVault.createSatDownloadRequest(session, body),
    };
  }

  // ── Fase 38 · Bancos y conciliación ──────────────────────────────────────

  @Get('accounting/bank-reconciliation/overview')
  getBankReconciliationOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Query('bankAccountId') bankAccountId: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.bankRecon.getOverview(
      session,
      bankAccountId || 'default',
      req.requestId ?? 'req-bank-ov',
    );
  }

  @Post('accounting/bank-reconciliation/import-csv')
  importBankCsv(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: ImportBankCsvInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-bank-imp',
      ...this.bankRecon.importCsv(session, body),
    };
  }

  @Post('accounting/bank-reconciliation/bridge-settle')
  reconcileBankBridge(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: ReconcileBridgeSettlementInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-bank-br',
      ...this.bankRecon.reconcileBridgeSettlement(session, body),
    };
  }

  @Post('accounting/bank-reconciliation/candidates')
  findBankCandidates(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: { bankAccountId?: string; txDate: string; amountCents: number },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-bank-cand',
      ...this.bankRecon.findCandidates(
        session,
        body.bankAccountId || 'default',
        body.txDate,
        body.amountCents,
      ),
    };
  }

  // ── Fase 43 · Impuestos y obligaciones fiscales ──────────────────────────

  @Get('accounting/tax/overview')
  getTaxObligationsOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Query('entityRfc') entityRfc: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.taxWorkpapers.getOverview(
      session,
      entityRfc,
      req.requestId ?? 'req-tax-ov',
    );
  }

  @Post('accounting/tax/rules')
  saveTaxRule(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: SaveTaxRuleInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-tax-rule',
      ...this.taxWorkpapers.saveRule(session, body),
    };
  }

  @Post('accounting/tax/workpapers')
  generateTaxWorkpaper(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: GenerateTaxWorkpaperInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-tax-wp',
      ...this.taxWorkpapers.generateWorkpaper(session, body),
    };
  }

  @Post('accounting/tax/workpapers/:workpaperId/approve')
  approveTaxWorkpaper(
    @Headers('authorization') authHeader: string | undefined,
    @Param('workpaperId') workpaperId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-tax-app',
      ...this.taxWorkpapers.approveWorkpaper(session, workpaperId),
    };
  }

  // ── Fase 39 · Cartera de clientes y proveedores (CxC / CxP) ──────────────

  @Get('accounting/portfolio/overview')
  getPortfolioOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.portfolio.getOverview(session, req.requestId ?? 'req-port-ov');
  }

  @Post('accounting/portfolio/documents')
  createPortfolioDocument(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: CreatePortfolioDocumentInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-port-doc',
      ...this.portfolio.createDocument(session, body),
    };
  }

  @Post('accounting/portfolio/movements')
  applyPortfolioMovement(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: ApplyPortfolioMovementInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-port-mov',
      ...this.portfolio.applyMovement(session, body),
    };
  }

  @Post('accounting/portfolio/unapplied-payments')
  registerPortfolioUnappliedPayment(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: RegisterUnappliedPaymentInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-port-unapp',
      ...this.portfolio.registerUnappliedPayment(session, body),
    };
  }

  // ── Fases V3 40 y 44-50 · Activos y suite contable completa ──────────────

  @Get('accounting/suite/overview')
  getAccountingSuiteOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Query('entityId') entityId: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return this.accountingSuite.getOverview(session, entityId, req.requestId ?? 'req-suite-ov');
  }

  @Post('accounting/assets')
  createFixedAsset(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: CreateFixedAssetInput,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return { requestId: req.requestId ?? 'req-fa-add', ...this.fixedAssets.createAsset(session, body) };
  }

  @Post('accounting/assets/:assetId/depreciate')
  depreciateFixedAsset(
    @Headers('authorization') authHeader: string | undefined,
    @Param('assetId') assetId: string,
    @Body() body: { periodLabel: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return { requestId: req.requestId ?? 'req-fa-dep', ...this.fixedAssets.runMonthlyDepreciation(session, assetId, body.periodLabel) };
  }

  @Post('accounting/assets/:assetId/dispose')
  disposeFixedAsset(
    @Headers('authorization') authHeader: string | undefined,
    @Param('assetId') assetId: string,
    @Body() body: { status?: 'baja' | 'vendido' },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return { requestId: req.requestId ?? 'req-fa-dis', ...this.fixedAssets.disposeAsset(session, assetId, body?.status ?? 'baja') };
  }

  @Get('accounting/annex24/xml')
  exportAnnex24Xml(
    @Headers('authorization') authHeader: string | undefined,
    @Query('kind') kind: 'catalogo' | 'balanza' | 'polizas' = 'catalogo',
    @Query('entityId') entityId: string | undefined,
    @Query('periodLabel') periodLabel: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return { requestId: req.requestId ?? 'req-a24', ...this.accountingSuite.exportAnnex24Xml(session, kind, entityId, periodLabel) };
  }

  @Post('accounting/budgets')
  upsertAccountingBudget(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: { costCenterCode: string; periodLabel: string; accountCode: string; budgetedCents: number; actualCents?: number },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return { requestId: req.requestId ?? 'req-bdg', ...this.accountingSuite.upsertBudget(session, body) };
  }

  @Post('accounting/firms')
  grantAccountingFirmAccess(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: { firmName: string; contactEmail: string; entityRfc: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return { requestId: req.requestId ?? 'req-firm', ...this.accountingSuite.grantFirmAccess(session, body) };
  }

  @Post('accounting/ai-assistant')
  askAccountingAiReadOnly(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: { question: string; entityId?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return { requestId: req.requestId ?? 'req-ai-acc', ...this.accountingSuite.askReadOnlyAccountant(session, body.question, body.entityId) };
  }

  @Get('accounting/export-software')
  exportAccountingSoftware(
    @Headers('authorization') authHeader: string | undefined,
    @Query('target') target: 'contpaqi' | 'coi' | 'librepaq' | 'alegra' = 'contpaqi',
    @Query('entityId') entityId: string | undefined,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return { requestId: req.requestId ?? 'req-exp-sw', ...this.accountingSuite.exportForExternalSoftware(session, target, entityId) };
  }

  // ── Fases 69A–69K · Recepción, Driver GPS, PIN 4 dígitos, Rutas, Liquidación, Evaluación y ETA IA ──

  @Get('branches/:branchId/logistics/overview')
  getLogisticsOverview(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-log-ov',
      ...this.logistics.getOverview(session, branchId),
    };
  }

  @Patch('branches/:branchId/logistics/policy')
  updateLogisticsPolicy(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { requireDeliveryPin?: boolean; maxPinAttempts?: number; allowMultiStopRoutes?: boolean; shadowEtaEnabled?: boolean; origin?: GeoPoint | null; prepMinutes?: number },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    this.requireAdmin(session);
    return {
      requestId: req.requestId ?? 'req-log-pol',
      policy: this.logistics.updatePolicy(session, branchId, body ?? {}),
    };
  }

  @Post('branches/:branchId/logistics/dispatch/:orderId/handover')
  handoverOrderToDriver(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body() body: { driverUserId: string; driverName: string; forcePinForTest?: string },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-log-handover',
      ...this.logistics.handoverToDriver(session, branchId, orderId, body),
    };
  }

  @Post('branches/:branchId/logistics/trips/:tripId/deliver')
  confirmTripDelivery(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('tripId') tripId: string,
    @Body() body: { pin?: string; supervisorOverrideReason?: string; paymentMethod?: PaymentMethod },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-log-del',
      ...this.logistics.confirmDelivery(session, branchId, tripId, body),
    };
  }

  // ── App del repartidor y corte de su dinero ──

  @Get('branches/:branchId/driver/run')
  getDriverRun(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    return this.driverRun.getRun(this.requireSession(authHeader), branchId);
  }

  @Post('branches/:branchId/driver/location')
  recordDriverLocation(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { lat: number; lng: number; accuracyMeters?: number },
  ) {
    return this.driverRun.recordLocation(this.requireSession(authHeader), branchId, body);
  }

  @Post('branches/:branchId/driver/route')
  arrangeDriverRoute(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { firstTripId?: string },
  ) {
    return this.driverRun.arrange(this.requireSession(authHeader), branchId, body?.firstTripId);
  }

  @Post('branches/:branchId/driver/trips/:tripId/destination')
  setTripDestination(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Param('tripId') tripId: string,
    @Body() body: { lat: number; lng: number },
  ) {
    return this.driverRun.setDestination(this.requireSession(authHeader), branchId, tripId, body);
  }

  @Get('branches/:branchId/driver-cash')
  listDriverCash(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.auth.assertOperationalAction(session, 'caja.cobrar');
    return { drivers: this.driverRun.listCash(session.organization.id, branchId) };
  }

  @Post('branches/:branchId/driver-cash/cuts')
  closeDriverCut(
    @Headers('authorization') authHeader: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: DriverCutInput,
  ) {
    const session = this.requireSession(authHeader);
    this.assertBranchAccess(session, branchId);
    this.auth.assertOperationalAction(session, 'caja.cobrar');
    return this.driverRun.closeCut(
      session.organization.id,
      branchId,
      body,
      this.toActor(session),
      idempotencyKey,
    );
  }

  @Post('public/logistics/review/:branchId/:orderId')
  submitPublicOrderReview(
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body()
    body: {
      organizationId: string;
      orderFolio: string;
      foodScore: number;
      presentationScore: number;
      punctualityScore: number;
      deliveryScore?: number | null;
      comment?: string;
    },
    @Req() req: RequestWithId,
  ) {
    return {
      requestId: req.requestId ?? 'req-log-rev',
      ...this.logistics.submitOrderReview(
        body.organizationId,
        branchId,
        orderId,
        body.orderFolio,
        body,
      ),
    };
  }

  @Post('branches/:branchId/logistics/eta-shadow')
  evaluateShadowEta(
    @Headers('authorization') authHeader: string | undefined,
    @Param('branchId') branchId: string,
    @Body()
    body: {
      basePrepMinutes: number;
      estimatedQueueMinutes?: number;
      estimatedDispatchMinutes?: number;
      estimatedTransitMinutes?: number;
      baseIncludesQueue?: boolean;
    },
    @Req() req: RequestWithId,
  ) {
    const session = this.requireSession(authHeader);
    return {
      requestId: req.requestId ?? 'req-log-eta',
      prediction: this.logistics.evaluateShadowEta(session, branchId, body),
    };
  }

  // ── Infraestructura real PostgreSQL 16 + Redis 7 ─────────────────────────

  @Get('health/infra')
  async getInfraHealth() {
    return this.infra.healthCheck();
  }
}
