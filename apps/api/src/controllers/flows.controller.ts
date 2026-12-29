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
import type { SaveFlowInput } from '@mesa-norte/contracts';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service';
import { publicApiOrigin, trustedWebOrigin } from '../common/web-origin';
import { EmailService } from '../crm/email.service';
import { FlowsService } from '../crm/flows.service';
import { SaasBillingService } from '../saas/saas-billing.service';
import { crmManager } from './crm-manager';

/** Automatizaciones visuales de una sucursal */
@Controller('branches/:branchId/flows')
export class FlowsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(FlowsService) private readonly flows: FlowsService,
    @Inject(EmailService) private readonly email: EmailService,
  ) {}

  private manager(authHeader: string | undefined, branchId: string) {
    return crmManager(this.auth, this.saas, authHeader, branchId);
  }

  @Get()
  list(@Headers('authorization') auth: string | undefined, @Param('branchId') branchId: string) {
    return this.flows.state(this.manager(auth, branchId).organizationId, branchId);
  }

  @Post()
  create(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SaveFlowInput,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.flows.save(organizationId, branchId, null, body ?? {}, actor);
  }

  @Patch(':id')
  update(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: SaveFlowInput,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.flows.save(organizationId, branchId, id, body ?? {}, actor);
  }

  @Patch(':id/enabled')
  toggle(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: { enabled?: unknown },
    @Req() req: Request,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    if (body?.enabled === true && this.email.connection(organizationId)) {
      // Las fotos y el enlace de baja de sus correos llevan la dirección de hoy
      this.email.refreshOrigins(organizationId, {
        api: publicApiOrigin(req),
        web: trustedWebOrigin(req.header('origin')),
      });
    }
    return this.flows.setEnabled(organizationId, branchId, id, body?.enabled, actor);
  }

  @Delete(':id')
  remove(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.flows.remove(organizationId, branchId, id, actor);
  }

  @Get(':id/enrollments')
  people(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    return this.flows.people(this.manager(auth, branchId).organizationId, branchId, id);
  }

  @Post(':id/enrollments')
  enroll(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: { customerId?: unknown },
  ) {
    return this.flows.enroll(this.manager(auth, branchId).organizationId, branchId, id, body?.customerId);
  }

  @Post(':id/enrollments/:enrollmentId/stop')
  @HttpCode(200)
  stop(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Param('enrollmentId') enrollmentId: string,
  ) {
    return this.flows.stop(this.manager(auth, branchId).organizationId, branchId, id, enrollmentId);
  }
}
