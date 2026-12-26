import { ConflictException, NotFoundException } from '@nestjs/common';
import * as crypto from 'node:crypto';
import type { BankAccountRecord, BankMovementRecord } from '@mesa-norte/contracts';
import type { PersistedTenantDatabase } from '../store/seed-data';

const formatters = new Map<string, Intl.DateTimeFormat>();
const cache = new Map<string, string>();

function localParts(iso: string, timezone: string): string {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timezone, formatter);
  }
  // Ventas por miles comparten hora: con diez minutos de precisión se calcula una sola vez
  const key = `${timezone}|${iso.slice(0, 15)}`;
  let parts = cache.get(key);
  if (!parts) {
    if (cache.size > 50_000) cache.clear();
    parts = formatter.format(new Date(iso));
    cache.set(key, parts);
  }
  return parts;
}

/** Día local (YYYY-MM-DD) de un instante UTC */
export function localDate(iso: string, timezone: string): string {
  return localParts(iso, timezone).slice(0, 10);
}

export function localHour(iso: string, timezone: string): number {
  return Number(localParts(iso, timezone).slice(-2));
}

export function findAccount(
  db: PersistedTenantDatabase,
  organizationId: string,
  accountId: string | null | undefined,
): BankAccountRecord {
  const account = (db.bankAccountsByOrg[organizationId] ?? []).find((a) => a.id === accountId);
  if (!account) throw new NotFoundException('Cuenta no encontrada. Elige otra.');
  return account;
}

export function findActiveAccount(
  db: PersistedTenantDatabase,
  organizationId: string,
  accountId: string | null | undefined,
): BankAccountRecord {
  const account = findAccount(db, organizationId, accountId);
  if (account.active === false) {
    throw new ConflictException(`La cuenta ${account.name} está inactiva.`);
  }
  return account;
}

type NewMovement = Pick<
  BankMovementRecord,
  | 'branchId'
  | 'type'
  | 'amountCents'
  | 'date'
  | 'reference'
  | 'description'
  | 'createdBy'
  | 'sourceType'
  | 'sourceId'
>;

/** Registra el movimiento y ajusta el saldo: nunca uno sin el otro */
export function addBankMovement(
  db: PersistedTenantDatabase,
  account: BankAccountRecord,
  movement: NewMovement,
): BankMovementRecord {
  const now = new Date().toISOString();
  const record: BankMovementRecord = {
    ...movement,
    id: `bmov-${crypto.randomUUID()}`,
    organizationId: account.organizationId,
    bankAccountId: account.id,
    bankAccountName: account.name,
    reconciled: true,
    externalHash: null,
    createdAt: now,
  };
  account.balanceCents += record.amountCents;
  account.updatedAt = now;
  db.bankMovementsByOrg[account.organizationId] = [
    record,
    ...(db.bankMovementsByOrg[account.organizationId] ?? []),
  ];
  return record;
}

/** Quita movimientos y devuelve el saldo. Los ya conciliados con el banco no se tocan. */
export function removeBankMovements(
  db: PersistedTenantDatabase,
  organizationId: string,
  matches: (movement: BankMovementRecord) => boolean,
): void {
  const all = db.bankMovementsByOrg[organizationId] ?? [];
  const removed = all.filter(matches);
  if (removed.length === 0) return;
  const locked = new Set(
    (db.accountReconciliationsByOrg?.[organizationId] ?? [])
      .filter((r) => r.status === 'conciliada')
      .flatMap((r) => r.checkedMovementIds),
  );
  if (removed.some((m) => locked.has(m.id))) {
    throw new ConflictException(
      'Este movimiento ya está en una conciliación bancaria terminada. Reábrela para cambiarlo.',
    );
  }
  for (const movement of removed) {
    const account = (db.bankAccountsByOrg[organizationId] ?? []).find(
      (a) => a.id === movement.bankAccountId,
    );
    if (account) {
      account.balanceCents -= movement.amountCents;
      account.updatedAt = new Date().toISOString();
    }
  }
  const ids = new Set(removed.map((m) => m.id));
  db.bankMovementsByOrg[organizationId] = all.filter((m) => !ids.has(m.id));
}
