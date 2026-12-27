import * as crypto from 'node:crypto';
import type { PersistedOrder } from '@mesa-norte/contracts';
import { ticketSigningKeys } from '../common/data-cipher';
import type { PersistedTenantDatabase } from '../store/seed-data';

const shortId = (orderId: string) =>
  orderId.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase();

/** Código impreso en el ticket: firmado para que nadie pueda adivinar el de otra venta */
export function ticketCode(
  organizationId: string,
  branchId: string,
  orderId: string,
  key: string | Buffer = ticketSigningKeys().current,
): string {
  const signature = crypto
    .createHmac('sha256', key)
    .update(`${organizationId}:${branchId}:${orderId}`)
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();
  return `TKT-${shortId(orderId)}-${signature}`;
}

export function findOrderByTicketCode(
  db: PersistedTenantDatabase,
  code: string,
): { organizationId: string; branchId: string; order: PersistedOrder } | null {
  const normalized = code.trim().toUpperCase();
  const { current, previous } = ticketSigningKeys();
  const since = db.encryptionKeyState?.since ?? '';
  for (const [branchId, orders] of Object.entries(db.ordersByBranch)) {
    for (const order of orders) {
      if (!normalized.startsWith(`TKT-${shortId(order.id)}-`)) continue;
      // Los tickets impresos antes de cambiar la clave siguen sirviendo para facturar
      const keys = order.createdAt < since ? [current, ...previous] : [current];
      if (keys.some((key) => ticketCode(order.organizationId, branchId, order.id, key) === normalized)) {
        return { organizationId: order.organizationId, branchId, order };
      }
    }
  }
  return null;
}
