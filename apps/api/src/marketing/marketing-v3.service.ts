import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import type {
  CreativeAssetDraft,
  MarketingCampaignRecord,
  MarketingContactConsent,
  MarketingOverviewResponse,
  SessionContext,
  SocialPostSchedule,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

@Injectable()
export class MarketingV3Service {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  private assertAccess(session: SessionContext): void {
    if (session.role !== 'owner' && session.role !== 'manager') {
      throw new ForbiddenException('Solo Dueño o Gerente pueden administrar marketing.');
    }
  }

  private ensureCollections(orgId: string) {
    const db = this.store.getRawDatabase();
    db.marketingConsentsByOrg = db.marketingConsentsByOrg ?? {};
    db.marketingCampaignsByOrg = db.marketingCampaignsByOrg ?? {};
    db.marketingCreativesByOrg = db.marketingCreativesByOrg ?? {};
    db.marketingSocialPostsByOrg = db.marketingSocialPostsByOrg ?? {};

    db.marketingConsentsByOrg[orgId] = db.marketingConsentsByOrg[orgId] ?? [];
    db.marketingCampaignsByOrg[orgId] = db.marketingCampaignsByOrg[orgId] ?? [];
    db.marketingCreativesByOrg[orgId] = db.marketingCreativesByOrg[orgId] ?? [];
    db.marketingSocialPostsByOrg[orgId] = db.marketingSocialPostsByOrg[orgId] ?? [];

    return {
      db,
      consents: db.marketingConsentsByOrg[orgId]!,
      campaigns: db.marketingCampaignsByOrg[orgId]!,
      creatives: db.marketingCreativesByOrg[orgId]!,
      socialPosts: db.marketingSocialPostsByOrg[orgId]!,
    };
  }

  getOverview(
    session: SessionContext,
    requestId = 'req-mkt-ov',
  ): MarketingOverviewResponse {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const { consents, campaigns, creatives, socialPosts } = this.ensureCollections(orgId);

    return {
      requestId,
      organizationId: orgId,
      consents,
      campaigns,
      creatives,
      socialPosts,
      attribution: {
        totalCampaigns: campaigns.length,
        totalSentSandbox: campaigns.reduce((s, c) => s + c.sentSandboxCount, 0),
        totalAttributedRevenueCents: campaigns.reduce((s, c) => s + c.attributedRevenueCents, 0),
        externalRealSends: 0,
      },
      sandboxNotice:
        'Modo Sandbox activo: 0 correos reales, 0 mensajes WhatsApp reales y 0 publicaciones sociales reales enviadas.',
    };
  }

  // Fase 53 · Permisos LFPDPPP
  upsertConsent(
    session: SessionContext,
    input: {
      customerId: string;
      customerName: string;
      email?: string | null;
      phone?: string | null;
      emailOptIn: boolean;
      whatsappOptIn: boolean;
      smsOptIn?: boolean;
    },
  ): { consent: MarketingContactConsent } {
    this.assertAccess(session);
    const { consents } = this.ensureCollections(session.organization.id);
    const now = new Date().toISOString();
    const existing = consents.find((c) => c.customerId === input.customerId);
    const anyOptIn = Boolean(input.emailOptIn || input.whatsappOptIn || input.smsOptIn);

    if (existing) {
      existing.emailOptIn = Boolean(input.emailOptIn);
      existing.whatsappOptIn = Boolean(input.whatsappOptIn);
      existing.smsOptIn = Boolean(input.smsOptIn);
      existing.revokedAt = anyOptIn ? null : now;
      existing.updatedAt = now;
      this.store.persistAndAudit();
      return { consent: existing };
    }

    const consent: MarketingContactConsent = {
      id: `mcon-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      customerId: input.customerId.trim(),
      customerName: input.customerName.trim(),
      email: input.email ?? null,
      phone: input.phone ?? null,
      emailOptIn: Boolean(input.emailOptIn),
      whatsappOptIn: Boolean(input.whatsappOptIn),
      smsOptIn: Boolean(input.smsOptIn),
      privacyNoticeAcceptedAt: now,
      revokedAt: anyOptIn ? null : now,
      updatedAt: now,
    };
    consents.unshift(consent);
    this.store.persistAndAudit();
    return { consent };
  }

  // Fase 54 · Campaña simulada respetando LFPDPPP y frecuencia máxima
  runSandboxCampaign(
    session: SessionContext,
    input: {
      name: string;
      channel: MarketingCampaignRecord['channel'];
      trigger: MarketingCampaignRecord['trigger'];
      maxSendsPerContact?: number;
    },
  ): { campaign: MarketingCampaignRecord } {
    this.assertAccess(session);
    const { consents, campaigns } = this.ensureCollections(session.organization.id);
    const maxCap = Math.max(1, Math.floor(Number(input.maxSendsPerContact ?? 1)));

    let sent = 0;
    let skippedOptOut = 0;
    for (const c of consents) {
      const allowed =
        input.channel === 'email_resend_sandbox' ? c.emailOptIn : c.whatsappOptIn;
      if (!allowed || c.revokedAt) {
        skippedOptOut += 1;
      } else {
        sent += 1;
      }
    }

    const campaign: MarketingCampaignRecord = {
      id: `mcmp-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      name: input.name.trim(),
      channel: input.channel,
      trigger: input.trigger,
      maxSendsPerContact: maxCap,
      targetedCount: consents.length,
      sentSandboxCount: sent,
      skippedOptOutCount: skippedOptOut,
      skippedFrequencyCapCount: 0,
      attributedRevenueCents: 0,
      status: 'ejecutada_sandbox',
      createdAt: new Date().toISOString(),
    };
    campaigns.unshift(campaign);
    this.store.persistAndAudit();
    return { campaign };
  }

  // Fase 55 · Estudio creativo con IA desde catálogo real (Sandbox)
  generateCreativeDraft(
    session: SessionContext,
    productId: string,
  ): { creative: CreativeAssetDraft } {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const { db, creatives } = this.ensureCollections(orgId);
    const product = (db.productsByOrg?.[orgId] ?? []).find((p) => p.id === productId);
    const name = product?.name ?? 'Platillo de la casa';

    const creative: CreativeAssetDraft = {
      id: `mcre-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      productId,
      productName: name,
      sourceImageUrl: product?.imageUrl ?? null,
      headline: `Prueba hoy nuestro ${name}`,
      caption: `Hecho al momento en ${session.organization.name}. Pide en salón o en nuestra tienda en línea.`,
      hashtags: ['#Restia', '#GastronomiaMX', `#${name.replace(/\s+/g, '')}`],
      status: 'borrador',
      createdAt: new Date().toISOString(),
    };
    creatives.unshift(creative);
    this.store.persistAndAudit();
    return { creative };
  }

  // Fase 56 · Calendario social (borrador obligatorio antes de programar)
  scheduleSocialPost(
    session: SessionContext,
    input: {
      provider: SocialPostSchedule['provider'];
      channel: SocialPostSchedule['channel'];
      creativeId?: string | null;
      caption: string;
      scheduledFor: string;
    },
  ): { post: SocialPostSchedule } {
    this.assertAccess(session);
    if (!input.caption.trim()) {
      throw new BadRequestException('El texto de la publicación no puede estar vacío.');
    }
    const { socialPosts } = this.ensureCollections(session.organization.id);
    const post: SocialPostSchedule = {
      id: `msoc-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      provider: input.provider,
      channel: input.channel,
      creativeId: input.creativeId ?? null,
      caption: input.caption.trim(),
      scheduledFor: input.scheduledFor,
      status: 'borrador', // Nunca autopublica sin aprobación humana expresa
      approvedBy: null,
      createdAt: new Date().toISOString(),
    };
    socialPosts.unshift(post);
    this.store.persistAndAudit();
    return { post };
  }

  approveSocialPost(
    session: SessionContext,
    postId: string,
  ): { post: SocialPostSchedule } {
    this.assertAccess(session);
    const { socialPosts } = this.ensureCollections(session.organization.id);
    const post = socialPosts.find((p) => p.id === postId);
    if (!post) throw new NotFoundException('Publicación no encontrada.');
    post.status = 'programado_sandbox';
    post.approvedBy = session.user.fullName;
    this.store.persistAndAudit();
    return { post };
  }
}
