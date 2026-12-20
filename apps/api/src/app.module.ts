import { Module } from '@nestjs/common';
import { AiWhatsappService } from './ai/ai-whatsapp.service';
import { AuthService } from './auth/auth.service';
import { CashService } from './cash/cash.service';
import { CommerceService } from './commerce/commerce.service';
import { CostingService } from './costing/costing.service';
import { ApiController } from './controllers/api.controller';
import { CrmService } from './crm/crm.service';
import { FinanceService } from './finance/finance.service';
import { AttendanceService } from './hr/attendance.service';
import { HrService } from './hr/hr.service';
import { InventoryService } from './inventory/inventory.service';
import { KdsService } from './kds/kds.service';
import { OrdersService } from './orders/orders.service';
import { OpsService } from './ops/ops.service';
import { PilotService } from './pilot/pilot.service';
import { PaymentsCfdiService } from './payments-cfdi/payments-cfdi.service';
import { PrintingService } from './printing/printing.service';
import { SaasBillingService } from './saas/saas-billing.service';
import { TenantStoreService } from './store/tenant-store.service';

@Module({
  controllers: [ApiController],
  providers: [
    TenantStoreService,
    AuthService,
    KdsService,
    OrdersService,
    CashService,
    PrintingService,
    InventoryService,
    FinanceService,
    CrmService,
    CommerceService,
    AiWhatsappService,
    PaymentsCfdiService,
    SaasBillingService,
    HrService,
    AttendanceService,
    CostingService,
    OpsService,
    PilotService,
  ],
})
export class AppModule {}
