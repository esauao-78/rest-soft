import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  CAMPAIGN_LIMITS as LIMITS,
  CAMPAIGN_SALE_DAYS,
  campaignStats,
  emailStats,
  LINK_PLACE_LABELS,
  REPORT_DAYS,
  type CampaignReport,
  type CampaignReportRow,
  type PublicCampaignLink,
  type ReportDays,
  type SaveSharedLinkInput,
  type SharedLink,
} from '@mesa-norte/contracts';
import { randomUUID } from 'node:crypto';
import { RateLimit } from '../common/rate-limit';
import { TenantStoreService } from '../store/tenant-store.service';
import { assertPage, findCampaignLink, newCampaignLink } from './campaign-links';
import { CustomerInsightsService } from './customer-insights.service';

const DAY = 86_400_000;
const FLUSH_MS = 30_000;

interface Actor {
  userId: string;
  fullName: string;
}

/** Enlaces de campaña y las ventas que generó cada una */
@Injectable()
export class CampaignResultsService {
  private readonly visits = new RateLimit(60 * 60_000);
  private flush?: NodeJS.Timeout;

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(CustomerInsightsService) private readonly insights: CustomerInsightsService,
  ) {}

  onModuleDestroy(): void {
    if (!this.flush) return;
    clearTimeout(this.flush);
    this.store.persistAndAudit();
  }

  // ---------- Enlaces ----------

  private links(branchId: string): SharedLink[] {
    return ((this.store.getRawDatabase().sharedLinksByBranch ??= {})[branchId] ??= []);
  }

  private find(organizationId: string, branchId: string, id: string): SharedLink {
    const link = this.links(branchId).find((l) => l.id === id && l.organizationId === organizationId);
    if (!link) throw new NotFoundException('Este enlace ya no existe.');
    return link;
  }

  saveLink(
    organizationId: string,
    branchId: string,
    id: string | null,
    input: SaveSharedLinkInput,
    actor: Actor,
  ): { link: SharedLink } {
    const db = this.store.getRawDatabase();
    const existing = id ? this.find(organizationId, branchId, id) : null;
    if (!existing && this.links(branchId).length >= LIMITS.links) {
      throw new BadRequestException(`Puedes guardar hasta ${LIMITS.links} enlaces. Elimina alguno.`);
    }
    const name = String(input.name ?? existing?.name ?? '').replace(/\s+/g, ' ').trim();
    if (name.length < 3 || name.length > LIMITS.name) {
      throw new BadRequestException(`El nombre debe tener entre 3 y ${LIMITS.name} letras.`);
    }
    const place = input.place ?? existing?.place ?? 'instagram';
    if (!Object.hasOwn(LINK_PLACE_LABELS, place)) {
      throw new BadRequestException('Elige dónde lo vas a publicar.');
    }
    const path = String(input.path ?? existing?.path ?? '');
    if (path !== existing?.path) assertPage(db, organizationId, branchId, path);
    const couponCode =
      input.couponCode === undefined ? (existing?.couponCode ?? null) : input.couponCode || null;
    if (couponCode && couponCode !== existing?.couponCode) {
      const coupons = db.floorsByBranch[branchId]?.coupons ?? [];
      if (!coupons.some((c) => c.code === couponCode)) {
        throw new BadRequestException('Este cupón ya no existe.');
      }
      // Dos enlaces con el mismo cupón harían imposible saber cuál vendió
      const other = this.links(branchId).find((l) => l.couponCode === couponCode && l !== existing);
      if (other) throw new BadRequestException(`El enlace «${other.name}» ya usa ese cupón.`);
    }
    const link: SharedLink = existing ?? {
      ...newCampaignLink(db, path),
      id: `enlace-${randomUUID()}`,
      organizationId,
      branchId,
      name,
      place,
      couponCode,
      createdAt: new Date().toISOString(),
    };
    Object.assign(link, { name, place, path, couponCode });
    if (!existing) this.links(branchId).unshift(link);
    this.audit(link, actor, 'campaign_link.saved', `Guardó el enlace «${name}»`);
    return { link };
  }

  removeLink(organizationId: string, branchId: string, id: string, actor: Actor): { ok: true } {
    const link = this.find(organizationId, branchId, id);
    const all = this.links(branchId);
    all.splice(all.indexOf(link), 1);
    this.audit(link, actor, 'campaign_link.deleted', `Eliminó el enlace «${link.name}»`);
    return { ok: true };
  }

  private audit(link: SharedLink, actor: Actor, action: string, reason: string): void {
    this.store.persistAndAudit({
      organizationId: link.organizationId,
      branchId: link.branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action,
      targetType: 'campaign_link',
      targetId: link.id,
      reason,
    });
  }

  open(code: string): PublicCampaignLink {
    const found = findCampaignLink(this.store.getRawDatabase(), code);
    if (!found) throw new NotFoundException('Este enlace ya no existe.');
    return {
      business: this.store.findOrganizationById(found.owner.organizationId)?.name ?? '',
      path: found.link.path,
    };
  }

  /** Una visita por conexión cada hora */
  count(code: string, connection: string): { ok: true } {
    const found = findCampaignLink(this.store.getRawDatabase(), code);
    if (found && this.visits.allow(`${code}:${connection}`, 1)) {
      found.link.visits += 1;
      this.flush ??= setTimeout(() => {
        this.flush = undefined;
        this.store.persistAndAudit();
      }, FLUSH_MS).unref();
    }
    return { ok: true };
  }

  // ---------- Reporte ----------

  private rows(organizationId: string, branchId: string) {
    const db = this.store.getRawDatabase();
    const mine = <T extends { organizationId: string }>(all: T[] | undefined): T[] =>
      (all ?? []).filter((x) => x.organizationId === organizationId);
    const row = (
      x: Pick<CampaignReportRow, 'id' | 'kind' | 'name' | 'at' | 'sent' | 'visits'>,
      code: string | undefined,
      coupon: string | null = null,
      received: Array<{ customerId: string; at: string }> = [],
    ) => ({
      row: {
        ...x,
        reservations: 0,
        direct: { orders: 0, cents: 0 },
        after: { orders: 0, cents: 0 },
      } satisfies CampaignReportRow,
      code,
      coupon,
      received,
    });
    return [
      ...mine(db.messageCampaignsByBranch?.[branchId])
        .filter((c) => c.startedAt)
        .map((c) =>
          row(
            {
              id: c.id,
              kind: c.channel,
              name: c.name,
              at: c.startedAt!,
              sent: (c.closedStats ?? campaignStats(c.recipients)).sent,
              visits: c.link?.visits ?? null,
            },
            c.link?.code,
            null,
            // Los contactos de Instagram y Messenger no son clientes del directorio
            c.channel === 'whatsapp'
              ? c.recipients
                  .filter((r) => r.status === 'enviado')
                  .map((r) => ({ customerId: r.id, at: r.at ?? c.startedAt! }))
              : [],
          ),
        ),
      ...mine(db.emailCampaignsByBranch?.[branchId])
        .filter((c) => c.startedAt)
        .map((c) =>
          row(
            {
              id: c.id,
              kind: 'correo',
              name: c.name,
              at: c.startedAt!,
              sent: (c.closedStats ?? emailStats(c.recipients)).sent,
              visits: c.link?.visits ?? null,
            },
            c.link?.code,
            null,
            c.recipients
              .filter((r) => r.status === 'enviado' && !r.bounced)
              .map((r) => ({ customerId: r.customerId, at: r.at ?? c.startedAt! })),
          ),
        ),
      ...mine(db.sharedLinksByBranch?.[branchId]).map((l) =>
        row(
          { id: l.id, kind: 'enlace', name: l.name, at: l.createdAt, sent: null, visits: l.visits },
          l.code,
          l.couponCode,
        ),
      ),
    ];
  }

  /**
   * Cada venta cuenta una sola vez: primero para el enlace con el que llegó, luego para el cupón
   * que usó y al final para el último mensaje que recibió.
   */
  report(organizationId: string, branchId: string, rawDays: unknown, now = Date.now()): CampaignReport {
    const days = REPORT_DAYS.find((d) => d === Number(rawDays ?? 30)) as ReportDays | undefined;
    if (!days) throw new BadRequestException('Elige 7, 30 o 90 días.');
    const since = new Date(now - days * DAY).toISOString();
    const db = this.store.getRawDatabase();
    const all = this.rows(organizationId, branchId);
    const byCode = new Map(all.flatMap((x) => (x.code ? [[x.code, x] as const] : [])));
    const received = new Map<string, Array<{ at: number; target: (typeof all)[number] }>>();
    for (const target of all) {
      for (const r of target.received) {
        if (!r.customerId) continue;
        const entry = received.get(r.customerId) ?? [];
        entry.push({ at: Date.parse(r.at), target });
        received.set(r.customerId, entry);
      }
    }
    const reservations = (db.reservationsByBranch[branchId] ?? []).filter(
      (r) => r.organizationId === organizationId && r.campaign,
    );
    const reservedBy = new Map(reservations.map((r) => [r.linkedOrderId ?? '', r.campaign!]));
    reservedBy.delete('');
    for (const r of reservations) {
      const target = byCode.get(r.campaign!);
      if (target && r.createdAt >= since && r.status !== 'cancelada') target.row.reservations += 1;
    }
    const refunds = new Map<string, number>();
    for (const r of db.refundsByBranch[branchId] ?? []) {
      refunds.set(r.orderId, (refunds.get(r.orderId) ?? 0) + r.amountCents);
    }
    const totals = { direct: { orders: 0, cents: 0 }, after: { orders: 0, cents: 0 }, branchCents: 0 };
    for (const sale of this.insights.purchasesSince(organizationId, branchId, since)) {
      const cents = sale.cents - (refunds.get(sale.orderId) ?? 0);
      if (cents <= 0) continue;
      totals.branchCents += cents;
      const opened = Date.parse(sale.order.createdAt);
      const code = sale.order.campaign ?? reservedBy.get(sale.orderId);
      const coupon = sale.order.coupon?.code;
      const direct =
        (code ? byCode.get(code) : undefined) ??
        (coupon
          ? all.find((x) => x.coupon === coupon && Date.parse(x.row.at) <= opened)
          : undefined);
      const after = direct
        ? undefined
        : (received.get(sale.customer?.id ?? '') ?? [])
            .filter((r) => r.at <= opened && opened - r.at < CAMPAIGN_SALE_DAYS * DAY)
            .sort((a, b) => b.at - a.at)[0]?.target;
      const target = direct ?? after;
      if (!target) continue;
      for (const sum of direct ? [target.row.direct, totals.direct] : [target.row.after, totals.after]) {
        sum.orders += 1;
        sum.cents += cents;
      }
    }
    return {
      days,
      rows: all
        .map((x) => x.row)
        .filter((r) => r.at >= since || r.direct.orders + r.after.orders + r.reservations > 0)
        .sort(
          (a, b) =>
            b.direct.cents + b.after.cents - (a.direct.cents + a.after.cents) || b.at.localeCompare(a.at),
        ),
      ...totals,
    };
  }
}
