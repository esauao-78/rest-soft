import { Module } from '@nestjs/common';
import { AuthService } from './auth/auth.service';
import { CashService } from './cash/cash.service';
import { ApiController } from './controllers/api.controller';
import { KdsService } from './kds/kds.service';
import { OrdersService } from './orders/orders.service';
import { TenantStoreService } from './store/tenant-store.service';

@Module({
  controllers: [ApiController],
  providers: [TenantStoreService, AuthService, KdsService, OrdersService, CashService],
})
export class AppModule {}
