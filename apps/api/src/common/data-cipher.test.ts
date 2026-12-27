import { ticketCode } from '../invoicing/ticket-code';
import * as crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentsCfdiService } from '../payments-cfdi/payments-cfdi.service';
import { TenantStoreService } from '../store/tenant-store.service';
import {
  decryptValue,
  describeRotation,
  encryptValue,
  rotateStoredSecrets,
  type EncryptedState,
} from './data-cipher';

const KEY_A = 'a'.repeat(20) + crypto.randomBytes(24).toString('hex');
const KEY_B = 'b'.repeat(20) + crypto.randomBytes(24).toString('hex');

/** Formato exacto que escribían las versiones anteriores */
function legacySeal(plain: string, secret: string): string {
  const key = crypto.createHash('sha256').update(secret).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${enc.toString('hex')}`;
}

const legacyState = (): EncryptedState => ({
  encryptedHrSecrets: {
    'hr:curp:p1': legacySeal('GOMA900101HSLXXX01', 'restia-hr-pii-aes256-key-v2'),
    'hr:clabe:p1': `aes256gcm:${legacySeal('012345678901234567', 'restia-hr-pii-aes256-key-v2')}`,
  },
  encryptedPaymentSecrets: {
    'mp:access:b1': legacySeal('APP_USR-1', 'mesa-norte-phase13-sandbox-aes256-key'),
    'global:stripe:secret': legacySeal('sk_test_ñ', 'restia-global-pay-key'),
  },
});

const readAll = (db: EncryptedState) => ({
  curp: decryptValue('hr', db.encryptedHrSecrets!['hr:curp:p1']!),
  clabe: decryptValue('hr', db.encryptedHrSecrets!['hr:clabe:p1']!),
  access: decryptValue('payments', db.encryptedPaymentSecrets!['mp:access:b1']!),
  stripe: decryptValue('payments', db.encryptedPaymentSecrets!['global:stripe:secret']!),
});
const ORIGINAL = {
  curp: 'GOMA900101HSLXXX01',
  clabe: '012345678901234567',
  access: 'APP_USR-1',
  stripe: 'sk_test_ñ',
};

beforeEach(() => {
  for (const name of [
    'APP_ENCRYPTION_KEY',
    'APP_ENCRYPTION_KEY_PREVIOUS',
    'HR_DATA_ENCRYPTION_KEY',
    'PAYMENT_CFDI_ENCRYPTION_KEY',
    'SELF_INVOICE_TOKEN_KEY',
  ]) {
    vi.stubEnv(name, '');
  }
});
afterEach(() => vi.unstubAllEnvs());

describe('Cambio de clave de cifrado', () => {
  it('sin clave configurada no modifica nada', () => {
    const db = legacyState();
    const before = JSON.stringify(db);
    const result = rotateStoredSecrets(db);
    expect(JSON.stringify(db)).toBe(before);
    expect(result).toMatchObject({ configured: false, changed: false, unreadable: [] });
    expect(readAll(db)).toEqual(ORIGINAL);
  });

  it('recifra todo lo anterior y ya no se abre con la clave pública', () => {
    const db = legacyState();
    vi.stubEnv('APP_ENCRYPTION_KEY', KEY_A);
    expect(rotateStoredSecrets(db)).toMatchObject({ rotated: 4, current: 4, unreadable: [] });
    expect(readAll(db)).toEqual(ORIGINAL);

    const after = JSON.stringify(db);
    expect(rotateStoredSecrets(db)).toMatchObject({ rotated: 0, current: 4, changed: false });
    expect(JSON.stringify(db)).toBe(after);

    vi.stubEnv('APP_ENCRYPTION_KEY', '');
    expect(Object.values(readAll(db))).toEqual([null, null, null, null]);
  });

  it('lee lo cifrado con las variables anteriores', () => {
    vi.stubEnv('HR_DATA_ENCRYPTION_KEY', 'mi-clave-vieja');
    const db: EncryptedState = {
      encryptedHrSecrets: { x: legacySeal('dato', 'mi-clave-vieja') },
    };
    vi.stubEnv('APP_ENCRYPTION_KEY', KEY_A);
    expect(rotateStoredSecrets(db).rotated).toBe(1);
    expect(decryptValue('hr', db.encryptedHrSecrets!.x!)).toBe('dato');
  });

  it('una clave equivocada no daña los datos, y se recuperan con la anterior', () => {
    const db = legacyState();
    vi.stubEnv('APP_ENCRYPTION_KEY', KEY_A);
    rotateStoredSecrets(db);
    const before = JSON.stringify([db.encryptedHrSecrets, db.encryptedPaymentSecrets]);

    vi.stubEnv('APP_ENCRYPTION_KEY', KEY_B);
    const wrong = rotateStoredSecrets(db);
    expect(wrong.unreadable).toHaveLength(4);
    expect(JSON.stringify([db.encryptedHrSecrets, db.encryptedPaymentSecrets])).toBe(before);
    const log = describeRotation(wrong).join('\n');
    expect(log).toContain('4 datos no se pueden leer');
    expect(log).not.toContain(KEY_B);

    vi.stubEnv('APP_ENCRYPTION_KEY_PREVIOUS', KEY_A);
    expect(rotateStoredSecrets(db)).toMatchObject({ rotated: 4, unreadable: [] });
    vi.stubEnv('APP_ENCRYPTION_KEY_PREVIOUS', '');
    expect(readAll(db)).toEqual(ORIGINAL);
  });

  it('ignora una clave corta y avisa', () => {
    vi.stubEnv('APP_ENCRYPTION_KEY', 'corta');
    const db = legacyState();
    const result = rotateStoredSecrets(db);
    expect(result.configured).toBe(false);
    expect(describeRotation(result)[0]).toContain('se ignoró');
    expect(readAll(db)).toEqual(ORIGINAL);
  });

  it('detecta datos alterados y separa los usos', () => {
    vi.stubEnv('APP_ENCRYPTION_KEY', KEY_A);
    const sealed = encryptValue('hr', 'dato');
    expect(decryptValue('hr', sealed)).toBe('dato');
    expect(decryptValue('payments', sealed)).toBeNull();
    expect(decryptValue('hr', sealed.slice(0, -1) + (sealed.endsWith('0') ? '1' : '0'))).toBeNull();
    expect(decryptValue('hr', 'basura')).toBeNull();
  });
});

describe('Uso de la clave en cobros y facturación', () => {
  const setup = () => {
    const store = new TenantStoreService();
    const service = new PaymentsCfdiService(store, {} as never);
    const [branchId, orders] = Object.entries(store.getRawDatabase().ordersByBranch).find(
      ([, list]) => list.length > 0,
    )!;
    return { store, service, branchId, order: orders[0]! };
  };

  it('el ticket impreso antes del cambio sigue sirviendo; uno posterior exige la clave nueva', () => {
    const { store, service, branchId, order } = setup();
    const oldToken = ticketCode(order.organizationId, branchId, order.id);
    vi.stubEnv('APP_ENCRYPTION_KEY', KEY_A);
    order.createdAt = new Date(Date.now() - 60_000).toISOString();
    rotateStoredSecrets(store.getRawDatabase());

    const newToken = ticketCode(order.organizationId, branchId, order.id);
    expect(newToken).not.toBe(oldToken);
    expect(service.lookupSelfInvoiceTicket(newToken).orderId).toBe(order.id);
    expect(service.lookupSelfInvoiceTicket(oldToken).orderId).toBe(order.id);

    order.createdAt = new Date(Date.now() + 60_000).toISOString();
    expect(() => service.lookupSelfInvoiceTicket(oldToken)).toThrow();
    expect(service.lookupSelfInvoiceTicket(newToken).orderId).toBe(order.id);
  });

  it('los avisos de cobro usan el secreto guardado tras reiniciar y rechazan el predecible', () => {
    const { store, service, branchId } = setup();
    const payload = {
      eventId: 'evt-1',
      eventType: 'payment.updated',
      eventSequence: 1,
      providerPaymentId: 'p-1',
      externalReference: 'no-existe',
      merchantAccountId: 'm-1',
      currency: 'MXN',
      amountCents: 100,
      providerStatus: 'approved',
    } as Parameters<PaymentsCfdiService['processMercadoPagoWebhook']>[1];
    const sign = (secret: string) =>
      crypto
        .createHmac('sha256', secret)
        .update('evt-1|p-1|no-existe|m-1|100|MXN|approved|1')
        .digest('hex');
    const db = store.getRawDatabase();
    db.merchantPaymentConfigByBranch[branchId] ??= { organizationId: 'org' } as never;

    const guess = `whsec_sandbox_${branchId}`;
    expect(() => service.processMercadoPagoWebhook(branchId, payload, sign(guess))).toThrow('inválida');

    db.encryptedPaymentSecrets = {
      [`mp:webhook:${branchId}`]: encryptValue('payments', 'secreto-real'),
    };
    const restarted = new PaymentsCfdiService(store, {} as never);
    expect(
      restarted.processMercadoPagoWebhook(branchId, payload, sign('secreto-real')).outcome,
    ).toBe('rejected_recorded');
    expect(() => restarted.processMercadoPagoWebhook(branchId, payload, sign(guess))).toThrow('inválida');
  });
});
