import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import Stripe from 'stripe';
import { randomUUID } from 'node:crypto';
import type { SaasSubscriptionRecord } from '@mesa-norte/contracts';

export type SandboxSubscription = SaasSubscriptionRecord & {
  sandbox?: {
    customer?: string;
    account?: string;
    attempt?: string;
    checkout?: string;
    subscription?: string;
  };
};

export function sandboxEnabled() {
  return process.env.RESTIA_STRIPE_SANDBOX === 'true' && process.env.NODE_ENV !== 'production';
}

export function sandboxClient() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!sandboxEnabled() || !key?.startsWith('sk_test_') ||
      !process.env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_')) {
    throw new ServiceUnavailableException('Stripe requiere claves de prueba y firma de webhook en el servidor.');
  }
  return new Stripe(key, { maxNetworkRetries: 2 });
}

function returnPage() {
  const url = new URL(process.env.RESTIA_STRIPE_WEB_ORIGIN || 'http://localhost:3000');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname))) {
    throw new BadRequestException('Origen de retorno de Stripe inválido.');
  }
  return url.origin + '/administracion/suscripcion';
}

export function verifyEvent(stripe: Stripe, raw?: Buffer, signature?: string) {
  if (!raw || !signature) throw new BadRequestException('Falta la firma de Stripe.');
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(raw, signature, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch {
    throw new BadRequestException('Firma Stripe inválida.');
  }
  if (event.livemode || event.account) throw new ForbiddenException('Se requiere un evento de prueba de la plataforma.');
  return event;
}

export async function openStripe(stripe: Stripe, sub: SandboxSubscription, action: string, save: () => void) {
  const page = returnPage();
  const state = sub.sandbox ??= {};
  const metadata = { restia_org: sub.organizationId };
  if (action === 'discard' && state.checkout && !state.subscription) {
    const id = state.checkout;
    const pending = await stripe.checkout.sessions.retrieve(id);
    if (pending.status === 'open') await stripe.checkout.sessions.expire(id);
    else if (pending.status !== 'expired') throw new ConflictException('Esperando confirmación de Stripe.');
    if (state.checkout === id && !state.subscription) {
      delete state.attempt;
      delete state.checkout;
      save();
    }
    return { url: page };
  }
  if (action === 'direct') {
    if (!state.account) throw new ConflictException('Primero vincula el restaurante con Connect.');
    const merchant = await stripe.v2.core.accounts.retrieve(state.account, { include: ['configuration.merchant'] });
    if (merchant.livemode || merchant.metadata?.restia_org !== sub.organizationId ||
        merchant.configuration?.merchant?.capabilities?.card_payments?.status !== 'active') {
      throw new ConflictException('Completa el alta de Connect y habilita los pagos con tarjeta.');
    }
    // Isolated capability check. No order or cash register entry is created.
    const test = await stripe.checkout.sessions.create({
      mode: 'payment', metadata,
      success_url: page + '?stripe=connect', cancel_url: page,
      line_items: [{ quantity: 1, price_data: {
        currency: 'mxn', unit_amount: 2000, product_data: { name: 'Restia · Prueba de Connect sin pedido' },
      } }],
    }, { stripeAccount: state.account, idempotencyKey: 'restia-direct-' + randomUUID() });
    if (!test.url) throw new ConflictException('No se pudo iniciar la prueba de Connect.');
    return { url: test.url };
  }
  if (action === 'connect') {
    if (!state.account) {
      const account = await stripe.v2.core.accounts.create({
        dashboard: 'full', identity: { country: 'mx' }, display_name: 'Restia Sandbox ' + sub.organizationId,
        defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
        configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
        metadata,
      }, { idempotencyKey: 'restia-merchant-' + sub.organizationId });
      state.account = account.id;
      save();
    }
    const link = await stripe.v2.core.accountLinks.create({
      account: state.account,
      use_case: { type: 'account_onboarding', account_onboarding: {
        refresh_url: page, return_url: page,
      } },
    });
    return { url: link.url };
  }
  if (action === 'portal' && state.customer) {
    const portal = await stripe.billingPortal.sessions.create({ customer: state.customer, configuration: process.env.RESTIA_STRIPE_PORTAL_CONFIG || undefined, return_url: page });
    return { url: portal.url };
  }
  if (action !== 'checkout' || state.subscription) throw new ConflictException('Consulta la suscripción en el portal.');
  if (state.checkout) {
    const pending = await stripe.checkout.sessions.retrieve(state.checkout);
    if (pending.status === 'open' && pending.url) return { url: pending.url };
    if (pending.status !== 'expired') throw new ConflictException('Esperando confirmación de Stripe.');
    delete state.checkout;
    delete state.attempt;
  }

  const tax = process.env.RESTIA_STRIPE_TAX !== 'false';
  const amount = tax ? sub.netBeforeIvaCents : sub.totalWithIvaCents;
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new BadRequestException('Importe de prueba inválido.');
  state.attempt ??= randomUUID();
  const attempt = state.attempt;
  save();
  if (!state.customer) {
    const customer = await stripe.customers.create({ metadata }, { idempotencyKey: 'restia-customer-' + sub.organizationId });
    state.customer = sub.stripeCustomerId = customer.id;
    sub.stripePortalUrl = '';
    save();
  }
  const checkout = await stripe.checkout.sessions.create({
    mode: 'subscription', ui_mode: 'hosted', customer: state.customer,
    client_reference_id: sub.organizationId,
    success_url: page + '?stripe=return', cancel_url: page,
    billing_address_collection: 'required', customer_update: { address: 'auto' },
    automatic_tax: { enabled: tax },
    subscription_data: { metadata: { ...metadata, restia_attempt: attempt }, billing_mode: { type: 'flexible' } },
    line_items: [{ quantity: 1, price_data: {
      currency: 'mxn', unit_amount: amount, recurring: { interval: 'month' },
      tax_behavior: tax ? 'exclusive' : 'inclusive',
      product_data: { name: 'Restia ' + sub.planCode + ' · Sucursales: ' + sub.branchCount },
    } }],
  }, { idempotencyKey: 'restia-sub-' + attempt });
  if (!checkout.url) throw new ConflictException('Checkout no disponible.');
  if (state.attempt === attempt && !state.subscription) state.checkout = checkout.id;
  save();
  return { url: checkout.url };
}

export async function currentBillingEvent(stripe: Stripe, event: Stripe.Event) {
  let id: string | undefined;
  let invoice: Stripe.Invoice | undefined;
  if (event.type === 'invoice.paid' || event.type === 'invoice.payment_failed') {
    invoice = event.data.object;
    const ref = invoice.parent?.subscription_details?.subscription;
    id = typeof ref === 'string' ? ref : ref?.id;
  } else if (event.type === 'customer.subscription.deleted' || event.type === 'customer.subscription.updated' ||
             event.type === 'customer.subscription.created') {
    id = event.data.object.id;
  }
  if (!id) return;
  const remote = await stripe.subscriptions.retrieve(id);
  const customer = typeof remote.customer === 'string' ? remote.customer : remote.customer.id;
  const latest = typeof remote.latest_invoice === 'string' ? remote.latest_invoice : remote.latest_invoice?.id;
  if (remote.livemode || !remote.metadata.restia_org || !remote.metadata.restia_attempt) return;
  if (invoice && (invoice.id !== latest || invoice.currency !== 'mxn' || invoice.customer !== customer)) return;
  if (event.type === 'invoice.paid' && remote.status !== 'active') return;
  if (event.type === 'invoice.payment_failed' && !['incomplete','past_due','unpaid'].includes(remote.status)) return;
  return { remote, customer, invoice };
}
