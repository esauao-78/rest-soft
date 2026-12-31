import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccountingService } from './accounting/accounting.service';
import { BankReconciliationService } from './accounting/bank-reconciliation.service';
import { TaxWorkpapersService } from './accounting/tax-workpapers.service';
import { PortfolioService } from './accounting/portfolio.service';
import { FixedAssetsService } from './accounting/fixed-assets.service';
import { AccountingInvoicesService } from './accounting/accounting-invoices.service';
import { AccountingInvoicesController } from './controllers/accounting-invoices.controller';
import { AccountingSuiteV3Service } from './accounting/accounting-suite-v3.service';
import { AiProviderService } from './ai/ai-provider.service';
import { AiWhatsappService } from './ai/ai-whatsapp.service';
import { MetaSignupService } from './ai/meta-signup.service';
import { OwnerAssistantService } from './ai/owner-assistant.service';
import { OwnerReportService } from './ai/owner-report.service';
import { WhatsappInboxService } from './ai/whatsapp-inbox.service';
import { VoiceService } from './ai/voice.service';
import { AuthService } from './auth/auth.service';
import { CopilotActionsService } from './copilot/copilot-actions.service';
import { CopilotFactsService } from './copilot/copilot-facts.service';
import { CopilotController } from './copilot/copilot.controller';
import { CopilotService } from './copilot/copilot.service';
import { CashService } from './cash/cash.service';
import { SalesHistoryService } from './cash/sales-history.service';
import { DeliveryLogisticsService } from './delivery/delivery-logistics.service';
import { DriverRunService } from './delivery/driver-run.service';
import { CommerceService } from './commerce/commerce.service';
import { StoreDesignService } from './commerce/store-design.service';
import { StoreDirectoryService } from './commerce/store-directory.service';
import { StorePaymentsService } from './commerce/store-payments.service';
import { CostingService } from './costing/costing.service';
import { ApiController } from './controllers/api.controller';
import { FinanceController } from './controllers/finance.controller';
import { WhatsappSenderService } from './notifications/whatsapp-sender.service';
import { FormsController, PublicFormsController } from './controllers/forms.controller';
import { PromoPagesController, PublicPromoPagesController } from './controllers/promo-pages.controller';
import { MarketingController } from './controllers/marketing.controller';
import { OperationsController } from './controllers/operations.controller';
import { StockCountsService } from './inventory/stock-counts.service';
import { DataResetService } from './ops/data-reset.service';
import { AutomationsService } from './crm/automations.service';
import { PromoPagesService } from './crm/promo-pages.service';
import { FormsService } from './crm/forms.service';
import { CrmService } from './crm/crm.service';
import { CustomerInsightsService } from './crm/customer-insights.service';
import { ReservationChatService } from './crm/reservation-chat.service';
import { TasksService } from './crm/tasks.service';
import { EquipmentService } from './equipment/equipment.service';
import { ExpensesService } from './finance/expenses.service';
import { SuppliersService } from './finance/suppliers.service';
import { FinanceReportsService } from './finance/finance-reports.service';
import { TreasuryService } from './finance/treasury.service';
import { FinanceService } from './finance/finance.service';
import { AttendanceService } from './hr/attendance.service';
import { HrIncidentsService } from './hr/hr-incidents.service';
import { HrPayrollService } from './hr/hr-payroll.service';
import { HrPortalService } from './hr/hr-portal.service';
import { HrSchedulesService } from './hr/hr-schedules.service';
import { HrService } from './hr/hr.service';
import { InventoryService } from './inventory/inventory.service';
import { KdsService } from './kds/kds.service';
import { OrdersService } from './orders/orders.service';
import { BackupsService } from './ops/backups.service';
import { OpsService } from './ops/ops.service';
import { PilotService } from './pilot/pilot.service';
import { PaymentsCfdiService } from './payments-cfdi/payments-cfdi.service';
import { FacturamaCsdService } from './payments-cfdi/facturama-csd.service';
import { InvoicingController } from './controllers/invoicing.controller';
import { InvoicingService } from './invoicing/invoicing.service';
import { FiscalCycleService } from './payments-cfdi/fiscal-cycle.service';
import { CfdiVaultService } from './payments-cfdi/cfdi-vault.service';
import { PrintingService } from './printing/printing.service';
import { EmailController, PublicEmailController } from './controllers/email.controller';
import { EmailCampaignsService } from './crm/email-campaigns.service';
import { EmailService } from './crm/email.service';
import { CampaignsController, PublicCampaignsController } from './controllers/campaigns.controller';
import { CampaignResultsService } from './crm/campaign-results.service';
import { MessageCampaignsService } from './crm/message-campaigns.service';
import { SocialService } from './crm/social.service';
import { FlowsService } from './crm/flows.service';
import { FlowsController } from './controllers/flows.controller';
import { MercadoPagoBillingService } from './saas/mercadopago-billing.service';
import { SaasBillingService } from './saas/saas-billing.service';
import { SubscriptionGuard } from './saas/subscription.guard';
import { TenantStoreService } from './store/tenant-store.service';
import { PostgresRedisService } from './store/postgres-redis.service';

@Module({
  controllers: [FinanceController, AccountingInvoicesController, InvoicingController, MarketingController, FormsController, PublicFormsController, PromoPagesController, PublicPromoPagesController, EmailController, PublicEmailController, CampaignsController, PublicCampaignsController, FlowsController, CopilotController, OperationsController, ApiController],
  providers: [
    { provide: APP_GUARD, useClass: SubscriptionGuard },
    TenantStoreService,
    PostgresRedisService,
    AuthService,
    KdsService,
    OrdersService,
    CashService,
    DeliveryLogisticsService,
    DriverRunService,
    PrintingService,
    InventoryService,
    StockCountsService,
    FinanceService,
    ExpensesService,
    SuppliersService,
    TreasuryService,
    FinanceReportsService,
    SalesHistoryService,
    CrmService,
    CustomerInsightsService,
    TasksService,
    AutomationsService,
    FormsService,
    PromoPagesService,
    EmailService,
    EmailCampaignsService,
    SocialService,
    MessageCampaignsService,
    CampaignResultsService,
    FlowsService,
    ReservationChatService,
    WhatsappSenderService,
    CommerceService,
    StorePaymentsService,
    StoreDesignService,
    StoreDirectoryService,
    AiProviderService,
    AiWhatsappService,
    OwnerReportService,
    VoiceService,
    OwnerAssistantService,
    WhatsappInboxService,
    MetaSignupService,
    CopilotFactsService,
    CopilotActionsService,
    CopilotService,
    PaymentsCfdiService,
    InvoicingService,
    SaasBillingService,
    MercadoPagoBillingService,
    HrService,
    AttendanceService,
    HrSchedulesService,
    HrIncidentsService,
    HrPayrollService,
    HrPortalService,
    CostingService,
    EquipmentService,
    FacturamaCsdService,
    FiscalCycleService,
    CfdiVaultService,
    AccountingService,
    BankReconciliationService,
    TaxWorkpapersService,
    PortfolioService,
    FixedAssetsService,
    AccountingInvoicesService,
    AccountingSuiteV3Service,
    OpsService,
    BackupsService,
    DataResetService,
    PilotService,
  ],
})
export class AppModule {}
