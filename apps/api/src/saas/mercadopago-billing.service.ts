import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  SAAS_DATA_RETENTION_POLICY,
  formatMxn,
  type SaasBillingEvent,
  type SaasPlanCode,
  type SaasSubscriptionRecord,
  type SessionContext,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';
import {
  mercadoPagoApi,
  validMercadoPagoSignature,
  type MpAuthorizedPayment,
  type MpPreapproval,
} from './mercadopago-api';
import { SaasBillingService } from './saas-billing.service';

const DAY_MS = 86_400_000;

export interface MercadoPagoCheckoutInput {
  planCode: SaasPlanCode;
  branchCount?: number;
  couponCode?: string | null;
  /** Correo de la cuenta de Mercado Pago que pagará */
  payerEmail: string;
}

function addMonth(iso: string): string {
  const date = new Date(iso);
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + 1);
  // 31 de enero + 1 mes = fin de febrero, no 3 de marzo
  if (date.getUTCDate() !== day) date.setUTCDate(0);
  return date.toISOString();
}

/** Cobro mensual de Restia a los restaurantes mediante suscripciones de Mercado Pago */
@Injectable()
export class MercadoPagoBillingService {
  /** Una operación a la vez por empresa: evita dos suscripciones por doble clic */
  private readonly busy = new Set<string>();

  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
  ) {}

  private token(): string {
    const token = this.saas.mercadoPagoSecret('access');
    if (!token) throw new ServiceUnavailableException('Mercado Pago no está configurado.');
    return token;
  }

  private async exclusive<T>(organizationId: string, work: () => Promise<T>): Promise<T> {
    if (this.busy.has(organizationId)) {
      throw new ConflictException('Ya hay una operación de pago en curso. Espera un momento.');
    }
    this.busy.add(organizationId);
    try {
      return await work();
    } finally {
      this.busy.delete(organizationId);
    }
  }

  private ownerSubscription(session: SessionContext): SaasSubscriptionRecord {
    if (session.role !== 'owner') {
      throw new ForbiddenException('Solo el Dueño puede administrar el pago de la suscripción.');
    }
    const sub = this.saas.getOrganizationSubscription(session.organization.id);
    const state = sub.mercadoPago;
    // Restia cambió de cuenta (por ejemplo, de prueba a real): la anterior ya no cobra aquí
    if (state && state.status !== 'cancelled' && state.account !== this.account()) {
      state.status = 'cancelled';
      if (state.lastPaidAt) sub.cancelAtPeriodEnd = true;
    }
    return sub;
  }

  /** El Access Token termina con el número de la cuenta que cobra */
  private account(): string {
    return this.token().split('-').pop() ?? '';
  }

  private audit(session: SessionContext, action: string, sub: SaasSubscriptionRecord, reason: string) {
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: null,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action,
      targetType: 'saas_subscription',
      targetId: sub.id,
      reason,
    });
  }

  private addEvent(
    sub: SaasSubscriptionRecord,
    eventId: string,
    type: SaasBillingEvent['type'],
    amountCents: number,
    detail: string,
  ): void {
    this.store.getRawDatabase().saasBillingEvents.push({
      id: `sbe-${crypto.randomUUID()}`,
      eventId,
      organizationId: sub.organizationId,
      type,
      amountCents,
      detail,
      createdAt: new Date().toISOString(),
    });
  }

  // ---------- Dueño del restaurante ----------

  async checkout(
    session: SessionContext,
    input: MercadoPagoCheckoutInput,
    webOrigin: string | undefined,
  ): Promise<{ url: string }> {
    const sub = this.ownerSubscription(session);
    if (!this.saas.mercadoPagoAvailable()) {
      throw new ServiceUnavailableException('El pago con Mercado Pago todavía no está activo.');
    }
    const payerEmail = typeof input?.payerEmail === 'string' ? input.payerEmail.trim() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payerEmail)) {
      throw new BadRequestException('Escribe el correo de tu cuenta de Mercado Pago.');
    }
    const backUrl = this.returnPage(webOrigin);
    const quote = this.saas.quoteSubscription(input.planCode, input.branchCount, input.couponCode);
    if (quote.totalWithIvaCents <= 0) {
      throw new BadRequestException('Este plan no tiene un importe por cobrar.');
    }

    return this.exclusive(session.organization.id, async () => {
      const token = this.token();
      const previous = sub.mercadoPago;
      if (previous && previous.status !== 'cancelled') {
        this.applySubscription(sub, await mercadoPagoApi.getSubscription(token, previous.id));
        if (previous.status === 'authorized' || previous.status === 'paused') {
          throw new ConflictException('Ya tienes una suscripción activa en Mercado Pago.');
        }
        if (previous.status === 'pending') {
          // El enlace anterior deja de servir antes de crear otro: nunca hay dos cobros
          await mercadoPagoApi.updateSubscription(token, previous.id, { status: 'cancelled' });
          previous.status = 'cancelled';
        }
      }

      const reference = `restia-${crypto.randomUUID()}`;
      const paidUntil = this.firstChargeDate(sub);
      const created = await mercadoPagoApi.createSubscription(token, {
        reason: `Restia ${quote.planName} · ${quote.branchCount} sucursal(es)`.slice(0, 60),
        external_reference: reference,
        payer_email: payerEmail,
        back_url: backUrl,
        status: 'pending',
        auto_recurring: {
          frequency: 1,
          frequency_type: 'months',
          transaction_amount: quote.totalWithIvaCents / 100,
          currency_id: 'MXN',
          ...(paidUntil ? { start_date: paidUntil } : {}),
        },
      });
      if (!created.id || !created.init_point?.startsWith('https://')) {
        throw new ServiceUnavailableException('Mercado Pago no devolvió la página de pago.');
      }
      sub.mercadoPago = {
        id: created.id,
        account: this.account(),
        reference,
        status: 'pending',
        quote,
        nextPaymentDate: paidUntil,
        lastPaidAt: previous?.lastPaidAt ?? null,
      };
      this.audit(
        session,
        'saas.mercadopago.checkout',
        sub,
        `Pago mensual iniciado por ${formatMxn(quote.totalWithIvaCents)} con IVA.`,
      );
      return { url: created.init_point };
    });
  }

  /** Respeta los días de prueba o ya pagados: el primer cobro ocurre al terminar */
  private firstChargeDate(sub: SaasSubscriptionRecord): string | null {
    const until =
      sub.status === 'trialing'
        ? sub.trialEndsAt
        : sub.status === 'active' && sub.mercadoPago?.lastPaidAt
          ? sub.currentPeriodEnd
          : null;
    return until && Date.parse(until) - Date.now() > DAY_MS ? until : null;
  }

  private returnPage(webOrigin: string | undefined): string {
    const origin = process.env.RESTIA_WEB_ORIGIN?.trim() || webOrigin;
    try {
      const url = new URL(origin ?? '');
      if (url.protocol === 'https:' || url.hostname === 'localhost') {
        return `${url.origin}/administracion/suscripcion?mp=regreso`;
      }
    } catch {
      // Se informa abajo
    }
    throw new BadRequestException('Abre Restia desde su dirección https para pagar.');
  }

  /** El plan nuevo se cobra, y se activa, en el siguiente pago */
  async changePlan(
    session: SessionContext,
    input: Omit<MercadoPagoCheckoutInput, 'payerEmail'>,
  ): Promise<SaasSubscriptionRecord> {
    const sub = this.ownerSubscription(session);
    const quote = this.saas.quoteSubscription(input.planCode, input.branchCount, input.couponCode);
    if (quote.totalWithIvaCents <= 0) {
      throw new BadRequestException('Este plan no tiene un importe por cobrar.');
    }
    return this.exclusive(session.organization.id, async () => {
      const state = sub.mercadoPago;
      if (state?.status !== 'authorized') {
        throw new ConflictException('Primero activa el pago con Mercado Pago.');
      }
      await mercadoPagoApi.updateSubscription(this.token(), state.id, {
        auto_recurring: {
          transaction_amount: quote.totalWithIvaCents / 100,
          currency_id: 'MXN',
        },
      });
      state.quote = quote;
      this.audit(
        session,
        'saas.mercadopago.plan_scheduled',
        sub,
        `Cambio a ${quote.planName} programado: ${formatMxn(quote.totalWithIvaCents)} al mes con IVA.`,
      );
      return sub;
    });
  }

  async cancel(session: SessionContext): Promise<SaasSubscriptionRecord> {
    const sub = this.ownerSubscription(session);
    return this.exclusive(session.organization.id, async () => {
      const state = sub.mercadoPago;
      if (!state || state.status === 'cancelled') {
        throw new ConflictException('No hay una suscripción de Mercado Pago por cancelar.');
      }
      await mercadoPagoApi.updateSubscription(this.token(), state.id, { status: 'cancelled' });
      this.applySubscription(sub, { id: state.id, status: 'cancelled' });
      this.audit(session, 'saas.mercadopago.canceled', sub, 'El Dueño canceló el cobro mensual.');
      return sub;
    });
  }

  /** Consulta directa, por si un aviso tarda o se pierde */
  async sync(session: SessionContext): Promise<SaasSubscriptionRecord> {
    const sub = this.ownerSubscription(session);
    return this.exclusive(session.organization.id, async () => {
      const state = sub.mercadoPago;
      if (!state || state.account !== this.account()) return sub;
      const token = this.token();
      this.applySubscription(sub, await mercadoPagoApi.getSubscription(token, state.id));
      const { results = [] } = await mercadoPagoApi.listCharges(token, state.id);
      results
        .sort((a, b) => Date.parse(a.debit_date) - Date.parse(b.debit_date))
        .forEach((charge) => this.applyCharge(sub, charge));
      this.store.persistAndAudit();
      return sub;
    });
  }

  // ---------- Avisos de Mercado Pago ----------

  async receive(input: {
    signature?: string;
    requestId?: string;
    dataId?: string;
    topic?: string;
  }): Promise<{ received: true }> {
    const secret = this.saas.mercadoPagoSecret('webhook');
    if (!secret || !validMercadoPagoSignature({ ...input, secret })) {
      throw new UnauthorizedException('Firma de Mercado Pago inválida.');
    }
    const dataId = input.dataId!.trim();
    // El aviso solo indica qué consultar: el estado y el importe se leen siempre de la API
    if (input.topic === 'subscription_preapproval') {
      const sub = this.findBySubscription(dataId);
      if (sub) this.applySubscription(sub, await mercadoPagoApi.getSubscription(this.token(), dataId));
    } else if (input.topic === 'subscription_authorized_payment') {
      const charge = await mercadoPagoApi.getCharge(this.token(), dataId);
      const sub = this.findBySubscription(charge.preapproval_id);
      if (sub) this.applyCharge(sub, charge);
    } else {
      return { received: true };
    }
    this.store.persistAndAudit();
    return { received: true };
  }

  private findBySubscription(id: string): SaasSubscriptionRecord | undefined {
    return Object.values(this.store.getRawDatabase().saasSubscriptionsByOrg).find(
      (sub) => sub.mercadoPago?.id === id,
    );
  }

  private applySubscription(sub: SaasSubscriptionRecord, remote: MpPreapproval): void {
    const state = sub.mercadoPago;
    if (!state || remote.id !== state.id || state.status === 'cancelled') return;
    if (remote.external_reference && String(remote.external_reference) !== state.reference) return;
    const changed = remote.status !== state.status;
    state.status = remote.status;
    state.nextPaymentDate = remote.next_payment_date ?? state.nextPaymentDate;
    if (!changed) return;

    sub.updatedAt = new Date().toISOString();
    if (remote.status === 'authorized') {
      sub.cancelAtPeriodEnd = false;
      sub.canceledAt = null;
      sub.dataRetentionUntil = null;
    } else if (remote.status === 'cancelled' && state.lastPaidAt) {
      // Conserva lo ya pagado; al terminar el periodo se cierra solo
      sub.cancelAtPeriodEnd = true;
      sub.canceledAt = sub.updatedAt;
      this.addEvent(
        sub,
        `mp:${state.id}:cancelled`,
        'subscription.canceled',
        0,
        `Cobro mensual cancelado en Mercado Pago. Acceso hasta ${sub.currentPeriodEnd.slice(0, 10)}.`,
      );
    }
  }

  private applyCharge(sub: SaasSubscriptionRecord, charge: MpAuthorizedPayment): void {
    const state = sub.mercadoPago;
    const result = charge.payment?.status;
    if (!state || charge.preapproval_id !== state.id) return;
    if (result !== 'approved' && result !== 'rejected') return;

    const processed = this.store.getRawDatabase().processedStripeEventIds;
    const approvedKey = `mp:${charge.id}:approved`;
    const key = result === 'approved' ? approvedKey : `mp:${charge.id}:rejected:${charge.retry_attempt ?? 0}`;
    if (processed[key] || processed[approvedKey]) return;

    const amountCents = Math.round(Number(charge.transaction_amount) * 100);
    const now = new Date().toISOString();
    processed[key] = { type: `mercadopago.${result}`, receivedAt: now };
    sub.updatedAt = now;
    // Un cobro atrasado o de un mes anterior no debe mover el periodo vigente hacia atrás
    const stale = Boolean(state.lastPaidAt && Date.parse(charge.debit_date) <= Date.parse(state.lastPaidAt));

    if (result === 'rejected') {
      this.addEvent(
        sub,
        key,
        'invoice.payment_failed',
        amountCents,
        'Mercado Pago no pudo hacer el cobro. Volverá a intentarlo; revisa tu medio de pago.',
      );
      if (stale || !state.lastPaidAt) return;
      sub.paymentRetryCount += 1;
      sub.status = 'grace_period';
      sub.gracePeriodEndsAt ??= new Date(
        Date.now() + SAAS_DATA_RETENTION_POLICY.gracePeriodDays * DAY_MS,
      ).toISOString();
      return;
    }

    const matchesQuote = amountCents === state.quote.totalWithIvaCents;
    const matchesCurrent = Boolean(state.lastPaidAt) && amountCents === sub.totalWithIvaCents;
    if (charge.currency_id !== 'MXN' || (!matchesQuote && !matchesCurrent)) {
      this.addEvent(
        sub,
        key,
        'invoice.paid',
        amountCents,
        'Pago recibido con un importe distinto al del plan. No se aplicó; requiere revisión.',
      );
      return;
    }
    this.addEvent(
      sub,
      key,
      'invoice.paid',
      amountCents,
      `Pago de Mercado Pago confirmado (${formatMxn(amountCents)}).`,
    );
    if (stale) return;

    if (matchesQuote) this.saas.applyQuote(sub, state.quote);
    state.lastPaidAt = charge.debit_date;
    sub.status = 'active';
    sub.trialEndsAt = null;
    sub.gracePeriodEndsAt = null;
    sub.paymentRetryCount = 0;
    sub.currentPeriodStart = new Date(charge.debit_date).toISOString();
    sub.currentPeriodEnd = addMonth(charge.debit_date);
  }

  // ---------- Plataforma ----------

  /** Comprueba el token guardado sin crear cobros */
  async testConnection(
    authHeader: string | undefined,
  ): Promise<{ ok: true; testAccount: boolean; detail: string }> {
    this.saas.assertPlatformAdmin(authHeader);
    const account = await mercadoPagoApi.me(this.token());
    if (account.site_id !== 'MLM') {
      throw new BadRequestException('La cuenta de Mercado Pago no es de México.');
    }
    const testAccount = Boolean(account.tags?.includes('test_user') || account.test_data?.test_user);
    return {
      ok: true,
      testAccount,
      detail: testAccount
        ? 'Conexión correcta con una cuenta de prueba: no se cobra dinero real.'
        : 'Conexión correcta con una cuenta real: los cobros serán reales.',
    };
  }
}
