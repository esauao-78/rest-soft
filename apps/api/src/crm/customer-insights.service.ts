import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  EMPTY_INSIGHT,
  formatMxn,
  inSegment,
  ORDER_CHANNEL_LABELS,
  RESERVATION_STATUS_LABELS,
  TASK_STATUS_LABELS,
  type CustomerInsight,
  type CustomerProfile,
  type CustomerRecord,
  type CustomerTimelineEntry,
  type EmailSegment,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

const RECENT_MS = 90 * 86_400_000;
const MAX_TIMELINE = 60;

/** Últimos diez dígitos; vacío si no es un teléfono completo */
export const phoneKey = (phone: string | undefined): string => {
  const digits = (phone ?? '').replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? digits : '';
};

/** Etiquetas de esos clientes y cuántos tiene cada una */
export function tagCounts(customers: readonly CustomerRecord[]): Array<{ tag: string; count: number }> {
  const tags = new Map<string, { tag: string; count: number }>();
  for (const tag of customers.flatMap((c) => c.tags ?? [])) {
    const entry = tags.get(tag.toLowerCase()) ?? { tag, count: 0 };
    entry.count += 1;
    tags.set(tag.toLowerCase(), entry);
  }
  return [...tags.values()].sort((a, b) => a.tag.localeCompare(b.tag));
}

export const hasTag = (customer: CustomerRecord, tag: string): boolean =>
  !tag || (customer.tags ?? []).some((t) => t.toLowerCase() === tag.toLowerCase());

/** Historial del cliente, calculado de sus pedidos, puntos, reservas, mensajes y tareas */
@Injectable()
export class CustomerInsightsService {
  constructor(@Inject(TenantStoreService) private readonly store: TenantStoreService) {}

  private customers(organizationId: string): CustomerRecord[] {
    return this.store.getRawDatabase().customersByOrg[organizationId] ?? [];
  }

  private finder(customers: CustomerRecord[]) {
    const byId = new Map(customers.map((c) => [c.id, c]));
    const byPhone = new Map<string, CustomerRecord>();
    for (const c of customers) {
      const key = phoneKey(c.phone);
      if (key && !byPhone.has(key)) byPhone.set(key, c);
    }
    return (order: PersistedOrder) =>
      byId.get(order.paidByCustomerId ?? '') ??
      byId.get(order.customer?.customerId ?? '') ??
      byPhone.get(phoneKey(order.customer?.phone));
  }

  /** Consumo de cada cliente en las sucursales indicadas. Los que no han comprado no aparecen */
  insights(organizationId: string, branchIds: string[], now = Date.now()) {
    const db = this.store.getRawDatabase();
    const find = this.finder(this.customers(organizationId));
    const result: Record<string, CustomerInsight> = {};
    const dishes = new Map<string, Map<string, number>>();
    for (const branchId of branchIds) {
      const collected = new Map<string, { cents: number; at: string }>();
      for (const p of db.paymentsByBranch[branchId] ?? []) {
        const entry = collected.get(p.orderId) ?? { cents: 0, at: p.createdAt };
        entry.cents += p.amountAppliedCents;
        if (p.createdAt > entry.at) entry.at = p.createdAt;
        collected.set(p.orderId, entry);
      }
      for (const r of db.refundsByBranch[branchId] ?? []) {
        const entry = collected.get(r.orderId);
        if (entry) entry.cents -= r.amountCents;
      }
      for (const order of db.ordersByBranch[branchId] ?? []) {
        const paid = collected.get(order.id);
        if (!paid || order.paymentStatus === 'reembolsado') continue;
        const customer = find(order);
        if (!customer) continue;
        const insight = (result[customer.id] ??= { ...EMPTY_INSIGHT, favorites: [] });
        insight.spentCents += paid.cents;
        insight.orders += 1;
        if (now - Date.parse(paid.at) < RECENT_MS) insight.recentOrders += 1;
        if (paid.at > (insight.lastOrderAt ?? '')) insight.lastOrderAt = paid.at;
        const count = dishes.get(customer.id) ?? new Map<string, number>();
        dishes.set(customer.id, count);
        for (const item of order.items) {
          if (item.elaborationStatus === 'cancelado') continue;
          count.set(item.name, (count.get(item.name) ?? 0) + item.quantity);
        }
      }
    }
    for (const [id, count] of dishes) {
      result[id]!.favorites = [...count]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 3)
        .map(([name]) => name);
    }
    return result;
  }

  /** Dice si un cliente es de un grupo de los que se eligen al enviar una campaña */
  matcher(organizationId: string, today: string) {
    const branchIds = this.store
      .getRawDatabase()
      .branches.filter((b) => b.organizationId === organizationId)
      .map((b) => b.id);
    const insights = this.insights(organizationId, branchIds);
    return (c: CustomerRecord, segment: EmailSegment) =>
      segment === 'todos' || inSegment(c, insights[c.id], segment, today);
  }

  /** Cuentas ya pagadas de una sucursal desde cierto momento, de la más antigua a la más nueva */
  purchasesSince(organizationId: string, branchId: string, since: string) {
    const db = this.store.getRawDatabase();
    const totals = new Map<string, { cents: number; at: string }>();
    for (const p of db.paymentsByBranch[branchId] ?? []) {
      const entry = totals.get(p.orderId) ?? { cents: 0, at: '' };
      entry.cents += p.amountAppliedCents;
      if (p.createdAt > entry.at) entry.at = p.createdAt;
      totals.set(p.orderId, entry);
    }
    const recent = (db.ordersByBranch[branchId] ?? []).filter(
      (o) => !o.removedAt && o.paymentStatus === 'pagado' && (totals.get(o.id)?.at ?? '') >= since,
    );
    if (recent.length === 0) return [];
    const find = this.finder(this.customers(organizationId));
    return recent
      .map((o) => ({ orderId: o.id, order: o, customer: find(o), ...totals.get(o.id)! }))
      .sort((a, b) => a.at.localeCompare(b.at));
  }

  profile(organizationId: string, branchIds: string[], customerId: string): CustomerProfile {
    const db = this.store.getRawDatabase();
    const customers = this.customers(organizationId);
    const customer = customers.find((c) => c.id === customerId);
    if (!customer) throw new NotFoundException('Este cliente ya no está en el directorio.');
    const find = this.finder(customers);
    const phone = phoneKey(customer.phone);
    const timeline: CustomerTimelineEntry[] = [];
    for (const branchId of branchIds) {
      for (const o of db.ordersByBranch[branchId] ?? []) {
        if (o.removedAt || find(o) !== customer) continue;
        const items = o.items.filter((i) => i.elaborationStatus !== 'cancelado');
        const total = (db.paymentsByBranch[branchId] ?? [])
          .filter((p) => p.orderId === o.id)
          .reduce((sum, p) => sum + p.amountAppliedCents, 0);
        timeline.push({
          id: o.id,
          at: o.createdAt,
          kind: 'pedido',
          title: `Pedido ${o.folio} · ${ORDER_CHANNEL_LABELS[o.channel]}${
            o.elaborationStatus === 'cancelado'
              ? ' · cancelado'
              : total > 0
                ? ` · ${formatMxn(total)}`
                : ' · sin cobrar'
          }`,
          detail: items.map((i) => `${i.quantity} ${i.name}`).join(', '),
        });
      }
      for (const r of db.reservationsByBranch[branchId] ?? []) {
        if (r.customerId !== customer.id && (!phone || phoneKey(r.customerPhone) !== phone)) continue;
        timeline.push({
          id: r.id,
          at: r.createdAt,
          kind: 'reserva',
          title: `Reserva para el ${r.dateLocal.split('-').reverse().join('/')} a las ${r.timeLocal}`,
          detail: `${r.partySize} ${r.partySize === 1 ? 'persona' : 'personas'} · ${RESERVATION_STATUS_LABELS[r.status]}`,
        });
      }
      const conversation = (db.whatsappConversationsByBranch[branchId] ?? []).find(
        (c) => phone !== '' && phoneKey(c.customerPhone) === phone,
      );
      for (const m of (conversation?.messages ?? []).slice(-15)) {
        timeline.push({
          id: m.id,
          at: m.createdAt,
          kind: 'mensaje',
          title: m.direction === 'inbound' ? 'Escribió por WhatsApp' : 'Le escribimos por WhatsApp',
          detail: m.content.slice(0, 200),
        });
      }
      for (const r of db.formResponsesByBranch?.[branchId] ?? []) {
        if (r.customerId !== customer.id) continue;
        const form = (db.formsByBranch?.[branchId] ?? []).find((f) => f.id === r.formId);
        timeline.push({
          id: r.id,
          at: r.at,
          kind: 'respuesta',
          title: `Contestó «${form?.title ?? 'un formulario'}»${r.rating ? ` · ${r.rating} de 5` : ''}`,
          detail: r.answers.map((a) => `${a.label}: ${a.value.join(', ')}`).join(' · ').slice(0, 300),
        });
      }
      for (const t of db.tasksByBranch?.[branchId] ?? []) {
        if (t.customerId !== customer.id) continue;
        timeline.push({
          id: t.id,
          at: t.createdAt,
          kind: 'tarea',
          title: `Tarea: ${t.title}`,
          detail: `${TASK_STATUS_LABELS[t.status]}${t.assigneeName ? ` · ${t.assigneeName}` : ''}`,
        });
      }
    }
    for (const e of db.loyaltyLedgerByOrg[organizationId] ?? []) {
      if (e.customerId !== customer.id) continue;
      timeline.push({
        id: e.id,
        at: e.createdAt,
        kind: 'puntos',
        title: `${e.pointsDelta > 0 ? '+' : ''}${e.pointsDelta} puntos`,
        detail: e.reference,
      });
    }
    return {
      customer,
      insight: this.insights(organizationId, branchIds)[customer.id] ?? EMPTY_INSIGHT,
      timeline: timeline.sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_TIMELINE),
    };
  }
}
