import { Module } from '@nestjs/common';
import { AuthService } from './auth/auth.service';
import { ApiController } from './controllers/api.controller';
import { OrdersService } from './orders/orders.service';
import { TenantStoreService } from './store/tenant-store.service';

@Module({
  controllers: [ApiController],
  providers: [TenantStoreService, AuthService, OrdersService],
})
export class AppModule {}
