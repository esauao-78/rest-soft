import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type {
  SaveMessageCampaignInput,
  SaveSharedLinkInput,
  SaveSocialInput,
} from '@mesa-norte/contracts';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service';
import { connectionOf } from '../common/connection';
import { publicApiOrigin, trustedWebOrigin } from '../common/web-origin';
import { CampaignResultsService } from '../crm/campaign-results.service';
import { MessageCampaignsService } from '../crm/message-campaigns.service';
import { SocialService } from '../crm/social.service';
import { SaasBillingService } from '../saas/saas-billing.service';
import { crmManager } from './crm-manager';

/** Campañas de mensajes, enlaces y ventas que generaron */
@Controller('branches/:branchId/campaigns')
export class CampaignsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(MessageCampaignsService) private readonly campaigns: MessageCampaignsService,
    @Inject(CampaignResultsService) private readonly results: CampaignResultsService,
    @Inject(SocialService) private readonly social: SocialService,
  ) {}

  private manager(authHeader: string | undefined, branchId: string) {
    return crmManager(this.auth, this.saas, authHeader, branchId);
  }

  private isOwner(authHeader: string | undefined): boolean {
    return this.auth.authenticateHeader(authHeader).role === 'owner';
  }

  private owner(authHeader: string | undefined, branchId: string) {
    const manager = this.manager(authHeader, branchId);
    if (!this.isOwner(authHeader)) {
      throw new ForbiddenException('Solo el Dueño puede cambiar la conexión con Instagram y Messenger.');
    }
    return manager;
  }

  @Get()
  state(@Headers('authorization') auth: string | undefined, @Param('branchId') branchId: string) {
    const { organizationId } = this.manager(auth, branchId);
    return this.campaigns.state(organizationId, branchId, this.isOwner(auth));
  }

  @Get('report')
  report(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Query('days') days: string | undefined,
  ) {
    return this.results.report(this.manager(auth, branchId).organizationId, branchId, days);
  }

  // ---------- Instagram y Messenger ----------

  @Get('social')
  socialState(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: Request,
  ) {
    const { organizationId } = this.owner(auth, branchId);
    return this.social.state(organizationId, branchId, publicApiOrigin(req));
  }

  @Put('social')
  async connect(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SaveSocialInput,
    @Req() req: Request,
  ) {
    const { organizationId, actor } = this.owner(auth, branchId);
    await this.social.connect(organizationId, branchId, body ?? {}, actor);
    return this.social.state(organizationId, branchId, publicApiOrigin(req));
  }

  @Delete('social')
  async disconnect(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Req() req: Request,
  ) {
    const { organizationId, actor } = this.owner(auth, branchId);
    await this.social.disconnect(organizationId, branchId, actor);
    return this.social.state(organizationId, branchId, publicApiOrigin(req));
  }

  // ---------- Enlaces ----------

  @Post('links')
  createLink(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SaveSharedLinkInput,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.results.saveLink(organizationId, branchId, null, body ?? {}, actor);
  }

  @Patch('links/:id')
  updateLink(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: SaveSharedLinkInput,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.results.saveLink(organizationId, branchId, id, body ?? {}, actor);
  }

  @Delete('links/:id')
  removeLink(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.results.removeLink(organizationId, branchId, id, actor);
  }

  // ---------- Campañas ----------

  @Post()
  create(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Body() body: SaveMessageCampaignInput,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.campaigns.save(organizationId, branchId, null, body ?? {}, actor);
  }

  @Patch(':id')
  update(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: SaveMessageCampaignInput,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.campaigns.save(organizationId, branchId, id, body ?? {}, actor);
  }

  @Delete(':id')
  remove(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    return this.campaigns.remove(organizationId, branchId, id, actor);
  }

  @Get(':id/recipients')
  recipients(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
  ) {
    return this.campaigns.recipients(this.manager(auth, branchId).organizationId, branchId, id);
  }

  @Post(':id/launch')
  @HttpCode(200)
  launch(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: { scheduledFor?: unknown },
    @Req() req: Request,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    const origin = trustedWebOrigin(req.header('origin'));
    return this.campaigns.launch(organizationId, branchId, id, body?.scheduledFor, origin, actor);
  }

  @Post(':id/test')
  @HttpCode(200)
  test(
    @Headers('authorization') auth: string | undefined,
    @Param('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: { phone?: unknown },
    @Req() req: Request,
  ) {
    const { organizationId, actor } = this.manager(auth, branchId);
    const origin = trustedWebOrigin(req.header('origin'));
    return this.campaigns.test(organizationId, branchId, id, body?.phone, origin, actor);
  }

  @Post(':id/status')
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

/** Lo que abre el cliente y los avisos de Meta, sin sesión */
@Controller()
export class PublicCampaignsController {
  constructor(
    @Inject(CampaignResultsService) private readonly results: CampaignResultsService,
    @Inject(SocialService) private readonly social: SocialService,
  ) {}

  @Get('public/campaign-links/:code')
  open(@Param('code') code: string) {
    return this.results.open(code);
  }

  @Post('public/campaign-links/:code/visit')
  @HttpCode(200)
  visit(@Param('code') code: string, @Req() req: Request) {
    return this.results.count(code, connectionOf(req));
  }

  @Get('webhooks/social/:branchId')
  @Header('Content-Type', 'text/plain')
  verify(@Param('branchId') branchId: string, @Req() req: Request) {
    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    return this.social.verify(
      branchId,
      text(req.query['hub.mode']),
      text(req.query['hub.verify_token']),
      text(req.query['hub.challenge']),
    );
  }

  /** Mensajes de Instagram y Messenger firmados por Meta */
  @Post('webhooks/social/:branchId')
  @HttpCode(200)
  receive(
    @Param('branchId') branchId: string,
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Req() req: Request & { rawBody?: Buffer },
    @Body() body: unknown,
  ) {
    this.social.receive(branchId, req.rawBody, signature ?? '', body);
    return { received: true };
  }
}
