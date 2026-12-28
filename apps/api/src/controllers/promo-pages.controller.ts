import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import type { SavePromoInput } from '@mesa-norte/contracts';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service';
import { connectionOf } from '../common/connection';
import { PromoPagesService } from '../crm/promo-pages.service';
import { SaasBillingService } from '../saas/saas-billing.service';
import { crmManager } from './crm-manager';

/** Páginas de promociones de una sucursal */
@Controller('branches/:branchId/promo-pages')
export class PromoPagesController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(PromoPagesService) private readonly promos: PromoPagesService,
  ) {}

  private manager(authHeader: string | undefined, branchId: string) {
    return crmManager(this.auth, this.saas, authHeader, branchId);
  }

  @Get()
  list(@Headers('authorization') auth: string | undefined, @Param('branchId') branchId: string) {
    return this.promos.state(this.manager(auth, branchId).organizationId, branchId);
  }

  @Post()
  create(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SavePromoInput,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.promos.save(organizationId, branchId, null, body ?? {}, actor);
  }

  @Post('draft')
  @HttpCode(200)
  draft(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { brief?: unknown; couponCode?: unknown; endsOn?: unknown },
  ) {
    return this.promos.draft(this.manager(auth, branchId).organizationId, branchId, body ?? {});
  }

  @Patch(':id')
  update(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: SavePromoInput,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.promos.save(organizationId, branchId, id, body ?? {}, actor);
  }

  @Delete(':id')
  remove(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.promos.remove(organizationId, branchId, id, actor);
  }
}

/** Lo que abre el cliente, sin sesión */
@Controller('public/promo-pages')
export class PublicPromoPagesController {
  constructor(@Inject(PromoPagesService) private readonly promos: PromoPagesService) {}

  @Get(':slug')
  view(@Param('slug') slug: string) {
    return this.promos.publicPage(slug);
  }

  @Post(':slug/count')
  @HttpCode(200)
  count(@Param('slug') slug: string, @Body() body: { kind?: unknown }, @Req() req: Request) {
    return this.promos.count(slug, body?.kind, connectionOf(req));
  }
}
