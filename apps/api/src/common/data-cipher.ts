import * as crypto from 'node:crypto';

/**
 * Cifrado de datos guardados (CURP, CLABE, credenciales de cobro).
 *
 * `APP_ENCRYPTION_KEY` es la única clave que se configura; de ella sale una subclave por
 * uso. Las claves anteriores solo sirven para leer: al arrancar, lo que siga cifrado con
 * ellas se vuelve a cifrar con la actual.
 */
export type CipherPurpose = 'hr' | 'payments' | 'providers';

const MIN_KEY_LENGTH = 32;
const VERSION = 'v2';

/** Claves publicadas en el repositorio y variables previas a APP_ENCRYPTION_KEY */
const LEGACY: Record<CipherPurpose, { env: string; published: string[] }> = {
  hr: { env: 'HR_DATA_ENCRYPTION_KEY', published: ['restia-hr-pii-aes256-key-v2'] },
  payments: {
    env: 'PAYMENT_CFDI_ENCRYPTION_KEY',
    published: ['mesa-norte-phase13-sandbox-aes256-key', 'restia-global-pay-key'],
  },
  providers: { env: 'MESA_NORTE_SECRET_KEY', published: ['mesa-norte-local-dev-key-v1'] },
};
const PUBLISHED_TICKET_KEY = 'mesa-norte-self-invoice-ticket-hmac-v1';

const env = (name: string) => process.env[name]?.trim() ?? '';
const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest();
const derive = (master: string, use: string) =>
  Buffer.from(crypto.hkdfSync('sha256', master, 'restia', use, 32));
const keyId = (master: string) => derive(master, 'key-id').toString('hex').slice(0, 12);

/** Clave actual, o null si falta o es demasiado corta */
function currentMaster(): string | null {
  const key = env('APP_ENCRYPTION_KEY');
  return key.length >= MIN_KEY_LENGTH ? key : null;
}

/** Claves retiradas, de la más reciente a la más antigua, separadas por coma */
function previousMasters(): string[] {
  return env('APP_ENCRYPTION_KEY_PREVIOUS')
    .split(',')
    .map((key) => key.trim())
    .filter((key) => key.length >= MIN_KEY_LENGTH);
}

function legacyKeys(purpose: CipherPurpose): Buffer[] {
  const { env: name, published } = LEGACY[purpose];
  return [env(name), ...published].filter(Boolean).map(sha256);
}

function seal(plain: string, key: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString('hex')).join(':');
}

/** Texto original, o null si la clave no corresponde o el dato está alterado */
function open(sealed: string, key: Buffer): string | null {
  const [iv, tag, data, extra] = sealed.split(':');
  if (!iv || !tag || data === undefined || extra !== undefined) return null;
  if (iv.length !== 24 || tag.length !== 32) return null;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex'), {
      authTagLength: 16,
    });
    decipher.setAuthTag(Buffer.from(tag, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'hex')), decipher.final()]).toString(
      'utf8',
    );
  } catch {
    return null;
  }
}

export function encryptValue(purpose: CipherPurpose, plain: string): string {
  const master = currentMaster();
  if (!master) return seal(plain, legacyKeys(purpose)[0]!);
  return `${VERSION}:${keyId(master)}:${seal(plain, derive(master, purpose))}`;
}

/** Prueba la clave actual y las anteriores; null si ninguna corresponde */
export function decryptValue(purpose: CipherPurpose, stored: string): string | null {
  if (stored.startsWith(`${VERSION}:`)) {
    const [, id, ...rest] = stored.split(':');
    const master = [currentMaster(), ...previousMasters()].find((key) => key && keyId(key) === id);
    return master ? open(rest.join(':'), derive(master, purpose)) : null;
  }
  // El portal del empleado guardaba el mismo formato con este prefijo
  const sealed = stored.replace(/^aes256gcm:/, '');
  for (const key of legacyKeys(purpose)) {
    const plain = open(sealed, key);
    if (plain !== null) return plain;
  }
  return null;
}

export interface EncryptedState {
  encryptedHrSecrets?: Record<string, string>;
  encryptedPaymentSecrets?: Record<string, string>;
  encryptedProviderSecrets?: Record<string, string>;
  /** Desde cuándo rige la clave actual (los tickets impresos antes usan la anterior) */
  encryptionKeyState?: { keyId: string; since: string };
}

export interface RotationResult {
  configured: boolean;
  /** Datos cifrados con la clave actual */
  current: number;
  rotated: number;
  /** Datos que ninguna clave conocida abre; se conservan sin tocar */
  unreadable: string[];
  changed: boolean;
}

/** Vuelve a cifrar con la clave actual lo guardado con claves anteriores. Es idempotente. */
export function rotateStoredSecrets(db: EncryptedState): RotationResult {
  const master = currentMaster();
  const result: RotationResult = {
    configured: Boolean(master),
    current: 0,
    rotated: 0,
    unreadable: [],
    changed: false,
  };
  const sections: Array<[CipherPurpose, Record<string, string> | undefined]> = [
    ['hr', db.encryptedHrSecrets],
    ['payments', db.encryptedPaymentSecrets],
    ['providers', db.encryptedProviderSecrets],
  ];
  const currentPrefix = master ? `${VERSION}:${keyId(master)}:` : null;
  for (const [purpose, secrets] of sections) {
    for (const [name, stored] of Object.entries(secrets ?? {})) {
      const plain = decryptValue(purpose, stored);
      if (plain === null) {
        result.unreadable.push(name);
        continue;
      }
      if (!currentPrefix) continue;
      if (!stored.startsWith(currentPrefix)) {
        const next = encryptValue(purpose, plain);
        // Nunca se reemplaza un dato sin comprobar antes que el nuevo se puede leer
        if (decryptValue(purpose, next) !== plain) {
          result.unreadable.push(name);
          continue;
        }
        secrets![name] = next;
        result.rotated += 1;
      }
      result.current += 1;
    }
  }
  if (master && db.encryptionKeyState?.keyId !== keyId(master)) {
    db.encryptionKeyState = { keyId: keyId(master), since: new Date().toISOString() };
    result.changed = true;
  }
  result.changed ||= result.rotated > 0;
  return result;
}

/** Resumen para el registro de arranque; nunca incluye claves ni datos */
export function describeRotation(result: RotationResult): string[] {
  const lines: string[] = [];
  if (result.configured) {
    lines.push(
      `[cifrado] Clave propia activa. Datos protegidos: ${result.current} (recifrados ahora: ${result.rotated}).`,
    );
  } else if (env('APP_ENCRYPTION_KEY')) {
    lines.push(
      `[cifrado] APP_ENCRYPTION_KEY tiene menos de ${MIN_KEY_LENGTH} caracteres y se ignoró.`,
    );
  } else {
    lines.push('[cifrado] Falta APP_ENCRYPTION_KEY: se usa la clave pública de respaldo.');
  }
  if (result.unreadable.length > 0) {
    lines.push(
      `[cifrado] ATENCIÓN: ${result.unreadable.length} datos no se pueden leer con las claves configuradas. No se modificaron: agrega la clave anterior en APP_ENCRYPTION_KEY_PREVIOUS.`,
    );
  }
  return lines;
}

/** Claves para firmar el código de autofactura: la primera firma, las demás solo validan */
export function ticketSigningKeys(): { current: string | Buffer; previous: Array<string | Buffer> } {
  const master = currentMaster();
  const configured = env('SELF_INVOICE_TOKEN_KEY');
  const legacy = [configured, PUBLISHED_TICKET_KEY].filter(Boolean);
  if (!master) return { current: legacy[0]!, previous: [] };
  return {
    current: derive(master, 'ticket'),
    previous: [...previousMasters().map((key) => derive(key, 'ticket')), ...legacy],
  };
}

/** Clave para usos sin datos guardados (enlaces de 5 minutos, respaldos en memoria) */
export function ephemeralKey(use: string, legacyEnv: string): Buffer {
  const master = currentMaster();
  if (master) return derive(master, use);
  const configured = env(legacyEnv);
  return configured ? sha256(configured) : processKey(use);
}

const PROCESS_SECRET = crypto.randomBytes(32).toString('hex');
/** Clave aleatoria que solo existe mientras corre este proceso */
export function processKey(use: string): Buffer {
  return derive(PROCESS_SECRET, use);
}
