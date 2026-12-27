import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  addDays,
  addMonths,
  formatMxn,
  PAYMENT_METHOD_LABELS,
  RESERVATION_STATUS_LABELS,
  type BranchSummary,
} from '@mesa-norte/contracts';
import { localDate } from '../finance/bank-ledger';
import { ExpensesService } from '../finance/expenses.service';
import { FinanceReportsService } from '../finance/finance-reports.service';
import { InventoryService } from '../inventory/inventory.service';
import { TenantStoreService } from '../store/tenant-store.service';

/** Días de detalle que se dan a la IA para preguntas como «¿cuánto vendí el martes?» */
const DETAIL_DAYS = 35;
const MAX_LINES = 8;

interface DaySales {
  salesCents: number;
  tipsCents: number;
  orders: Set<string>;
}

const longDay = (date: string) =>
  new Intl.DateTimeFormat('es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
const weekday = (date: string) =>
  new Intl.DateTimeFormat('es-MX', { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  );
const mondayOf = (date: string) =>
  addDays(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));

const quantity = (baseQty: number, unit: string) => {
  const [value, label] =
    unit === 'pza'
      ? [baseQty, 'pza']
      : Math.abs(baseQty) >= 1000
        ? [baseQty / 1000, unit === 'ml' ? 'L' : 'kg']
        : [baseQty, unit];
  return `${new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2 }).format(value)} ${label}`;
};

const listed = (lines: string[], more: string) =>
  lines.length > MAX_LINES
    ? [...lines.slice(0, MAX_LINES), `• y ${lines.length - MAX_LINES} ${more}`]
    : lines;

/**
 * Cómo va el negocio, calculado con los mismos registros que usan Caja, Finanzas e Inventario.
 * La IA solo redacta estas cifras; nunca las calcula.
 */
@Injectable()
export class OwnerReportService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(FinanceReportsService) private readonly reports: FinanceReportsService,
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
  ) {}

  private branch(organizationId: string, branchId: string): BranchSummary {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');
    return branch;
  }

  today(organizationId: string, branchId: string, now = new Date()): string {
    return localDate(now.toISOString(), this.branch(organizationId, branchId).timezone);
  }

  /** Lo cobrado menos lo devuelto por día, sin propinas */
  private salesByDay(branch: BranchSummary): Map<string, DaySales> {
    const db = this.store.getRawDatabase();
    const days = new Map<string, DaySales>();
    const day = (iso: string) => {
      const date = localDate(iso, branch.timezone);
      let entry = days.get(date);
      if (!entry) days.set(date, (entry = { salesCents: 0, tipsCents: 0, orders: new Set() }));
      return entry;
    };
    for (const p of db.paymentsByBranch[branch.id] ?? []) {
      const entry = day(p.createdAt);
      entry.salesCents += p.amountAppliedCents;
      entry.tipsCents += p.tipCents;
      entry.orders.add(p.orderId);
    }
    for (const r of db.refundsByBranch[branch.id] ?? []) {
      day(r.createdAt).salesCents -= r.amountCents;
    }
    return days;
  }

  /** Ventas entre dos días, ambos incluidos */
  salesBetween(organizationId: string, branchId: string, from: string, to: string): number {
    return this.sum(this.salesByDay(this.branch(organizationId, branchId)), from, to);
  }

  private sum(days: Map<string, DaySales>, from: string, to: string): number {
    let total = 0;
    for (const [date, entry] of days) if (date >= from && date <= to) total += entry.salesCents;
    return total;
  }

  private topProducts(branch: BranchSummary, from: string, to: string) {
    const db = this.store.getRawDatabase();
    const paid = new Set(
      (db.paymentsByBranch[branch.id] ?? [])
        .filter((p) => {
          const date = localDate(p.createdAt, branch.timezone);
          return date >= from && date <= to;
        })
        .map((p) => p.orderId),
    );
    const sold = new Map<string, number>();
    for (const order of db.ordersByBranch[branch.id] ?? []) {
      if (!paid.has(order.id) || order.paymentStatus === 'reembolsado') continue;
      for (const item of order.items) {
        if (item.elaborationStatus === 'cancelado') continue;
        sold.set(item.name, (sold.get(item.name) ?? 0) + item.quantity);
      }
    }
    return [...sold]
      .map(([name, pieces]) => ({ name, pieces }))
      .sort((a, b) => b.pieces - a.pieces || a.name.localeCompare(b.name));
  }

  private payables(organizationId: string, branchId: string, today: string) {
    const pending = this.expenses
      .list(organizationId, branchId)
      .rows.map((row) => ({
        who: row.supplierName || row.description || 'Gasto',
        dueDate: row.dueDate,
        pendingCents: row.amountCents - row.paidCents,
      }))
      .filter((row) => row.pendingCents > 0)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const total = (rows: typeof pending) => rows.reduce((sum, r) => sum + r.pendingCents, 0);
    const week = addDays(today, 7);
    return {
      pending,
      totalCents: total(pending),
      overdueCents: total(pending.filter((r) => r.dueDate < today)),
      weekCents: total(pending.filter((r) => r.dueDate >= today && r.dueDate <= week)),
    };
  }

  private shortages(organizationId: string, branchId: string) {
    return this.inventory
      .getBranchInventoryState(organizationId, branchId)
      .lowStockAlerts.map((a) => ({
        name: a.name,
        left: quantity(a.availableBaseQty, a.baseUnit),
        minimum: quantity(a.minStockBaseQty, a.baseUnit),
      }));
  }

  private cashIssues(branch: BranchSummary, from: string, to: string, today: string) {
    const sessions = this.store.getRawDatabase().cashSessionsByBranch[branch.id] ?? [];
    return {
      differences: sessions
        .filter((s) => {
          if (!s.closedAt || !s.differenceCents) return false;
          const date = localDate(s.closedAt, branch.timezone);
          return date >= from && date <= to;
        })
        .map((s) => ({
          register: s.registerName,
          closedBy: s.closedBy ?? '—',
          date: localDate(s.closedAt!, branch.timezone),
          cents: s.differenceCents!,
        })),
      forgotten: sessions
        .filter((s) => s.status === 'abierta' && localDate(s.openedAt, branch.timezone) < today)
        .map((s) => ({ register: s.registerName, since: localDate(s.openedAt, branch.timezone) })),
    };
  }

  private reservations(branchId: string, date: string) {
    return (this.store.getRawDatabase().reservationsByBranch[branchId] ?? [])
      .filter((r) => r.dateLocal === date && r.status !== 'cancelada' && r.status !== 'ausencia')
      .sort((a, b) => a.timeLocal.localeCompare(b.timeLocal));
  }

  private flow(branch: BranchSummary, from: string, to: string) {
    return this.reports.cashFlow(
      { organization: { id: branch.organizationId }, allowedBranches: [branch] },
      { mode: 'realizado', from, to, frequency: 'dia' },
    );
  }

  private title(branch: BranchSummary): string {
    const business = this.store
      .getRawDatabase()
      .organizations.find((o) => o.id === branch.organizationId)?.name;
    return business && business !== branch.name ? `${business} · ${branch.name}` : branch.name;
  }

  /** Frase de una línea para plantillas de Meta, que no admiten saltos */
  headline(organizationId: string, branchId: string, now = new Date()): string {
    const yesterday = addDays(this.today(organizationId, branchId, now), -1);
    const sales = this.salesBetween(organizationId, branchId, yesterday, yesterday);
    return `las ventas del ${longDay(yesterday)} fueron ${formatMxn(sales)}.`;
  }

  /** Resumen de ayer y pendientes de hoy. No usa IA ni gasta créditos */
  dailyText(organizationId: string, branchId: string, now = new Date()): string {
    const branch = this.branch(organizationId, branchId);
    const today = this.today(organizationId, branchId, now);
    const yesterday = addDays(today, -1);
    const lastWeek = addDays(today, -8);
    const days = this.salesByDay(branch);
    const sold = days.get(yesterday);
    const sales = sold?.salesCents ?? 0;
    const before = days.get(lastWeek)?.salesCents ?? 0;
    const orders = sold?.orders.size ?? 0;
    const top = this.topProducts(branch, yesterday, yesterday).slice(0, 3);
    const flow = this.flow(branch, yesterday, yesterday);
    const payables = this.payables(organizationId, branchId, today);
    const missing = this.shortages(organizationId, branchId);
    const cash = this.cashIssues(branch, yesterday, yesterday, today);
    const booked = this.reservations(branchId, today);

    const change = before > 0 ? Math.round(((sales - before) / before) * 100) : 0;
    const compared =
      before > 0
        ? `${change === 0 ? 'Igual' : `${change > 0 ? 'Subieron' : 'Bajaron'} ${Math.abs(change)}%`} contra el ${weekday(lastWeek)} pasado (${formatMxn(before)})`
        : `El ${weekday(lastWeek)} pasado no hubo ventas para comparar`;
    const sections: string[][] = [
      [`*${this.title(branch)}*`, `Resumen del ${longDay(yesterday)}`],
      [
        `*Ventas:* ${formatMxn(sales)}`,
        compared,
        ...(orders > 0
          ? [`${orders} ${orders === 1 ? 'pedido cobrado' : 'pedidos cobrados'}, promedio ${formatMxn(Math.round(sales / orders))}`]
          : []),
        ...(sold?.tipsCents ? [`Propinas aparte: ${formatMxn(sold.tipsCents)}`] : []),
        ...(top.length > 0
          ? [`Lo más vendido: ${top.map((p) => `${p.name} (${p.pieces})`).join(', ')}`]
          : []),
      ],
      [
        '*Flujo de caja*',
        `Entró ${formatMxn(flow.inflowCents)} y salió ${formatMxn(flow.outflowCents)}`,
        `En caja y cuentas al cierre: ${formatMxn(flow.closingCents)}`,
      ],
      [
        '*Por pagar*',
        ...(payables.totalCents > 0
          ? [
              `Total ${formatMxn(payables.totalCents)}`,
              ...(payables.overdueCents > 0 ? [`Vencido: ${formatMxn(payables.overdueCents)}`] : []),
              ...(payables.weekCents > 0
                ? [`Vence en los próximos 7 días: ${formatMxn(payables.weekCents)}`]
                : []),
            ]
          : ['No hay cuentas pendientes']),
      ],
      [
        '*Faltantes*',
        ...(missing.length > 0
          ? listed(
              missing.map((m) => `• ${m.name}: quedan ${m.left} (mínimo ${m.minimum})`),
              'más',
            )
          : ['Ningún ingrediente bajo su mínimo']),
      ],
      ...(cash.differences.length + cash.forgotten.length > 0
        ? [
            [
              '*Revisa la caja*',
              ...cash.differences.map(
                (d) =>
                  `• ${d.register}: ${d.cents < 0 ? 'faltaron' : 'sobraron'} ${formatMxn(Math.abs(d.cents))} (cerró ${d.closedBy})`,
              ),
              ...cash.forgotten.map(
                (s) => `• ${s.register} sigue abierta desde el ${longDay(s.since)}`,
              ),
            ],
          ]
        : []),
      [
        '*Reservas de hoy*',
        ...(booked.length > 0
          ? listed(
              booked.map(
                (r) =>
                  `• ${r.timeLocal} ${r.customerName}, ${r.partySize} ${r.partySize === 1 ? 'persona' : 'personas'}${r.status === 'confirmada' ? '' : ` (${RESERVATION_STATUS_LABELS[r.status].toLowerCase()})`}`,
              ),
              'más',
            )
          : ['No hay reservas']),
      ],
      ['Pregúntame lo que quieras, por ejemplo: ¿cuánto vendí el sábado?'],
    ];
    return sections.map((lines) => lines.join('\n')).join('\n\n').slice(0, 4000);
  }

  /** Cifras ya calculadas para que la IA conteste preguntas del dueño */
  facts(organizationId: string, branchId: string, now = new Date()) {
    const branch = this.branch(organizationId, branchId);
    const db = this.store.getRawDatabase();
    const today = this.today(organizationId, branchId, now);
    const yesterday = addDays(today, -1);
    const week = mondayOf(today);
    const month = `${today.slice(0, 7)}-01`;
    const lastMonth = `${addMonths(today.slice(0, 7), -1)}-01`;
    const days = this.salesByDay(branch);
    const total = (from: string, to: string) => formatMxn(this.sum(days, from, to));
    const flow = this.flow(branch, month < yesterday ? month : yesterday, today);
    const payables = this.payables(organizationId, branchId, today);
    const cash = this.cashIssues(branch, addDays(today, -7), today, today);
    const byMethod = (date: string) => {
      const totals = new Map<string, number>();
      for (const p of db.paymentsByBranch[branchId] ?? []) {
        if (localDate(p.createdAt, branch.timezone) !== date) continue;
        const label = PAYMENT_METHOD_LABELS[p.method];
        totals.set(label, (totals.get(label) ?? 0) + p.amountAppliedCents);
      }
      return Object.fromEntries([...totals].map(([label, cents]) => [label, formatMxn(cents)]));
    };
    const products = (from: string, to: string, count: number) =>
      this.topProducts(branch, from, to)
        .slice(0, count)
        .map((p) => `${p.name}: ${p.pieces}`);
    const booked = (date: string) =>
      this.reservations(branchId, date)
        .slice(0, 40)
        .map((r) => ({
          hora: r.timeLocal,
          nombre: r.customerName,
          personas: r.partySize,
          estado: RESERVATION_STATUS_LABELS[r.status],
        }));
    return {
      negocio: this.title(branch),
      hoy: `${longDay(today)} (${today})`,
      ventas: {
        nota: 'Lo cobrado menos lo devuelto, sin propinas. Lo de hoy va hasta este momento.',
        hoy: total(today, today),
        ayer: total(yesterday, yesterday),
        estaSemanaDesdeLunes: total(week, today),
        semanaPasada: total(addDays(week, -7), addDays(week, -1)),
        esteMes: total(month, today),
        mesPasado: total(lastMonth, addDays(month, -1)),
        porDia: Array.from({ length: DETAIL_DAYS }, (_, i) => {
          const date = addDays(today, -i);
          const entry = days.get(date);
          return {
            fecha: date,
            dia: weekday(date),
            ventas: formatMxn(entry?.salesCents ?? 0),
            pedidos: entry?.orders.size ?? 0,
            propinas: formatMxn(entry?.tipsCents ?? 0),
          };
        }),
        hoyPorFormaDePago: byMethod(today),
        ayerPorFormaDePago: byMethod(yesterday),
      },
      piezasVendidas: {
        hoy: products(today, today, 10),
        ayer: products(yesterday, yesterday, 10),
        ultimos30Dias: products(addDays(today, -29), today, 20),
      },
      flujoDeCaja: {
        nota: 'Dinero que entró y salió de la caja de esta sucursal y de las cuentas del negocio. Las tarjetas entran cuando se depositan.',
        enCajaYCuentasAhora: formatMxn(flow.closingCents),
        porDia: flow.points
          .slice(-31)
          .map((p) => ({
            fecha: p.from,
            entro: formatMxn(p.inflowCents),
            salio: formatMxn(p.outflowCents),
          })),
        desde: flow.from,
        entroEnTotal: formatMxn(flow.inflowCents),
        salioEnTotal: formatMxn(flow.outflowCents),
      },
      porPagar: {
        total: formatMxn(payables.totalCents),
        vencido: formatMxn(payables.overdueCents),
        proximos7Dias: formatMxn(payables.weekCents),
        cuentas: payables.pending.slice(0, 25).map((p) => ({
          aQuien: p.who.slice(0, 80),
          falta: formatMxn(p.pendingCents),
          vence: p.dueDate,
        })),
      },
      ingredientesBajoMinimo: this.shortages(organizationId, branchId).slice(0, 60),
      caja: {
        diferenciasUltimos7Dias: cash.differences.map((d) => ({
          caja: d.register,
          cerro: d.closedBy,
          fecha: d.date,
          diferencia: formatMxn(d.cents),
        })),
        abiertasDesdeOtroDia: cash.forgotten.map((s) => `${s.register}, desde ${s.since}`),
      },
      reservas: { hoy: booked(today), manana: booked(addDays(today, 1)) },
    };
  }
}
