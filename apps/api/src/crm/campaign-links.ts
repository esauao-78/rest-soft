import { randomBytes } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { CampaignLink } from '@mesa-norte/contracts';
import type { PersistedTenantDatabase } from '../store/seed-data';

const CODE = /^[a-z0-9]{8}$/;
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

interface Owner {
  id: string;
  organizationId: string;
  branchId: string;
  name: string;
}

/** Todo lo que lleva un enlace propio: campañas de mensajes, correos y enlaces sueltos */
export function campaignLinks(db: PersistedTenantDatabase): Array<{ owner: Owner; link: CampaignLink }> {
  const found: Array<{ owner: Owner; link: CampaignLink }> = [];
  for (const link of Object.values(db.sharedLinksByBranch ?? {}).flat()) {
    found.push({ owner: link, link });
  }
  for (const campaign of [
    ...Object.values(db.messageCampaignsByBranch ?? {}).flat(),
    ...Object.values(db.emailCampaignsByBranch ?? {}).flat(),
  ]) {
    if (campaign.link) found.push({ owner: campaign, link: campaign.link });
  }
  return found;
}

export function findCampaignLink(db: PersistedTenantDatabase, code: unknown) {
  if (typeof code !== 'string' || !CODE.test(code)) return undefined;
  return campaignLinks(db).find((found) => found.link.code === code);
}

/** El código que manda la web solo cuenta si es de esa misma sucursal */
export function campaignOf(
  db: PersistedTenantDatabase,
  branchId: string,
  code: unknown,
): string | undefined {
  const found = findCampaignLink(db, code);
  return found?.owner.branchId === branchId ? found.link.code : undefined;
}

export function newCampaignLink(db: PersistedTenantDatabase, path: string): CampaignLink {
  for (;;) {
    const code = [...randomBytes(8)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
    if (!findCampaignLink(db, code)) return { code, path, visits: 0 };
  }
}

/** Páginas publicadas de la sucursal a las que puede llevar un enlace */
export function publicPages(db: PersistedTenantDatabase, organizationId: string, branchId: string) {
  const store = db.storefrontByBranch[branchId];
  return [
    ...(store
      ? [{ title: 'Tienda en línea', path: `/tienda?slug=${encodeURIComponent(store.slug)}` }]
      : []),
    { title: 'Reservar mesa', path: `/reservar?sucursal=${encodeURIComponent(branchId)}` },
    ...(db.promoPagesByBranch?.[branchId] ?? [])
      .filter((p) => p.organizationId === organizationId && p.published)
      .map((p) => ({ title: `Página: ${p.title}`, path: `/p/${p.slug}` })),
    ...(db.formsByBranch?.[branchId] ?? [])
      .filter((f) => f.organizationId === organizationId && f.active)
      .map((f) => ({ title: `Formulario: ${f.title}`, path: `/f/${f.slug}` })),
  ];
}

export function assertPage(
  db: PersistedTenantDatabase,
  organizationId: string,
  branchId: string,
  path: string,
): string {
  if (publicPages(db, organizationId, branchId).some((p) => p.path === path)) return path;
  throw new BadRequestException('Elige una página publicada de tu lista.');
}

/** Cambia la página de una campaña y conserva su código mientras siga abriendo la misma */
export function linkTo(
  db: PersistedTenantDatabase,
  before: CampaignLink | null | undefined,
  path: string,
): CampaignLink | null {
  if (!path) return null;
  return before ? { ...before, path } : newCampaignLink(db, path);
}

/** WhatsApp de campañas ya enviados, para respetar los días de descanso entre promociones */
export function campaignSends(
  db: PersistedTenantDatabase,
  organizationId: string,
): Array<{ phone: string; at: string }> {
  return Object.values(db.messageCampaignsByBranch ?? {})
    .flat()
    .filter((c) => c.organizationId === organizationId && c.channel === 'whatsapp')
    .flatMap((c) => c.recipients)
    .flatMap((r) =>
      r.at && r.phone && r.status !== 'omitido' && r.status !== 'pendiente'
        ? [{ phone: r.phone, at: r.at }]
        : [],
    );
}
