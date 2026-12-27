import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type { SessionContext } from '@mesa-norte/contracts';
import { AuthService } from '../auth/auth.service';
import { InvoicingService } from '../invoicing/invoicing.service';

type Role = SessionContext['role'];
const CERTIFICATE: readonly Role[] = ['owner', 'manager'];
const MANAGE: readonly Role[] = [...CERTIFICATE, 'accounting'];
const ISSUE: readonly Role[] = [...MANAGE, 'cashier'];

type Body_<T> = T | undefined;

/** Facturas de cada sucursal, autofactura del cliente y cuenta de Restia con el proveedor */
@Controller()
export class InvoicingController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(InvoicingService) private readonly invoicing: InvoicingService,
  ) {}

  private access(authHeader: string | undefined, branchId: string, roles: readonly Role[]) {
    const session = this.auth.authenticateHeader(authHeader);
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal o pertenece a otra empresa.');
    }
    if (!roles.includes(session.role)) {
      throw new ForbiddenException('Tu puesto no tiene permiso para esta parte de facturación.');
    }
    return {
      orgId: session.organization.id,
      canManage: MANAGE.includes(session.role),
      actor: { userId: session.user.id, fullName: session.user.fullName },
    };
  }

  @Get('branches/:branchId/invoicing')
  overview(@Headers('authorization') auth: string | undefined, @Param('branchId') branchId: string) {
    const { orgId, canManage } = this.access(auth, branchId, ISSUE);
    return this.invoicing.overview(orgId, branchId, canManage);
  }

  @Put('branches/:branchId/invoicing/issuer')
  saveIssuer(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: Body_<Record<string, unknown>>,
  ) {
    const { orgId, actor } = this.access(auth, branchId, MANAGE);
    return this.invoicing.saveIssuer(orgId, branchId, body, actor);
  }

  @Put('branches/:branchId/invoicing/certificate')
  saveCertificate(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: Body_<Record<string, unknown>>,
  ) {
    const { orgId, actor } = this.access(auth, branchId, CERTIFICATE);
    return this.invoicing.saveCertificate(orgId, branchId, body, actor);
  }

  @Get('branches/:branchId/invoicing/sales')
  sales(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Query('date') date: string,
  ) {
    const { orgId } = this.access(auth, branchId, ISSUE);
    return { sales: this.invoicing.sales(orgId, branchId, date) };
  }

  @Post('branches/:branchId/invoicing/invoices')
  issue(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: Body_<Record<string, unknown>>,
  ) {
    const { orgId, actor } = this.access(auth, branchId, ISSUE);
    return this.invoicing.issueIndividual(orgId, branchId, body, actor);
  }

  @Get('branches/:branchId/invoicing/global')
  previewGlobal(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Query('period') period: string,
    @Query('date') date: string,
  ) {
    const { orgId } = this.access(auth, branchId, MANAGE);
    return this.invoicing.previewGlobal(orgId, branchId, period, date);
  }

  @Post('branches/:branchId/invoicing/global')
  issueGlobal(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: Body_<Record<string, unknown>>,
  ) {
    const { orgId, actor } = this.access(auth, branchId, MANAGE);
    return this.invoicing.issueGlobal(orgId, branchId, body, actor);
  }

  @Post('branches/:branchId/invoicing/invoices/:id/substitute')
  substitute(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: Body_<Record<string, unknown>>,
  ) {
    const { orgId, actor } = this.access(auth, branchId, MANAGE);
    return this.invoicing.substitute(orgId, branchId, id, body, actor);
  }

  @Post('branches/:branchId/invoicing/invoices/:id/cancel')
  @HttpCode(200)
  cancel(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: Body_<{ reason?: unknown }>,
  ) {
    const { orgId, actor } = this.access(auth, branchId, MANAGE);
    return this.invoicing.cancel(orgId, branchId, id, body?.reason, actor);
  }

  @Post('branches/:branchId/invoicing/invoices/:id/refresh')
  @HttpCode(200)
  refresh(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { orgId, actor } = this.access(auth, branchId, ISSUE);
    return this.invoicing.refresh(orgId, branchId, id, actor);
  }

  @Post('branches/:branchId/invoicing/invoices/:id/email')
  @HttpCode(200)
  email(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: Body_<{ email?: unknown }>,
  ) {
    const { orgId } = this.access(auth, branchId, ISSUE);
    return this.invoicing.email(orgId, branchId, id, body?.email);
  }

  @Get('branches/:branchId/invoicing/invoices/:id/files/:format')
  file(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Param('format') format: string,
  ) {
    const { orgId } = this.access(auth, branchId, ISSUE);
    return this.invoicing.file(orgId, branchId, id, format);
  }

  // ---------- Cliente con su ticket ----------

  @Post('public/invoicing/ticket')
  @HttpCode(200)
  lookup(@Body() body: Body_<{ code?: unknown }>) {
    return this.invoicing.lookup(body?.code);
  }

  @Post('public/invoicing/invoices')
  issuePublic(@Body() body: Body_<Record<string, unknown>>) {
    return this.invoicing.issuePublic(body);
  }

  @Post('public/invoicing/files')
  @HttpCode(200)
  filePublic(@Body() body: Body_<Record<string, unknown>>) {
    return this.invoicing.filePublic(body);
  }

  // ---------- Plataforma ----------

  @Get('platform/invoicing')
  settings(@Headers('authorization') auth: string | undefined) {
    return this.invoicing.platformSettings(auth);
  }

  @Put('platform/invoicing')
  saveSettings(
    @Headers('authorization') auth: string | undefined,
    @Body() body: Body_<Record<string, never>>,
  ) {
    return this.invoicing.savePlatformSettings(auth, body);
  }

  @Post('platform/invoicing/test')
  @HttpCode(200)
  test(@Headers('authorization') auth: string | undefined, @Body() body: Body_<{ mode?: unknown }>) {
    return this.invoicing.testPlatformConnection(auth, body);
  }

  @Post('platform/invoicing/stamps')
  @HttpCode(200)
  addStamps(
    @Headers('authorization') auth: string | undefined,
    @Body() body: Body_<Record<string, unknown>>,
  ) {
    return this.invoicing.addStamps(auth, body);
  }
}
