import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  formatMxn,
  type SessionContext,
  type StoreMercadoPagoConnection,
  type StorePaymentPublicState,
  type StorePaymentsOverview,
} from '@mesa-norte/contracts';
import { CashService, type RefundOrderInput } from '../cash/cash.service';
import { decryptValue, encryptValue } from '../common/data-cipher';
import { trustedWebOrigin } from '../common/web-origin';
import { OrdersService } from '../orders/orders.service';
import {
  MercadoPagoRejected,
  mercadoPagoApi,
  type MpOAuthToken,
  type MpPayment,
} from '../saas/mercadopago-api';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';
import {
  CommerceService,
  ONLINE_PAYMENT_UNAVAILABLE,
  storePriceChannel,
  type StorefrontCheckoutInput,
} from './commerce.service';
import type { StorePaymentRecord } from './store-payment-record';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Tiempo que el cliente tiene para pagar */
const PAY_WINDOW = 30 * MINUTE;
/** Pasado este plazo se da por abandonado */
const ABANDONED_AFTER = 45 * MINUTE;
/** Un pago confirmado tan tarde ya no se prepara: se devuelve */
const TOO_LATE = 2 * 60 * MINUTE;
const RENEW_BEFORE = 30 * DAY;
const MAX_PENDING_PER_BRANCH = 200;
const STORE_ACTOR = { userId: 'public-storefront', fullName: 'Tienda en línea' };

const toCents = (value: unknown) => Math.round(Number(value ?? 0) * 100);

/** Cobro de cada restaurante en su tienda, con su propia cuenta de Mercado Pago */
@Injectable()
export class StorePaymentsService implements OnModuleInit, OnModuleDestroy {
  /** Permisos de conexión solicitados: un solo uso, 10 minutos */
  private readonly states = new Map<
    string,
    { organizationId: string; userId: string; redirectUri: string; expiresAt: number }
  >();
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly checkedAt = new Map<string, number>();
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(CommerceService) private readonly commerce: CommerceService,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(CashService) private readonly cash: CashService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.serial('sweep', () => this.sweep()), 5 * MINUTE);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /** Una operación a la vez por clave: aviso, regreso del cliente y revisión llegan juntos */
  private serial<T>(key: string, work: () => Promise<T>): Promise<T> {
    const run = (this.queues.get(key) ?? Promise.resolve()).then(work, work);
    const settled = run.catch(() => undefined).then(() => {
      if (this.queues.get(key) === settled) this.queues.delete(key);
    });
    this.queues.set(key, settled);
    return run;
  }

  private records(): Record<string, StorePaymentRecord> {
    return (this.store.getRawDatabase().storePayments ??= {});
  }

  private connection(organizationId: string): StoreMercadoPagoConnection | null {
    return this.store.getRawDatabase().storeMercadoPagoByOrg?.[organizationId] ?? null;
  }

  private audit(
    organizationId: string,
    actor: { userId: string; fullName: string },
    action: string,
    targetId: string,
    reason: string,
    branchId: string | null = null,
  ): void {
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action,
      targetType: 'store_payment',
      targetId,
      reason,
    });
  }

  // ---------- Conexión del restaurante ----------

  isActive(organizationId: string): boolean {
    const { mode } = this.saas.storePaymentsApp();
    const conn = this.connection(organizationId);
    return Boolean(
      mode !== 'off' &&
        conn?.accepting &&
        !conn.needsReconnect &&
        conn.test === (mode === 'test') &&
        Date.parse(conn.expiresAt) > Date.now(),
    );
  }

  isTest(organizationId: string): boolean {
    return Boolean(this.connection(organizationId)?.test);
  }

  overview(session: SessionContext): StorePaymentsOverview {
    if (session.role !== 'owner' && session.role !== 'manager') {
      throw new ForbiddenException('Solo Dueño o Gerente pueden ver los cobros en línea.');
    }
    const organizationId = session.organization.id;
    const branches = new Set(session.allowedBranches.map((b) => b.id));
    return {
      mode: this.saas.storePaymentsApp().mode,
      active: this.isActive(organizationId),
      connection: this.connection(organizationId),
      issues: Object.values(this.records())
        .filter(
          (r) =>
            r.organizationId === organizationId &&
            branches.has(r.branchId) &&
            (r.status === 'review' || r.status === 'refund_due'),
        )
        .map(({ id, amountCents, status, detail, createdAt }) => ({
          id,
          amountCents,
          status,
          detail,
          createdAt,
        })),
    };
  }

  private assertOwner(session: SessionContext): void {
    if (session.role !== 'owner') {
      throw new ForbiddenException('Solo el Dueño puede conectar la cuenta de Mercado Pago.');
    }
  }

  connect(session: SessionContext, webOrigin: string | undefined): { url: string } {
    this.assertOwner(session);
    const app = this.saas.storePaymentsApp();
    if (app.mode === 'off') {
      throw new ServiceUnavailableException('El cobro en línea todavía no está disponible.');
    }
    const redirectUri = `${trustedWebOrigin(webOrigin)}/conectar-mercadopago`;
    const now = Date.now();
    for (const [key, value] of this.states) if (value.expiresAt < now) this.states.delete(key);
    const state = crypto.randomBytes(32).toString('hex');
    this.states.set(state, {
      organizationId: session.organization.id,
      userId: session.user.id,
      redirectUri,
      expiresAt: now + 10 * MINUTE,
    });
    const url = new URL('https://auth.mercadopago.com/authorization');
    url.search = new URLSearchParams({
      client_id: app.clientId,
      response_type: 'code',
      platform_id: 'mp',
      state,
      redirect_uri: redirectUri,
    }).toString();
    return { url: url.toString() };
  }

  async completeConnection(
    session: SessionContext,
    input: { code?: unknown; state?: unknown },
  ): Promise<StorePaymentsOverview> {
    this.assertOwner(session);
    const key = typeof input?.state === 'string' ? input.state : '';
    const state = this.states.get(key);
    this.states.delete(key);
    const organizationId = session.organization.id;
    if (
      !state ||
      state.expiresAt < Date.now() ||
      state.organizationId !== organizationId ||
      state.userId !== session.user.id ||
      typeof input.code !== 'string' ||
      !input.code
    ) {
      throw new BadRequestException('El permiso venció o ya se usó. Vuelve a conectar tu cuenta.');
    }
    const app = this.saas.storePaymentsApp();
    if (app.mode === 'off') throw new ServiceUnavailableException(ONLINE_PAYMENT_UNAVAILABLE);
    const test = app.mode === 'test';
    let token: MpOAuthToken;
    try {
      token = await mercadoPagoApi.oauthToken({
        client_id: app.clientId,
        client_secret: app.clientSecret,
        grant_type: 'authorization_code',
        code: input.code,
        redirect_uri: state.redirectUri,
        ...(test ? { test_token: true } : {}),
      });
    } catch (err) {
      if (!(err instanceof MercadoPagoRejected)) throw err;
      throw new BadRequestException(
        'Mercado Pago no aceptó el permiso. Vuelve a intentarlo; si se repite, avisa a Restia.',
      );
    }
    this.assertToken(token);
    const account = await mercadoPagoApi.me(token.access_token);
    if (account.site_id !== 'MLM') {
      throw new BadRequestException('Conecta una cuenta de Mercado Pago de México.');
    }
    const sellerId = String(token.user_id);
    const previous = this.connection(organizationId);
    if (previous && previous.sellerId !== sellerId && this.hasOpenPayments(organizationId)) {
      throw new ConflictException(
        'Hay clientes pagando con la cuenta anterior. Intenta cambiarla en 30 minutos.',
      );
    }
    const db = this.store.getRawDatabase();
    (db.storeMercadoPagoByOrg ??= {})[organizationId] = {
      sellerId,
      accountName: account.nickname ?? sellerId,
      test,
      connectedAt: new Date().toISOString(),
      connectedBy: session.user.fullName,
      expiresAt: '',
      needsReconnect: false,
      accepting: true,
    };
    this.saveToken(organizationId, token);
    this.audit(
      organizationId,
      { userId: session.user.id, fullName: session.user.fullName },
      'store_payments.connected',
      sellerId,
      `Cuenta de Mercado Pago ${account.nickname ?? sellerId} conectada${test ? ' (prueba)' : ''}.`,
    );
    return this.overview(session);
  }

  disconnect(session: SessionContext): StorePaymentsOverview {
    this.assertOwner(session);
    const organizationId = session.organization.id;
    const conn = this.connection(organizationId);
    if (!conn) return this.overview(session);
    if (this.hasOpenPayments(organizationId)) {
      conn.accepting = false;
      this.store.persistAndAudit();
      throw new ConflictException(
        'La tienda ya no ofrece Mercado Pago, pero hay pagos en curso. Termina de desconectar en unos 45 minutos.',
      );
    }
    const db = this.store.getRawDatabase();
    delete db.storeMercadoPagoByOrg![organizationId];
    for (const kind of ['access', 'refresh']) {
      delete db.encryptedPaymentSecrets?.[`store:mp:${organizationId}:${kind}`];
    }
    this.audit(
      organizationId,
      { userId: session.user.id, fullName: session.user.fullName },
      'store_payments.disconnected',
      conn.sellerId,
      `Cuenta de Mercado Pago ${conn.accountName} desconectada.`,
    );
    return this.overview(session);
  }

  private hasOpenPayments(organizationId: string): boolean {
    return Object.values(this.records()).some(
      (r) =>
        r.organizationId === organizationId &&
        (r.status === 'pending' || r.status === 'refund_due'),
    );
  }

  private assertToken(token: MpOAuthToken): void {
    if (
      !token?.access_token ||
      !token.refresh_token ||
      !token.user_id ||
      !(Number(token.expires_in) > 0)
    ) {
      throw new ServiceUnavailableException('Mercado Pago no devolvió los permisos completos.');
    }
  }

  private saveToken(organizationId: string, token: MpOAuthToken): void {
    const secrets = (this.store.getRawDatabase().encryptedPaymentSecrets ??= {});
    secrets[`store:mp:${organizationId}:access`] = encryptValue('payments', token.access_token);
    secrets[`store:mp:${organizationId}:refresh`] = encryptValue('payments', token.refresh_token);
    const conn = this.connection(organizationId)!;
    conn.expiresAt = new Date(Date.now() + Number(token.expires_in) * 1000).toISOString();
    conn.needsReconnect = false;
    delete conn.refreshTriedAt;
  }

  private secret(organizationId: string, kind: 'access' | 'refresh'): string {
    const stored =
      this.store.getRawDatabase().encryptedPaymentSecrets?.[`store:mp:${organizationId}:${kind}`];
    return stored ? (decryptValue('payments', stored) ?? '') : '';
  }

  /** Permiso vigente del restaurante. Nunca recurre al de Restia. */
  private async sellerToken(organizationId: string, sellerId?: string): Promise<string> {
    return this.serial(`token:${organizationId}`, async () => {
      const conn = this.connection(organizationId);
      if (!conn) throw new ConflictException('El restaurante no tiene Mercado Pago conectado.');
      if (sellerId && conn.sellerId !== sellerId) {
        throw new ConflictException(
          'Este pago se recibió en otra cuenta de Mercado Pago. Vuelve a conectarla para continuar.',
        );
      }
      const left = Date.parse(conn.expiresAt) - Date.now();
      const triedRecently =
        conn.refreshTriedAt && Date.now() - Date.parse(conn.refreshTriedAt) < 6 * 60 * MINUTE;
      if (left < RENEW_BEFORE && !triedRecently) await this.renew(organizationId, conn);
      const token = this.secret(organizationId, 'access');
      if (!token || Date.parse(conn.expiresAt) <= Date.now()) {
        throw new ConflictException('Vuelve a conectar la cuenta de Mercado Pago del restaurante.');
      }
      return token;
    });
  }

  private async renew(organizationId: string, conn: StoreMercadoPagoConnection): Promise<void> {
    const app = this.saas.storePaymentsApp();
    conn.refreshTriedAt = new Date().toISOString();
    try {
      const token = await mercadoPagoApi.oauthToken({
        client_id: app.clientId,
        client_secret: app.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: this.secret(organizationId, 'refresh'),
        ...(conn.test ? { test_token: true } : {}),
      });
      this.assertToken(token);
      // Durante la espera pudieron desconectar o cambiar la cuenta
      if (this.connection(organizationId) !== conn) return;
      if (String(token.user_id) !== conn.sellerId) return;
      this.saveToken(organizationId, token);
    } catch {
      // El permiso actual sirve hasta su vencimiento; se reintenta en unas horas
    }
    this.store.persistAndAudit();
  }

  /** Si el restaurante retiró el permiso, la tienda deja de ofrecer el pago */
  private async asSeller<T>(
    organizationId: string,
    sellerId: string | undefined,
    work: (token: string) => Promise<T>,
  ): Promise<T> {
    const token = await this.sellerToken(organizationId, sellerId);
    try {
      return await work(token);
    } catch (err) {
      if (err instanceof MercadoPagoRejected && err.providerStatus === 401) {
        const conn = this.connection(organizationId);
        if (conn && this.secret(organizationId, 'access') === token) {
          conn.needsReconnect = true;
          this.store.persistAndAudit();
        }
      }
      throw err;
    }
  }

  // ---------- Pago del cliente ----------

  async start(
    slug: string,
    input: StorefrontCheckoutInput,
    context: { requestKey?: string; webOrigin?: string; apiOrigin: string | null },
  ): Promise<{ payment: { url: string; token: string } }> {
    const { config, quote, cleanCustomerName } = this.commerce.prepareCheckout(slug, input);
    const { organizationId, branchId } = config;
    if (!this.isActive(organizationId)) throw new BadRequestException(ONLINE_PAYMENT_UNAVAILABLE);
    if (input.fulfillment === 'mesa') {
      throw new BadRequestException('Los pedidos en mesa se pagan en el restaurante.');
    }
    const delivery = input.fulfillment === 'domicilio';
    if (delivery && !input.address?.trim()) {
      throw new BadRequestException('Escribe la dirección de entrega.');
    }
    // Lo mismo que validará el pedido: nadie paga algo que después no se pueda crear
    const lines = this.orders.resolveFrozenLineItems(
      organizationId,
      branchId,
      delivery ? 'domicilio' : 'para_llevar',
      input.items ?? [],
      storePriceChannel(input.fulfillment),
    );
    const subtotal = lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
    const amountCents = quote.totalServerCents;
    if (subtotal !== quote.subtotalServerCents || amountCents <= 0) {
      throw new ConflictException('El precio cambió. Actualiza la página y revisa tu pedido.');
    }

    const webOrigin = trustedWebOrigin(context.webOrigin);
    const requestKey = context.requestKey?.trim() || null;
    return this.serial(`start:${branchId}:${requestKey ?? crypto.randomUUID()}`, async () => {
      const pending = Object.values(this.records()).filter(
        (r) => r.branchId === branchId && r.status === 'pending',
      );
      const repeated = requestKey && pending.find((r) => r.requestKey === requestKey);
      if (repeated) return { payment: { url: repeated.url, token: repeated.trackingToken } };
      if (pending.length >= MAX_PENDING_PER_BRANCH) {
        throw new ServiceUnavailableException(
          'Hay demasiados pagos en curso. Intenta en unos minutos o paga al recibir.',
        );
      }

      const id = `tienda-${crypto.randomUUID()}`;
      const trackingToken = `trk-${crypto.randomBytes(16).toString('hex')}`;
      const now = Date.now();
      const expiresAt = new Date(now + PAY_WINDOW).toISOString();
      const back = `${webOrigin}/tienda?slug=${encodeURIComponent(config.slug)}&pago=${trackingToken}`;
      const { sellerId, test } = this.connection(organizationId)!;
      const preference = await this.asSeller(organizationId, sellerId, (token) =>
        mercadoPagoApi.createPreference(token, {
          items: [
            {
              id,
              title: `Pedido en ${config.brandTitle}`.slice(0, 120),
              quantity: 1,
              currency_id: 'MXN',
              unit_price: amountCents / 100,
            },
          ],
          external_reference: id,
          back_urls: { success: back, pending: back, failure: back },
          ...(back.startsWith('https:') ? { auto_return: 'approved' } : {}),
          ...(context.apiOrigin
            ? {
                notification_url: `${context.apiOrigin}/api/v1/webhooks/mercadopago-tienda/${id}?source_news=webhooks`,
              }
            : {}),
          // La cocina no puede esperar un depósito: solo pagos que se aprueban al momento
          binary_mode: true,
          payment_methods: {
            excluded_payment_types: [{ id: 'ticket' }, { id: 'atm' }, { id: 'bank_transfer' }],
          },
          expires: true,
          expiration_date_from: new Date(now - MINUTE).toISOString().replace('Z', '+00:00'),
          expiration_date_to: expiresAt.replace('Z', '+00:00'),
        }),
      );
      if (!preference.init_point?.startsWith('https://')) {
        throw new ServiceUnavailableException('Mercado Pago no devolvió la página de pago.');
      }
      this.records()[id] = {
        id,
        organizationId,
        branchId,
        slug: config.slug,
        trackingToken,
        sellerId,
        test,
        amountCents,
        status: 'pending',
        detail: '',
        url: preference.init_point,
        input: { ...input, customerName: cleanCustomerName, paymentMethod: 'mercadopago' },
        requestKey,
        paymentId: null,
        orderId: null,
        refundedCents: 0,
        refundKeys: [],
        createdAt: new Date(now).toISOString(),
        expiresAt,
      };
      this.store.persistAndAudit();
      return { payment: { url: preference.init_point, token: trackingToken } };
    });
  }

  async publicState(trackingToken: string, paymentId?: string): Promise<StorePaymentPublicState> {
    const record = Object.values(this.records()).find((r) => r.trackingToken === trackingToken);
    if (!record) throw new NotFoundException('Pago no encontrado.');
    const open = record.status === 'pending' || record.status === 'expired';
    if (open && Date.now() - (this.checkedAt.get(record.id) ?? 0) > 4_000) {
      this.checkedAt.set(record.id, Date.now());
      // Si Mercado Pago no responde, el cliente sigue viendo «confirmando»
      await this.confirm(record, paymentId).catch(() => undefined);
    }
    const canPay = record.status === 'pending' && Date.parse(record.expiresAt) > Date.now();
    const messages: Record<StorePaymentRecord['status'], string> = {
      pending: canPay
        ? record.detail || 'Todavía no recibimos la confirmación de tu pago.'
        : 'El tiempo para pagar terminó. Si se hizo un cargo, lo confirmaremos en unos minutos.',
      expired: 'El tiempo para pagar terminó y no se hizo ningún cargo. Haz tu pedido de nuevo.',
      paid: record.test
        ? 'Pago de prueba confirmado. No se cobró dinero real.'
        : 'Pago confirmado. Tu pedido ya está en cocina.',
      refund_due: `No pudimos tomar tu pedido: ${record.detail} Estamos devolviendo tu pago.`,
      returned: `No pudimos tomar tu pedido: ${record.detail} Mercado Pago ya está devolviendo tu dinero.`,
      refunded: 'El restaurante devolvió tu pago.',
      review: 'Recibimos tu pago, pero el restaurante debe revisarlo. Comunícate con ellos.',
    };
    return {
      status: record.status,
      message: messages[record.status],
      amountCents: record.amountCents,
      url: canPay ? record.url : null,
      trackingToken: record.orderId ? record.trackingToken : null,
    };
  }

  /**
   * Aviso de Mercado Pago. Su contenido no se cree: la dirección lleva la referencia
   * secreta del pago y todo lo demás se consulta con el permiso del restaurante.
   */
  async receive(
    reference: string,
    input: { topic?: string; dataId?: string },
  ): Promise<{ received: true }> {
    const record = Object.hasOwn(this.records(), reference) ? this.records()[reference] : undefined;
    if (record && (!input.topic || input.topic === 'payment')) {
      await this.confirm(record, input.dataId);
    }
    return { received: true };
  }

  private confirm(record: StorePaymentRecord, paymentId?: string): Promise<void> {
    return this.serial(record.id, async () => {
      if (record.status === 'refund_due') return this.giveBack(record);
      const found = await this.asSeller(record.organizationId, record.sellerId, async (token) => {
        if (paymentId && /^\d{1,30}$/.test(paymentId)) {
          try {
            const payment = await mercadoPagoApi.getPayment(token, paymentId);
            if (payment.external_reference === record.id) return [payment];
          } catch (err) {
            // Un número inventado en la dirección no debe impedir la búsqueda
            if (!(err instanceof MercadoPagoRejected) || err.providerStatus === 401) throw err;
          }
        }
        return (await mercadoPagoApi.findPayments(token, record.id)).results ?? [];
      });
      for (const payment of found) await this.apply(record, payment);
    });
  }

  private async apply(record: StorePaymentRecord, payment: MpPayment): Promise<void> {
    const id = String(payment.id);
    const seller = String(payment.collector_id ?? payment.collector?.id ?? '');
    if (payment.external_reference !== record.id || seller !== record.sellerId) return;
    if (!record.test && payment.live_mode === false) return;

    if (record.paymentId === id) {
      this.applyExternalRefund(record, payment);
      return;
    }
    if (payment.status === 'rejected' && record.status === 'pending') {
      record.detail = 'Mercado Pago rechazó el pago. Intenta con otra tarjeta.';
      return;
    }
    if (payment.status !== 'approved') return;

    if (record.paymentId) {
      // El cliente pagó dos veces el mismo carrito: el segundo cobro se devuelve completo
      await this.asSeller(record.organizationId, record.sellerId, (token) =>
        mercadoPagoApi.refundPayment(token, id, `restia-${record.id}-dup-${id}`),
      );
      this.audit(
        record.organizationId,
        STORE_ACTOR,
        'store_payments.duplicate_returned',
        record.id,
        `Pago repetido ${id} devuelto en Mercado Pago.`,
        record.branchId,
      );
      return;
    }

    record.paymentId = id;
    if (payment.currency_id !== 'MXN' || toCents(payment.transaction_amount) !== record.amountCents) {
      record.status = 'review';
      record.detail = `El pago ${id} llegó con un importe distinto a ${formatMxn(record.amountCents)}. Revísalo en Mercado Pago.`;
      this.store.persistAndAudit();
      return;
    }
    const approvedAt = Date.parse(payment.date_approved ?? '') || Date.now();
    const problem =
      Date.now() - approvedAt > TOO_LATE
        ? 'la confirmación llegó demasiado tarde.'
        : this.placeOrder(record, id);
    if (!problem) return;
    record.status = 'refund_due';
    record.detail = problem;
    this.audit(
      record.organizationId,
      STORE_ACTOR,
      'store_payments.order_failed',
      record.id,
      `Pago ${id} sin pedido: ${problem} Se devuelve ${formatMxn(record.amountCents)}.`,
      record.branchId,
    );
    await this.giveBack(record);
  }

  /** Crea, envía a cocina y salda el pedido sin pausas. Devuelve el motivo si no se pudo. */
  private placeOrder(record: StorePaymentRecord, paymentId: string): string | null {
    const { organizationId, branchId, input } = record;
    if (!input) return 'el carrito ya no está disponible.';
    try {
      if (this.commerce.prepareCheckout(record.slug, input, true).quote.totalServerCents !== record.amountCents) {
        return 'los precios cambiaron mientras pagabas.';
      }
      const cashSessionId = this.cash.sessionForOnlinePayments(organizationId, branchId, STORE_ACTOR);
      const { order, customerId } = this.commerce.checkoutStorefront(record.slug, input, record.id, {
        trackingToken: record.trackingToken,
        test: record.test,
      });
      record.orderId = order.id;
      record.status = 'paid';
      record.input = null;
      record.detail = '';
      this.cash.payOrder(
        organizationId,
        branchId,
        order.id,
        {
          cashSessionId,
          payments: [
            {
              method: 'transferencia',
              amountAppliedCents: record.amountCents,
              externalReference: `MP:${paymentId}`,
            },
          ],
          ...(customerId ? { customerId } : {}),
        },
        STORE_ACTOR,
        `store-pay:${record.id}`,
      );
      return null;
    } catch (err) {
      if (record.orderId) {
        // El pedido ya está en cocina: no se devuelve el dinero, se avisa al restaurante
        record.status = 'review';
        record.detail = `El pago ${paymentId} se recibió, pero no se anotó en caja. No lo cobres otra vez.`;
        this.store.persistAndAudit();
        return null;
      }
      return err instanceof ConflictException || err instanceof BadRequestException
        ? err.message
        : 'el restaurante no pudo registrarlo.';
    }
  }

  /** Devuelve completo un pago que no llegó a ser pedido */
  private async giveBack(record: StorePaymentRecord): Promise<void> {
    await this.asSeller(record.organizationId, record.sellerId, async (token) => {
      try {
        await mercadoPagoApi.refundPayment(token, record.paymentId!, `restia-${record.id}-return`);
      } catch (err) {
        const current = await mercadoPagoApi.getPayment(token, record.paymentId!);
        if (current.status !== 'refunded') throw err;
      }
    });
    record.status = 'returned';
    record.refundedCents = record.amountCents;
    record.input = null;
    this.store.persistAndAudit();
  }

  // ---------- Devoluciones ----------

  paymentForOrder(organizationId: string, orderId: string): StorePaymentRecord | undefined {
    return Object.values(this.records()).find(
      (r) => r.organizationId === organizationId && r.orderId === orderId,
    );
  }

  /** Primero devuelve en Mercado Pago y, solo si lo acepta, lo anota en caja */
  refund(
    record: StorePaymentRecord,
    input: RefundOrderInput,
    actor: { userId: string; fullName: string; authorizedBy: string },
    requestKey?: string,
  ) {
    const { organizationId, branchId } = record;
    const orderId = record.orderId!;
    return this.serial(record.id, async () => {
      const cashInput: RefundOrderInput = { ...input, method: 'transferencia' };
      const save = () =>
        this.cash.refundOrder(organizationId, branchId, orderId, cashInput, actor, requestKey);
      // Misma solicitud otra vez (se perdió la respuesta): devuelve lo ya registrado
      if (requestKey && record.refundKeys.includes(requestKey)) return save();

      const { amountCents } = this.cash.checkRefund(organizationId, branchId, orderId, cashInput);
      if (amountCents > record.amountCents - record.refundedCents) {
        throw new ConflictException('El reembolso es mayor a lo pagado en Mercado Pago.');
      }
      const everything = amountCents === record.amountCents;
      // La clave cambia solo cuando un reembolso queda anotado: reintentar no devuelve dos veces
      const key = `restia-${record.id}-${record.refundedCents}-${amountCents}`;
      try {
        const result = await this.asSeller(organizationId, record.sellerId, (token) =>
          mercadoPagoApi.refundPayment(
            token,
            record.paymentId!,
            key,
            everything ? undefined : amountCents / 100,
          ),
        );
        if (result.status === 'rejected' || result.status === 'cancelled') {
          throw new MercadoPagoRejected('rechazado', 400);
        }
      } catch (err) {
        if (!(err instanceof MercadoPagoRejected) || err.providerStatus === 401) throw err;
        throw new ConflictException(
          'Mercado Pago no aceptó la devolución. Revisa que tu cuenta tenga saldo suficiente.',
        );
      }
      const saved = save();
      this.markRefunded(record, amountCents);
      if (requestKey) record.refundKeys.push(requestKey);
      this.store.persistAndAudit();
      return saved;
    });
  }

  private markRefunded(record: StorePaymentRecord, cents: number): void {
    record.refundedCents += cents;
    if (record.refundedCents >= record.amountCents) record.status = 'refunded';
  }

  /** Devolución hecha desde Mercado Pago, o contracargo del banco: se refleja en caja */
  private applyExternalRefund(record: StorePaymentRecord, payment: MpPayment): void {
    if (!record.orderId || (record.status !== 'paid' && record.status !== 'review')) return;
    const chargeback = payment.status === 'charged_back';
    const total =
      chargeback || payment.status === 'refunded'
        ? record.amountCents
        : toCents(payment.transaction_amount_refunded);
    const missing = Math.min(total, record.amountCents) - record.refundedCents;
    if (missing <= 0) return;
    this.cash.refundOrder(
      record.organizationId,
      record.branchId,
      record.orderId,
      {
        cashSessionId: this.cash.sessionForOnlinePayments(
          record.organizationId,
          record.branchId,
          STORE_ACTOR,
        ),
        method: 'transferencia',
        amountCents: missing,
        reason: chargeback ? 'Contracargo del banco' : 'Devuelto desde Mercado Pago',
      },
      { ...STORE_ACTOR, authorizedBy: 'Mercado Pago' },
      `store-refund:${record.id}:${record.refundedCents}`,
    );
    this.markRefunded(record, missing);
    this.store.persistAndAudit();
  }

  // ---------- Revisión periódica ----------

  /** Cubre avisos perdidos, devoluciones pendientes y permisos por vencer */
  async sweep(now = Date.now()): Promise<void> {
    let changed = false;
    for (const record of Object.values(this.records())) {
      const age = now - Date.parse(record.createdAt);
      if (record.status === 'expired' && age > 7 * DAY) {
        delete this.records()[record.id];
        this.checkedAt.delete(record.id);
        changed = true;
      } else if (record.status === 'refund_due' || (record.status === 'pending' && age > 3 * MINUTE)) {
        try {
          await this.confirm(record);
          if (record.status === 'pending' && age > ABANDONED_AFTER) {
            record.status = 'expired';
            changed = true;
          }
        } catch {
          // Sin permiso del restaurante no habrá respuesta: no bloquea la cuenta para siempre
          if (record.status === 'pending' && age > DAY) {
            record.status = 'expired';
            changed = true;
          }
        }
      }
    }
    for (const organizationId of Object.keys(
      this.store.getRawDatabase().storeMercadoPagoByOrg ?? {},
    )) {
      await this.sellerToken(organizationId).catch(() => undefined);
    }
    if (changed) this.store.persistAndAudit();
  }
}
