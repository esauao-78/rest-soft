import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  CANCEL_REASON_LABELS,
  GLOBAL_PERIOD_LABELS,
  PAYMENT_FORM_LABELS,
  PUBLIC_RFC,
  RFC_PATTERN,
  addDays,
  invoiceUsesFor,
  regimesFor,
  type CancelReason,
  type GlobalInvoicePreview,
  type GlobalPeriod,
  type InvoiceFile,
  type InvoiceFileFormat,
  type InvoiceIssuer,
  type InvoiceMode,
  type InvoiceReceiver,
  type InvoiceRecord,
  type InvoiceStamps,
  type InvoiceableSale,
  type InvoicingMode,
  type InvoicingOverview,
  type PaymentForm,
  type PlatformInvoicingSettings,
  type PublicInvoiceTicket,
} from '@mesa-norte/contracts';
import { decryptValue, encryptValue } from '../common/data-cipher';
import { localDate } from '../finance/bank-ledger';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { readCertificate, type CertificateFiles } from './certificate';
import {
  FacturamaDenied,
  FacturamaRejected,
  facturamaApi,
  uuidOf,
  type FacturamaAccount,
  type FacturamaCancellation,
  type FacturamaInvoice,
} from './facturama-api';
import {
  buildInvoiceDocument,
  globalRange,
  invoiceAmounts,
  localDateTime,
} from './invoice-document';
import {
  invoicedOrders,
  invoicingSetup,
  invoicingState,
  passwordKey,
  planStampsUsed,
  settledSales,
  type OrderSale,
  type StoredInvoice,
} from './invoicing-state';
import { findOrderByTicketCode, ticketCode } from './ticket-code';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** El SAT no acepta timbrar con una fecha de más de 72 horas */
const RESEND_WINDOW = 70 * HOUR;
/** Sin fecha límite del SAT, tiempo para que se refleje una cancelación */
const CANCEL_GRACE = HOUR;
const MAX_GLOBAL_TICKETS = 1000;
const LISTED = 300;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface InvoicingActor {
  userId: string;
  fullName: string;
}
const CUSTOMER: InvoicingActor = { userId: 'public-self-invoice', fullName: 'Autofactura del cliente' };
const SYSTEM: InvoicingActor = { userId: 'system-invoicing', fullName: 'Facturación automática' };

type ReceiverInput = Partial<Record<keyof InvoiceReceiver, unknown>>;

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const upper = (value: unknown) => text(value).replace(/\s+/g, ' ').toUpperCase();

function parseEmail(value: unknown): string | null {
  const email = text(value);
  if (!email) return null;
  if (email.length > 150 || !EMAIL.test(email)) {
    throw new BadRequestException('El correo no es válido.');
  }
  return email;
}

function parseTaxpayer(input: { rfc?: unknown; regime?: unknown; zip?: unknown }) {
  const rfc = upper(input.rfc);
  if (!RFC_PATTERN.test(rfc)) throw new BadRequestException('El RFC no es válido.');
  const regime = text(input.regime);
  if (!regimesFor(rfc).some((r) => r.code === regime)) {
    throw new BadRequestException('El régimen fiscal no corresponde a ese RFC.');
  }
  const zip = text(input.zip);
  if (!/^\d{5}$/.test(zip)) {
    throw new BadRequestException('El código postal fiscal debe tener 5 dígitos.');
  }
  return { rfc, regime, zip };
}

function parseReceiver(input: ReceiverInput | undefined): InvoiceReceiver {
  const taxpayer = parseTaxpayer(input ?? {});
  const name = upper(input?.name);
  if (!name || name.length > 254) {
    throw new BadRequestException('Escribe el nombre o razón social como aparece en la constancia.');
  }
  const use = invoiceUsesFor(taxpayer.regime).find((u) => u === input?.use);
  if (!use) throw new BadRequestException('Ese uso no se permite con el régimen fiscal elegido.');
  return { ...taxpayer, name, use };
}

/** Facturas (CFDI 4.0) de cada restaurante, timbradas con la cuenta de Restia en Facturama */
@Injectable()
export class InvoicingService implements OnModuleInit, OnModuleDestroy {
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly checkedAt = new Map<string, number>();
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.serial('sweep', () => this.sweep()), 5 * MINUTE);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /** Una operación a la vez por factura: el botón y la revisión automática pueden coincidir */
  private serial<T>(key: string, work: () => Promise<T>): Promise<T> {
    const run = (this.queues.get(key) ?? Promise.resolve()).then(work, work);
    const settled = run.catch(() => undefined).then(() => {
      if (this.queues.get(key) === settled) this.queues.delete(key);
    });
    this.queues.set(key, settled);
    return run;
  }

  private get db() {
    return this.store.getRawDatabase();
  }

  private get state() {
    return invoicingState(this.db);
  }

  private audit(
    organizationId: string,
    branchId: string | null,
    actor: InvoicingActor,
    action: string,
    targetId: string,
    reason: string,
  ): void {
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action,
      targetType: 'invoice',
      targetId,
      reason,
    });
  }

  private auditInvoice(invoice: StoredInvoice, actor: InvoicingActor, action: string, reason: string) {
    this.audit(invoice.organizationId, invoice.branchId, actor, action, invoice.id, reason);
  }

  private account(mode: InvoiceMode): FacturamaAccount {
    const stored = this.db.encryptedPaymentSecrets?.[passwordKey(mode)];
    const password = stored ? decryptValue('payments', stored) : null;
    const user = this.state.users[mode];
    if (!password || !user) {
      throw new ServiceUnavailableException('Restia todavía no activa la facturación.');
    }
    return { mode, user, password };
  }

  private branch(organizationId: string, branchId: string) {
    const branch = this.db.branches.find(
      (b) => b.id === branchId && b.organizationId === organizationId,
    );
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');
    return branch;
  }

  private ready(organizationId: string, branchId: string) {
    const { mode, issuer, missing } = invoicingSetup(this.db, organizationId, branchId);
    if (mode === 'off' || !issuer || missing.length > 0) {
      throw new ConflictException(missing[0] ?? 'La facturación no está lista.');
    }
    return { mode, issuer };
  }

  private invoicesOf(organizationId: string): StoredInvoice[] {
    return ((this.db.invoicesByOrg ??= {})[organizationId] ??= []);
  }

  private findInvoice(organizationId: string, branchId: string, id: string): StoredInvoice {
    const invoice = this.invoicesOf(organizationId).find(
      (i) => i.id === id && i.branchId === branchId,
    );
    if (!invoice) throw new NotFoundException('Factura no encontrada.');
    return invoice;
  }

  private stamps(organizationId: string): InvoiceStamps {
    return {
      used: planStampsUsed(this.db, organizationId),
      quota: this.saas.getOrganizationUsage(organizationId).cfdiStampsQuota,
      extra: this.state.extraStampsByOrg[organizationId] ?? 0,
    };
  }

  private takeStamp(organizationId: string, mode: InvoiceMode): StoredInvoice['stampSource'] {
    if (mode === 'test') return null;
    const { used, quota, extra } = this.stamps(organizationId);
    if (used < quota) return 'plan';
    if (extra <= 0) {
      throw new ConflictException(
        'Se terminaron los timbres de tu plan este mes. Pide más a soporte de Restia.',
      );
    }
    this.state.extraStampsByOrg[organizationId] = extra - 1;
    return 'extra';
  }

  /** Lo que ve el restaurante, con aviso si la venta cambió después de facturar */
  private view(invoice: StoredInvoice, totals?: ReadonlyMap<string, number>): InvoiceRecord {
    const { providerId: _id, stampSource: _source, pending: _pending, cancellation: _c, ...record } =
      invoice;
    if (totals && !record.detail && record.status === 'vigente') {
      const now = record.orderIds.reduce((sum, id) => sum + (totals.get(id) ?? 0), 0);
      if (now < record.totalCents) {
        record.detail =
          record.kind === 'global'
            ? 'Hubo reembolsos después de facturar. Cancélala y emítela de nuevo.'
            : 'Se reembolsó la venta después de facturar. Corrígela o cancélala.';
      }
    }
    return record;
  }

  // ---------- Consulta y configuración ----------

  overview(organizationId: string, branchId: string, canManage: boolean): InvoicingOverview {
    const { timezone } = this.branch(organizationId, branchId);
    const setup = invoicingSetup(this.db, organizationId, branchId);
    const shown = setup.mode === 'test' ? 'test' : 'live';
    const invoices = this.invoicesOf(organizationId)
      .filter((i) => i.branchId === branchId && i.mode === shown)
      .slice(-LISTED)
      .reverse();
    const totals = new Map(
      settledSales(
        this.db,
        branchId,
        timezone,
        new Set(invoices.flatMap((i) => i.orderIds)),
      ).map((s) => [s.order.id, s.totalCents]),
    );
    return {
      ...setup,
      stamps: this.stamps(organizationId),
      invoices: invoices.map((i) => this.view(i, totals)),
      canManage,
    };
  }

  saveIssuer(
    organizationId: string,
    branchId: string,
    input: Partial<Record<keyof InvoiceIssuer | 'allBranches', unknown>> | undefined,
    actor: InvoicingActor,
  ): InvoiceIssuer {
    this.branch(organizationId, branchId);
    const taxpayer = parseTaxpayer(input ?? {});
    const legalName = upper(input?.legalName);
    if (!legalName || legalName.length > 254) {
      throw new BadRequestException('Escribe la razón social como aparece en la constancia.');
    }
    const series = upper(input?.series);
    if (!/^[A-Z0-9]{0,10}$/.test(series)) {
      throw new BadRequestException('La serie lleva hasta 10 letras o números.');
    }
    const vatPercent = Number(input?.vatPercent);
    if (vatPercent !== 16 && vatPercent !== 8) {
      throw new BadRequestException('El IVA debe ser 16 % u 8 %.');
    }
    const selfInvoiceDays = Number(input?.selfInvoiceDays);
    if (!Number.isInteger(selfInvoiceDays) || selfInvoiceDays < 1 || selfInvoiceDays > 31) {
      throw new BadRequestException('El plazo para facturar debe ser de 1 a 31 días.');
    }
    const issuer: InvoiceIssuer = {
      ...taxpayer,
      legalName,
      series,
      vatPercent,
      selfInvoice: input?.selfInvoice === true,
      selfInvoiceDays,
    };
    const branches =
      input?.allBranches === true
        ? this.db.branches.filter((b) => b.organizationId === organizationId).map((b) => b.id)
        : [branchId];
    for (const id of branches) this.state.issuerByBranch[id] = { ...issuer };
    this.audit(
      organizationId,
      branchId,
      actor,
      'invoicing.issuer.saved',
      branchId,
      `Datos fiscales ${issuer.rfc} en ${branches.length} sucursal(es).`,
    );
    return issuer;
  }

  async saveCertificate(
    organizationId: string,
    branchId: string,
    input: Partial<Record<keyof CertificateFiles, unknown>> | undefined,
    actor: InvoicingActor,
  ) {
    const { mode, issuer } = invoicingSetup(this.db, organizationId, branchId);
    if (mode === 'off') throw new ConflictException('Restia todavía no activa la facturación.');
    if (!issuer) throw new ConflictException('Primero guarda los datos fiscales.');
    const files: CertificateFiles = {
      certificate: text(input?.certificate),
      privateKey: text(input?.privateKey),
      password: typeof input?.password === 'string' ? input.password : '',
    };
    if (!files.certificate || !files.privateKey || !files.password) {
      throw new BadRequestException('Sube el archivo .cer, el archivo .key y su contraseña.');
    }
    const info = readCertificate(files, issuer.rfc);
    const account = this.account(mode);
    await this.serial(`csd:${mode}:${issuer.rfc}`, async () => {
      try {
        await facturamaApi.saveCertificate(account, issuer.rfc, files, false);
      } catch (err) {
        // Ya estaba registrado: se reemplaza por el nuevo
        if (!(err instanceof FacturamaRejected)) throw err;
        await facturamaApi.saveCertificate(account, issuer.rfc, files, true);
      }
    });
    const certificate = { ...info, mode, uploadedAt: new Date().toISOString() };
    const list = this.state.certificatesByOrg[organizationId] ?? [];
    this.state.certificatesByOrg[organizationId] = [
      ...list.filter((c) => c.mode !== mode || c.rfc !== info.rfc),
      certificate,
    ];
    this.audit(
      organizationId,
      branchId,
      actor,
      'invoicing.certificate.saved',
      info.rfc,
      `Sello digital ${info.serial} vigente hasta ${info.validUntil.slice(0, 10)}.`,
    );
    return certificate;
  }

  // ---------- Ventas por facturar ----------

  private available(organizationId: string, branchId: string, mode: InvoiceMode): OrderSale[] {
    const { timezone } = this.branch(organizationId, branchId);
    const taken = invoicedOrders(this.db, organizationId, mode);
    return settledSales(this.db, branchId, timezone).filter((s) => !taken.has(s.order.id));
  }

  sales(organizationId: string, branchId: string, date: unknown): InvoiceableSale[] {
    const { mode } = this.ready(organizationId, branchId);
    const day = this.day(organizationId, branchId, date);
    return this.available(organizationId, branchId, mode)
      .filter((s) => s.paidOn === day && !s.onCredit)
      .map(({ order, totalCents, paidOn, paymentForm }) => ({
        orderId: order.id,
        folio: order.folio,
        customerName: order.customer?.name?.trim() || null,
        paidOn,
        totalCents,
        paymentForm,
        code: ticketCode(organizationId, branchId, order.id),
      }));
  }

  private day(organizationId: string, branchId: string, date: unknown): string {
    const day = text(date);
    if (!DATE.test(day) || Number.isNaN(Date.parse(day))) {
      throw new BadRequestException('La fecha no es válida.');
    }
    const { timezone } = this.branch(organizationId, branchId);
    if (day > localDate(new Date().toISOString(), timezone)) {
      throw new BadRequestException('La fecha todavía no llega.');
    }
    return day;
  }

  private globalSales(organizationId: string, branchId: string, period: unknown, date: unknown) {
    const { mode, issuer } = this.ready(organizationId, branchId);
    if (typeof period !== 'string' || !Object.hasOwn(GLOBAL_PERIOD_LABELS, period)) {
      throw new BadRequestException('Elige día, semana, quincena o mes.');
    }
    const kind = period as GlobalPeriod;
    const range = globalRange(kind, this.day(organizationId, branchId, date));
    const { timezone } = this.branch(organizationId, branchId);
    const inRange = settledSales(this.db, branchId, timezone).filter(
      (s) => s.paidOn >= range.from && s.paidOn <= range.to,
    );
    const taken = invoicedOrders(this.db, organizationId, mode);
    const free = inRange.filter((s) => !taken.has(s.order.id));
    const sales = free.filter((s) => !s.onCredit);
    return {
      mode,
      issuer,
      kind,
      range,
      ended: range.to <= localDate(new Date().toISOString(), timezone),
      sales,
      totalCents: sales.reduce((sum, s) => sum + s.totalCents, 0),
      alreadyInvoiced: inRange.length - free.length,
      onCredit: free.length - sales.length,
    };
  }

  previewGlobal(
    organizationId: string,
    branchId: string,
    period: unknown,
    date: unknown,
  ): GlobalInvoicePreview {
    const { range, sales, totalCents, alreadyInvoiced, onCredit } = this.globalSales(
      organizationId,
      branchId,
      period,
      date,
    );
    return {
      ...range,
      sales: sales.map(({ order, paidOn, totalCents: cents }) => ({
        orderId: order.id,
        folio: order.folio,
        paidOn,
        totalCents: cents,
      })),
      totalCents,
      alreadyInvoiced,
      onCredit,
    };
  }

  // ---------- Emisión ----------

  /** Guarda la solicitud antes de enviarla: así una respuesta perdida nunca timbra dos veces */
  private async issue(
    input: {
      organizationId: string;
      branchId: string;
      mode: InvoiceMode;
      issuer: InvoiceIssuer;
      receiver: InvoiceReceiver;
      sales: OrderSale[];
      paymentForm: PaymentForm;
      period: InvoiceRecord['period'];
      email: string | null;
      replaces?: StoredInvoice;
    },
    actor: InvoicingActor,
  ): Promise<InvoiceRecord> {
    const { organizationId, branchId, mode, issuer, receiver, sales, period, replaces } = input;
    this.account(mode);
    const stampSource = this.takeStamp(organizationId, mode);
    const { timezone } = this.branch(organizationId, branchId);
    const now = new Date();
    const lines = sales.map((s) => ({
      totalCents: s.totalCents,
      ...(period ? { ticket: s.order.folio } : {}),
    }));
    const sequence = (this.state.lastFolioByOrg[organizationId] ?? 0) + 1;
    this.state.lastFolioByOrg[organizationId] = sequence;
    // Las letras evitan que dos restaurantes compartan folio en la cuenta de Restia
    const suffix = Array.from({ length: 4 }, () => String.fromCharCode(65 + crypto.randomInt(26)));
    const folio = `${sequence}${suffix.join('')}`;
    const invoice: StoredInvoice = {
      id: crypto.randomUUID(),
      organizationId,
      branchId,
      mode,
      kind: period ? 'global' : 'individual',
      status: 'por_confirmar',
      uuid: null,
      series: issuer.series,
      folio,
      orderIds: sales.map((s) => s.order.id),
      orderFolios: sales.map((s) => s.order.folio),
      issuerRfc: issuer.rfc,
      issuerName: issuer.legalName,
      receiver,
      paymentForm: input.paymentForm,
      ...invoiceAmounts(lines, issuer.vatPercent),
      period,
      email: input.email,
      emailSent: false,
      replacesId: replaces?.id ?? null,
      replacedById: null,
      detail: '',
      createdBy: actor.fullName,
      createdAt: now.toISOString(),
      stampedAt: null,
      cancelledAt: null,
      providerId: null,
      stampSource,
      pending: {
        since: now.toISOString(),
        document: buildInvoiceDocument({
          folio,
          date: localDateTime(now, timezone),
          issuer,
          receiver,
          paymentForm: input.paymentForm,
          lines,
          period,
          replacesUuid: replaces?.uuid,
        }),
      },
      cancellation: null,
    };
    this.invoicesOf(organizationId).push(invoice);
    this.auditInvoice(invoice, actor, 'invoice.requested', `Factura ${folio} solicitada.`);
    await this.serial(invoice.id, () => this.send(invoice, actor));
    await this.afterStamp(invoice, actor);
    return this.view(invoice);
  }

  private async send(invoice: StoredInvoice, actor: InvoicingActor): Promise<void> {
    if (!invoice.pending) return;
    try {
      await this.stamped(
        invoice,
        await facturamaApi.create(this.account(invoice.mode), invoice.pending.document),
        actor,
      );
    } catch (err) {
      if (err instanceof FacturamaRejected || err instanceof FacturamaDenied) {
        this.discard(invoice, actor, err.message);
        throw err;
      }
      if (!invoice.pending) throw err;
      invoice.detail =
        'El servicio de facturación no confirmó. Restia lo revisa solo; no la emitas de nuevo.';
      this.store.persistAndAudit();
    }
  }

  private async stamped(
    invoice: StoredInvoice,
    result: FacturamaInvoice,
    actor: InvoicingActor,
  ): Promise<void> {
    if (result?.Id) invoice.providerId = result.Id;
    if (!invoice.providerId) throw new ServiceUnavailableException('Respuesta incompleta.');
    const uuid =
      uuidOf(result) ||
      uuidOf(await facturamaApi.get(this.account(invoice.mode), invoice.providerId));
    if (!uuid) throw new ServiceUnavailableException('Respuesta incompleta.');
    invoice.uuid = uuid.toUpperCase();
    invoice.status = 'vigente';
    invoice.stampedAt = new Date().toISOString();
    invoice.detail = '';
    invoice.pending = null;
    this.auditInvoice(invoice, actor, 'invoice.stamped', `Folio fiscal ${invoice.uuid}.`);
  }

  /** No se timbró: la venta queda libre y el timbre se devuelve */
  private discard(invoice: StoredInvoice, actor: InvoicingActor, reason: string): void {
    const list = this.invoicesOf(invoice.organizationId);
    const index = list.indexOf(invoice);
    if (index < 0) return;
    list.splice(index, 1);
    invoice.pending = null;
    if (invoice.stampSource === 'extra') {
      this.state.extraStampsByOrg[invoice.organizationId] =
        (this.state.extraStampsByOrg[invoice.organizationId] ?? 0) + 1;
    }
    this.auditInvoice(invoice, actor, 'invoice.discarded', reason.slice(0, 300));
  }

  /** Correo y cancelación de la factura corregida. La nueva ya vale aunque esto falle */
  private async afterStamp(invoice: StoredInvoice, actor: InvoicingActor): Promise<void> {
    if (invoice.status !== 'vigente') return;
    const original = this.invoicesOf(invoice.organizationId).find(
      (i) => i.id === invoice.replacesId,
    );
    if (original && !original.replacedById) {
      original.replacedById = invoice.id;
      original.detail = 'Ya se corrigió con otra factura; falta cancelar esta.';
      this.store.persistAndAudit();
      await this.serial(original.id, () => this.requestCancel(original, '01', actor)).catch(
        () => undefined,
      );
    }
    if (invoice.email && !invoice.emailSent) {
      await this.sendEmail(invoice, invoice.email).catch(() => undefined);
    }
  }

  private async sendEmail(invoice: StoredInvoice, email: string): Promise<void> {
    await facturamaApi.email(this.account(invoice.mode), invoice.providerId!, email);
    invoice.email = email;
    invoice.emailSent = true;
    this.store.persistAndAudit();
  }

  async issueIndividual(
    organizationId: string,
    branchId: string,
    input:
      | { orderId?: unknown; receiver?: ReceiverInput; paymentForm?: unknown; email?: unknown }
      | undefined,
    actor: InvoicingActor,
  ): Promise<InvoiceRecord> {
    const { mode, issuer } = this.ready(organizationId, branchId);
    const receiver = parseReceiver(input?.receiver);
    const email = parseEmail(input?.email);
    const { timezone } = this.branch(organizationId, branchId);
    const orderId = text(input?.orderId);
    const sale = settledSales(this.db, branchId, timezone, new Set([orderId])).find(
      (s) => s.order.id === orderId,
    );
    if (!sale) throw new ConflictException('Esa venta no está pagada o se reembolsó completa.');
    if (sale.onCredit) {
      throw new ConflictException(
        'La venta quedó a cuenta del cliente. Restia todavía no emite facturas de ventas a crédito.',
      );
    }
    if (invoicedOrders(this.db, organizationId, mode).has(orderId)) {
      throw new ConflictException('Esa venta ya tiene factura.');
    }
    const paymentForm = this.paymentForm(input?.paymentForm) ?? sale.paymentForm;
    return this.issue(
      { organizationId, branchId, mode, issuer, receiver, sales: [sale], paymentForm, period: null, email },
      actor,
    );
  }

  private paymentForm(value: unknown): PaymentForm | null {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || !Object.hasOwn(PAYMENT_FORM_LABELS, value)) {
      throw new BadRequestException('La forma de pago no es válida.');
    }
    return value as PaymentForm;
  }

  async issueGlobal(
    organizationId: string,
    branchId: string,
    input: { period?: unknown; date?: unknown; totalCents?: unknown } | undefined,
    actor: InvoicingActor,
  ): Promise<InvoiceRecord> {
    const g = this.globalSales(organizationId, branchId, input?.period, input?.date);
    if (!g.ended) throw new ConflictException('Ese periodo todavía no termina.');
    if (g.sales.length === 0) throw new ConflictException('No hay ventas por facturar en ese periodo.');
    if (g.sales.length > MAX_GLOBAL_TICKETS) {
      throw new ConflictException(
        `Son más de ${MAX_GLOBAL_TICKETS} ventas. Emite la factura global por periodos más cortos.`,
      );
    }
    if (g.totalCents !== input?.totalCents) {
      throw new ConflictException('Las ventas cambiaron. Revisa el total e inténtalo de nuevo.');
    }
    const byForm = new Map<PaymentForm, number>();
    for (const s of g.sales) {
      byForm.set(s.paymentForm, (byForm.get(s.paymentForm) ?? 0) + s.totalCents);
    }
    const [largest] = [...byForm].sort((a, b) => b[1] - a[1]);
    return this.issue(
      {
        organizationId,
        branchId,
        mode: g.mode,
        issuer: g.issuer,
        receiver: {
          rfc: PUBLIC_RFC,
          name: 'PUBLICO EN GENERAL',
          zip: g.issuer.zip,
          regime: '616',
          use: 'S01',
        },
        sales: g.sales,
        paymentForm: largest![0],
        period: { kind: g.kind, ...g.range },
        email: null,
      },
      actor,
    );
  }

  /** Corrige los datos del cliente: emite otra relacionada y cancela la anterior */
  async substitute(
    organizationId: string,
    branchId: string,
    id: string,
    input: { receiver?: ReceiverInput; paymentForm?: unknown; email?: unknown } | undefined,
    actor: InvoicingActor,
  ): Promise<InvoiceRecord> {
    const original = this.findInvoice(organizationId, branchId, id);
    const { mode, issuer } = this.ready(organizationId, branchId);
    if (original.kind !== 'individual') {
      throw new ConflictException('La factura global se cancela y se emite de nuevo.');
    }
    if (
      original.status !== 'vigente' ||
      original.mode !== mode ||
      this.invoicesOf(organizationId).some((i) => i.replacesId === id && i.status !== 'cancelada')
    ) {
      throw new ConflictException('Esa factura ya no se puede corregir.');
    }
    if (original.issuerRfc !== issuer.rfc) {
      throw new ConflictException('La sucursal ya factura con otro RFC. Cancela la factura anterior.');
    }
    const receiver = parseReceiver(input?.receiver);
    const email = parseEmail(input?.email);
    const { timezone } = this.branch(organizationId, branchId);
    const sales = settledSales(this.db, branchId, timezone, new Set(original.orderIds)).filter(
      (s) => original.orderIds.includes(s.order.id),
    );
    if (sales.length === 0) {
      throw new ConflictException('La venta se reembolsó completa: cancela la factura.');
    }
    return this.issue(
      {
        organizationId,
        branchId,
        mode,
        issuer,
        receiver,
        sales,
        paymentForm: this.paymentForm(input?.paymentForm) ?? original.paymentForm,
        period: null,
        email,
        replaces: original,
      },
      actor,
    );
  }

  // ---------- Cancelación y revisión ----------

  async cancel(
    organizationId: string,
    branchId: string,
    id: string,
    reason: unknown,
    actor: InvoicingActor,
  ): Promise<InvoiceRecord> {
    const invoice = this.findInvoice(organizationId, branchId, id);
    const valid = typeof reason === 'string' && Object.hasOwn(CANCEL_REASON_LABELS, reason);
    if (!invoice.replacedById && (!valid || (reason === '04' && invoice.kind !== 'global'))) {
      throw new BadRequestException('Elige el motivo de la cancelación.');
    }
    if (this.invoicesOf(organizationId).some((i) => i.replacesId === id && i.pending)) {
      throw new ConflictException('Espera a que se confirme la factura que la corrige.');
    }
    await this.serial(id, () =>
      this.requestCancel(invoice, invoice.replacedById ? '01' : (reason as CancelReason), actor),
    );
    return this.view(invoice);
  }

  private async requestCancel(
    invoice: StoredInvoice,
    motive: '01' | CancelReason,
    actor: InvoicingActor,
  ): Promise<void> {
    if (invoice.status !== 'vigente' || !invoice.providerId) {
      throw new ConflictException('Solo se cancela una factura vigente.');
    }
    const replacement =
      motive === '01'
        ? this.invoicesOf(invoice.organizationId).find((i) => i.id === invoice.replacedById)
        : undefined;
    const requestedAt = new Date().toISOString();
    let result: FacturamaCancellation;
    try {
      result =
        (await facturamaApi.cancel(
          this.account(invoice.mode),
          invoice.providerId,
          motive,
          replacement?.uuid ?? undefined,
        )) ?? {};
    } catch (err) {
      if (err instanceof FacturamaRejected || err instanceof FacturamaDenied) throw err;
      // Pudo cancelarse: se consulta antes de volver a pedirlo
      invoice.status = 'cancelacion_pendiente';
      invoice.cancellation = { requestedAt, expiresAt: null };
      invoice.detail = 'El servicio de facturación no confirmó la cancelación. Restia lo revisa solo.';
      this.auditInvoice(invoice, actor, 'invoice.cancel.unconfirmed', `Motivo ${motive}.`);
      return;
    }
    const status = text(result.Status).toLowerCase();
    if (status.startsWith('cancel')) return this.cancelled(invoice, actor);
    if (status === 'pending') {
      const expires = Date.parse(text(result.ExpirationDate));
      invoice.status = 'cancelacion_pendiente';
      // Quien recibió la factura tiene 3 días hábiles para aceptar
      invoice.cancellation = {
        requestedAt,
        expiresAt: new Date(
          Number.isNaN(expires) ? Date.now() + 5 * 24 * HOUR : expires,
        ).toISOString(),
      };
      invoice.detail = 'El cliente debe aceptar la cancelación en el portal del SAT.';
      this.auditInvoice(invoice, actor, 'invoice.cancel.requested', `Motivo ${motive}.`);
      return;
    }
    throw new ConflictException(
      'El SAT no permite cancelar esta factura. Puede tener otra relacionada o estar fuera de plazo.',
    );
  }

  private cancelled(invoice: StoredInvoice, actor: InvoicingActor): void {
    invoice.status = 'cancelada';
    invoice.cancelledAt = new Date().toISOString();
    invoice.cancellation = null;
    invoice.detail = '';
    this.checkedAt.delete(invoice.id);
    this.auditInvoice(invoice, actor, 'invoice.cancelled', `Folio fiscal ${invoice.uuid}.`);
  }

  async refresh(
    organizationId: string,
    branchId: string,
    id: string,
    actor: InvoicingActor,
  ): Promise<InvoiceRecord> {
    const invoice = this.findInvoice(organizationId, branchId, id);
    await this.review(invoice, actor);
    return this.view(invoice);
  }

  private async review(invoice: StoredInvoice, actor: InvoicingActor): Promise<void> {
    await this.serial(invoice.id, async () => {
      if (invoice.status === 'por_confirmar') await this.confirm(invoice, actor);
      else if (invoice.status === 'cancelacion_pendiente') await this.confirmCancel(invoice, actor);
    });
    await this.afterStamp(invoice, actor);
  }

  /** Busca primero si sí se timbró; solo si no aparece repite la misma solicitud */
  private async confirm(invoice: StoredInvoice, actor: InvoicingActor): Promise<void> {
    if (!invoice.pending) return;
    const account = this.account(invoice.mode);
    if (!invoice.providerId) {
      const found = (await facturamaApi.find(account, invoice.folio, invoice.issuerRfc)) ?? [];
      const match = found.find((f) => f.Id && String(f.Folio ?? invoice.folio) === invoice.folio);
      if (match) invoice.providerId = match.Id!;
    }
    if (invoice.providerId) {
      await this.stamped(invoice, await facturamaApi.get(account, invoice.providerId), actor);
      return;
    }
    if (Date.now() - Date.parse(invoice.pending.since) > RESEND_WINDOW) {
      this.discard(invoice, actor, 'El proveedor no la timbró dentro del plazo.');
      throw new ConflictException('La factura no se timbró. Emítela de nuevo.');
    }
    await this.send(invoice, actor);
  }

  private async confirmCancel(invoice: StoredInvoice, actor: InvoicingActor): Promise<void> {
    if (!invoice.providerId || !invoice.cancellation) return;
    this.checkedAt.set(invoice.id, Date.now());
    const found = await facturamaApi.get(this.account(invoice.mode), invoice.providerId);
    if (/^cancel/i.test(found?.Status ?? '')) return this.cancelled(invoice, actor);
    const { requestedAt, expiresAt } = invoice.cancellation;
    const limit = expiresAt ? Date.parse(expiresAt) : Date.parse(requestedAt) + CANCEL_GRACE;
    if (Date.now() < limit) return;
    invoice.status = 'vigente';
    invoice.cancellation = null;
    invoice.detail = 'La cancelación no procedió: la factura sigue vigente.';
    this.checkedAt.delete(invoice.id);
    this.auditInvoice(invoice, actor, 'invoice.cancel.failed', invoice.detail);
  }

  async sweep(): Promise<void> {
    const now = Date.now();
    const waiting = Object.values(this.db.invoicesByOrg ?? {})
      .flat()
      .filter(
        (i) =>
          i.status === 'por_confirmar' ||
          (i.status === 'cancelacion_pendiente' && now - (this.checkedAt.get(i.id) ?? 0) > HOUR),
      );
    for (const invoice of waiting) {
      await this.review(invoice, SYSTEM).catch(() => undefined);
    }
  }

  // ---------- Archivos y correo ----------

  private async download(invoice: StoredInvoice, format: unknown): Promise<InvoiceFile> {
    if (format !== 'pdf' && format !== 'xml') throw new BadRequestException('Elige PDF o XML.');
    if (!invoice.providerId || !invoice.uuid) {
      throw new ConflictException('La factura todavía no está confirmada.');
    }
    const file = await facturamaApi.file(
      this.account(invoice.mode),
      invoice.providerId,
      format satisfies InvoiceFileFormat,
    );
    if (!file?.Content) throw new ServiceUnavailableException('No se pudo descargar la factura.');
    return {
      name: `${invoice.uuid}.${format}`,
      contentType: format === 'pdf' ? 'application/pdf' : 'application/xml',
      content: file.Content,
    };
  }

  file(organizationId: string, branchId: string, id: string, format: unknown) {
    return this.download(this.findInvoice(organizationId, branchId, id), format);
  }

  async email(
    organizationId: string,
    branchId: string,
    id: string,
    address: unknown,
  ): Promise<InvoiceRecord> {
    const invoice = this.findInvoice(organizationId, branchId, id);
    const email = parseEmail(address);
    if (!email) throw new BadRequestException('Escribe el correo.');
    if (!invoice.uuid) throw new ConflictException('La factura todavía no está confirmada.');
    await this.sendEmail(invoice, email);
    return this.view(invoice);
  }

  // ---------- Autofactura del cliente ----------

  private ticket(code: unknown) {
    const found = findOrderByTicketCode(this.db, text(code).slice(0, 60));
    if (!found) throw new NotFoundException('No encontramos ese ticket. Revisa el código.');
    const { organizationId, branchId, order } = found;
    const branch = this.branch(organizationId, branchId);
    const setup = invoicingSetup(this.db, organizationId, branchId);
    const invoice =
      setup.mode === 'off'
        ? undefined
        : invoicedOrders(this.db, organizationId, setup.mode).get(order.id);
    const sale = settledSales(this.db, branchId, branch.timezone, new Set([order.id])).find(
      (s) => s.order.id === order.id,
    );
    return { organizationId, branchId, order, branch, setup, invoice, sale };
  }

  private whyNot({ organizationId, branch, setup, sale }: ReturnType<InvoicingService['ticket']>) {
    if (
      !setup.issuer?.selfInvoice ||
      setup.missing.length > 0 ||
      this.saas.isBlocked(organizationId)
    ) {
      return 'Este restaurante no tiene activa la factura en línea. Pídela en caja.';
    }
    if (!sale) return 'La cuenta todavía no está pagada o se reembolsó.';
    if (sale.onCredit) return 'Esta cuenta quedó a crédito. Pide tu factura al restaurante.';
    const today = localDate(new Date().toISOString(), branch.timezone);
    if (today > addDays(sale.paidOn, setup.issuer.selfInvoiceDays)) {
      return 'Terminó el plazo para facturar este ticket. Pregunta en el restaurante.';
    }
    return '';
  }

  lookup(code: unknown): PublicInvoiceTicket {
    const ticket = this.ticket(code);
    const { order, branch, setup, invoice, sale } = ticket;
    const base = {
      folio: order.folio,
      branchName: branch.name,
      issuerName: setup.issuer?.legalName ?? '',
      totalCents: sale?.totalCents ?? 0,
      test: setup.mode === 'test',
    };
    if (invoice?.kind === 'global') {
      return {
        ...base,
        state: 'no_disponible',
        message: 'Este ticket ya entró en la factura global del restaurante. Pide ayuda en caja.',
      };
    }
    if (invoice) {
      return {
        ...base,
        state: 'facturado',
        message: invoice.uuid
          ? 'Este ticket ya tiene factura. Escribe el RFC para descargarla.'
          : 'Tu factura se está confirmando. Vuelve en unos minutos con este mismo código.',
      };
    }
    const message = this.whyNot(ticket);
    return { ...base, state: message ? 'no_disponible' : 'disponible', message };
  }

  async issuePublic(
    input: { code?: unknown; receiver?: ReceiverInput; email?: unknown } | undefined,
  ): Promise<{ uuid: string | null; emailSent: boolean }> {
    const ticket = this.ticket(input?.code);
    if (ticket.invoice) throw new ConflictException('Este ticket ya tiene factura.');
    const reason = this.whyNot(ticket);
    if (reason) throw new ConflictException(reason);
    const { uuid, emailSent } = await this.issueIndividual(
      ticket.organizationId,
      ticket.branchId,
      { orderId: ticket.order.id, receiver: input?.receiver, email: input?.email },
      CUSTOMER,
    );
    return { uuid, emailSent };
  }

  filePublic(
    input: { code?: unknown; rfc?: unknown; format?: unknown } | undefined,
  ): Promise<InvoiceFile> {
    const { invoice } = this.ticket(input?.code);
    if (invoice?.kind !== 'individual' || invoice.receiver.rfc !== upper(input?.rfc)) {
      throw new NotFoundException('No hay una factura de ese ticket con ese RFC.');
    }
    return this.download(invoice, input?.format);
  }

  // ---------- Plataforma ----------

  platformSettings(authHeader: string | undefined): PlatformInvoicingSettings {
    this.saas.assertPlatformAdmin(authHeader);
    const account = (mode: InvoiceMode) => ({
      user: this.state.users[mode],
      hasPassword: Boolean(this.db.encryptedPaymentSecrets?.[passwordKey(mode)]),
    });
    return { mode: this.state.mode, accounts: { test: account('test'), live: account('live') } };
  }

  savePlatformSettings(
    authHeader: string | undefined,
    input:
      | {
          mode?: unknown;
          accounts?: Partial<Record<InvoiceMode, { user?: unknown; password?: unknown }>>;
        }
      | undefined,
  ): PlatformInvoicingSettings {
    const admin = this.saas.assertPlatformAdmin(authHeader);
    const mode = input?.mode;
    if (mode !== 'off' && mode !== 'test' && mode !== 'live') {
      throw new BadRequestException('Elige apagado, prueba o real.');
    }
    const secrets = (this.db.encryptedPaymentSecrets ??= {});
    const { users, certificatesByOrg } = this.state;
    const next = (['test', 'live'] as const).map((key) => {
      const user = text(input?.accounts?.[key]?.user);
      const password = text(input?.accounts?.[key]?.password);
      const changed = user !== users[key];
      const complete = Boolean(user && (password || (!changed && secrets[passwordKey(key)])));
      if (user && !complete) {
        throw new BadRequestException('Escribe también la contraseña de la cuenta de Facturama.');
      }
      if (mode === key && !complete) {
        throw new BadRequestException(
          `Falta la cuenta ${key === 'test' ? 'de prueba' : 'real'} de Facturama.`,
        );
      }
      if (
        changed &&
        Object.values(this.db.invoicesByOrg ?? {}).some((list) =>
          list.some((i) => i.mode === key && (i.pending || i.cancellation)),
        )
      ) {
        throw new ConflictException(
          'Hay facturas por confirmar con la cuenta actual. Espera a que terminen para cambiarla.',
        );
      }
      return { key, user, password, changed };
    });
    for (const { key, user, password, changed } of next) {
      if (changed) {
        // La cuenta nueva no tiene los sellos de los restaurantes
        for (const [org, list] of Object.entries(certificatesByOrg)) {
          certificatesByOrg[org] = list.filter((c) => c.mode !== key);
        }
        delete secrets[passwordKey(key)];
        users[key] = user;
      }
      if (password) secrets[passwordKey(key)] = encryptValue('payments', password);
    }
    this.state.mode = mode satisfies InvoicingMode;
    this.store.persistAndAudit({
      organizationId: 'platform',
      branchId: null,
      actorUserId: admin.email,
      actorName: admin.fullName,
      action: 'platform.invoicing.saved',
      targetType: 'platform',
      targetId: 'invoicing',
      reason: `Facturación en modo ${mode}.`,
    });
    return this.platformSettings(authHeader);
  }

  async testPlatformConnection(
    authHeader: string | undefined,
    input: { mode?: unknown } | undefined,
  ): Promise<{ ok: true }> {
    this.saas.assertPlatformAdmin(authHeader);
    if (input?.mode !== 'test' && input?.mode !== 'live') {
      throw new BadRequestException('Elige la cuenta que quieres probar.');
    }
    try {
      await facturamaApi.certificates(this.account(input.mode));
    } catch (err) {
      if (!(err instanceof FacturamaDenied)) throw err;
      throw new BadRequestException(
        'Facturama no aceptó el usuario o la contraseña. Las cuentas de prueba y real son distintas.',
      );
    }
    return { ok: true };
  }

  addStamps(
    authHeader: string | undefined,
    input: { organizationId?: unknown; amount?: unknown } | undefined,
  ): { extra: number } {
    const admin = this.saas.assertPlatformAdmin(authHeader);
    const organizationId = text(input?.organizationId);
    if (!this.store.findOrganizationById(organizationId)) {
      throw new NotFoundException('Restaurante no encontrado.');
    }
    const amount = Number(input?.amount);
    if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100_000) {
      throw new BadRequestException('Escribe cuántos timbres quieres agregar.');
    }
    const extra = (this.state.extraStampsByOrg[organizationId] ?? 0) + amount;
    if (extra < 0) throw new BadRequestException('El restaurante no tiene tantos timbres extra.');
    this.state.extraStampsByOrg[organizationId] = extra;
    this.audit(
      organizationId,
      null,
      { userId: admin.email, fullName: admin.fullName },
      'platform.invoicing.stamps',
      organizationId,
      `${amount > 0 ? '+' : ''}${amount} timbres extra; saldo ${extra}.`,
    );
    return { extra };
  }
}
