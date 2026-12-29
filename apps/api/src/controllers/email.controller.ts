import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type { SaveEmailCampaignInput, SaveEmailConnectionInput } from '@mesa-norte/contracts';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service';
import { connectionOf } from '../common/connection';
import { RateLimit } from '../common/rate-limit';
import { publicApiOrigin, trustedWebOrigin } from '../common/web-origin';
import { EmailCampaignsService } from '../crm/email-campaigns.service';
import { EmailService } from '../crm/email.service';
import { SaasBillingService } from '../saas/saas-billing.service';
import { crmManager } from './crm-manager';

const originsOf = (req: Request) => ({
  api: publicApiOrigin(req),
  web: trustedWebOrigin(req.header('origin')),
});

/** Correos masivos de una sucursal y la cuenta de Mailjet del restaurante */
@Controller('branches/:branchId/email')
export class EmailController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(EmailService) private readonly email: EmailService,
    @Inject(EmailCampaignsService) private readonly campaigns: EmailCampaignsService,
  ) {}

  private manager(authHeader: string | undefined, branchId: string) {
    return crmManager(this.auth, this.saas, authHeader, branchId);
  }

  private isOwner(authHeader: string | undefined): boolean {
    return this.auth.authenticateHeader(authHeader).role === 'owner';
  }

  /** La cuenta es de todo el restaurante y puede tener costo: solo la cambia el Dueño */
  private owner(authHeader: string | undefined, branchId: string) {
    const manager = this.manager(authHeader, branchId);
    if (!this.isOwner(authHeader)) {
      throw new ForbiddenException('Solo el Dueño puede cambiar la cuenta de Mailjet.');
    }
    return manager;
  }

  @Get()
  state(@Headers('authorization') auth: string | undefined, @Param('branchId') branchId: string) {
    const { organizationId } = this.manager(auth, branchId);
    return this.campaigns.state(organizationId, branchId, this.isOwner(auth));
  }

  @Post('connection/senders')
  @HttpCode(200)
  senders(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SaveEmailConnectionInput,
  ) {
    return this.email.senders(this.owner(auth, branchId).organizationId, body ?? {});
  }

  @Put('connection')
  async connect(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SaveEmailConnectionInput,
    @Req() req: Request,
  ) {
    const { organizationId, actor } = this.owner(auth, branchId);
    await this.email.connect(organizationId, body ?? {}, originsOf(req), actor);
    return this.campaigns.state(organizationId, branchId, true);
  }

  @Delete('connection')
  async disconnect(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
  ) {
    const { organizationId, actor } = this.owner(auth, branchId);
    await this.email.disconnect(organizationId, actor);
    return this.campaigns.state(organizationId, branchId, true);
  }

  @Post('test')
  @HttpCode(200)
  test(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: { content?: SaveEmailCampaignInput['content']; to?: unknown },
    @Req() req: Request,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.campaigns.test(organizationId, branchId, body ?? {}, originsOf(req), actor);
  }

  @Post('campaigns')
  create(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SaveEmailCampaignInput,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.campaigns.save(organizationId, branchId, null, body ?? {}, actor);
  }

  @Patch('campaigns/:id')
  update(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: SaveEmailCampaignInput,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.campaigns.save(organizationId, branchId, id, body ?? {}, actor);
  }

  @Delete('campaigns/:id')
  remove(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.campaigns.remove(organizationId, branchId, id, actor);
  }

  @Get('campaigns/:id/recipients')
  recipients(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    return this.campaigns.recipients(this.manager(auth, branchId).organizationId, branchId, id);
  }

  @Post('campaigns/:id/launch')
  @HttpCode(200)
  launch(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: { scheduledFor?: unknown },
    @Req() req: Request,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.campaigns.launch(organizationId, branchId, id, body?.scheduledFor, originsOf(req), actor);
  }

  @Post('campaigns/:id/status')
  @HttpCode(200)
  change(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: { action?: unknown },
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.campaigns.change(organizationId, branchId, id, body?.action, actor);
  }
}

/** Baja de quien recibió un correo y avisos de Mailjet, sin sesión */
@Controller('public')
export class PublicEmailController {
  private readonly visits = new RateLimit(10 * 60_000);

  constructor(
    @Inject(EmailService) private readonly email: EmailService,
    @Inject(EmailCampaignsService) private readonly campaigns: EmailCampaignsService,
  ) {}

  private limit(req: Request): void {
    if (this.visits.allow(connectionOf(req), 60)) return;
    throw new HttpException('Demasiados intentos. Espera unos minutos.', HttpStatus.TOO_MANY_REQUESTS);
  }

  /** Solo informa: hay antivirus que abren todos los enlaces y darían de baja sin querer */
  @Get('email-baja/:token')
  info(@Param('token') token: string, @Req() req: Request) {
    this.limit(req);
    return this.email.optOutInfo(token);
  }

  /** Lo usa la página de baja y también el botón «Cancelar suscripción» de Gmail */
  @Post('email-baja/:token')
  @HttpCode(200)
  optOut(@Param('token') token: string) {
    return this.campaigns.optOut(token);
  }

  @Post('email-events/:organizationId/:hook')
  @HttpCode(200)
  events(
    @Param('organizationId') organizationId: string,
    @Param('hook') hook: string,
    @Body() body: unknown,
  ) {
    return this.campaigns.receive(organizationId, hook, body);
  }
}
