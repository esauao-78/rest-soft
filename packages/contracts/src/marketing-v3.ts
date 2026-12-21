export interface MarketingContactConsent {
  id: string;
  organizationId: string;
  customerId: string;
  customerName: string;
  email: string | null;
  phone: string | null;
  emailOptIn: boolean;
  whatsappOptIn: boolean;
  smsOptIn: boolean;
  privacyNoticeAcceptedAt: string;
  revokedAt: string | null;
  updatedAt: string;
}

export interface MarketingCampaignRecord {
  id: string;
  organizationId: string;
  name: string;
  channel: 'email_resend_sandbox' | 'whatsapp_sandbox';
  trigger: 'manual' | 'bienvenida' | 'cumpleanos' | 'recuperacion_30d' | 'carrito_abandonado';
  maxSendsPerContact: number;
  targetedCount: number;
  sentSandboxCount: number;
  skippedOptOutCount: number;
  skippedFrequencyCapCount: number;
  attributedRevenueCents: number;
  status: 'borrador' | 'ejecutada_sandbox' | 'pausada';
  createdAt: string;
}

export interface CreativeAssetDraft {
  id: string;
  organizationId: string;
  productId: string;
  productName: string;
  sourceImageUrl: string | null;
  headline: string;
  caption: string;
  hashtags: string[];
  status: 'borrador' | 'aprobado';
  createdAt: string;
}

export interface SocialPostSchedule {
  id: string;
  organizationId: string;
  provider: 'zernio_sandbox' | 'meta_sandbox';
  channel: 'instagram' | 'facebook' | 'tiktok';
  creativeId: string | null;
  caption: string;
  scheduledFor: string; // ISO
  status: 'borrador' | 'aprobado' | 'programado_sandbox' | 'cancelado';
  approvedBy: string | null;
  createdAt: string;
}

export interface MarketingOverviewResponse {
  requestId: string;
  organizationId: string;
  consents: MarketingContactConsent[];
  campaigns: MarketingCampaignRecord[];
  creatives: CreativeAssetDraft[];
  socialPosts: SocialPostSchedule[];
  attribution: {
    totalCampaigns: number;
    totalSentSandbox: number;
    totalAttributedRevenueCents: number;
    externalRealSends: 0;
  };
  sandboxNotice: string;
}
