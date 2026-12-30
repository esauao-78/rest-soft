import * as crypto from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  cleanPoint,
  formatOrderAddress,
  type DeliveryDriverOption,
  type OrderCustomerInfo,
  type OrderDeliveryInfo,
  type PersistedOrder,
  type PlannedPayment,
  PAYMENT_METHODS,
} from '@mesa-norte/contracts';
import type { PersistedTenantDatabase } from '../store/seed-data';

export interface OrderDeliveryInput {
  driverId?: string | null;
  estimatedMinutes?: number | null;
  comment?: string;
}

/** Personal con la app de repartidor y repartidores propios dados de alta en Reparto */
export function deliveryDrivers(
  db: PersistedTenantDatabase,
  organizationId: string,
  branchId: string,
): DeliveryDriverOption[] {
  return [
    ...db.memberships
      .filter(
        (m) =>
          m.organizationId === organizationId &&
          m.status === 'active' &&
          (m.role === 'delivery' || m.operationalProfile?.profileKey === 'repartidor') &&
          (m.branchIds.length === 0 || m.branchIds.includes(branchId)),
      )
      .map((m) => ({ id: m.userId, name: m.fullName, hasApp: true })),
    ...(db.driversByBranch[branchId] ?? [])
      .filter((d) => d.organizationId === organizationId && d.active)
      .map((d) => ({ id: d.id, name: d.name, hasApp: false })),
  ];
}

export function applyDeliveryInput(
  db: PersistedTenantDatabase,
  organizationId: string,
  branchId: string,
  current: OrderDeliveryInfo | null | undefined,
  input: OrderDeliveryInput,
): OrderDeliveryInfo {
  const next: OrderDeliveryInfo = {
    driverId: null,
    driverName: null,
    estimatedMinutes: null,
    comment: '',
    dispatchedAt: null,
    deliveredAt: null,
    ...current,
  };
  if (input.driverId !== undefined && input.driverId !== next.driverId) {
    if (!input.driverId) {
      if (next.dispatchedAt) {
        throw new BadRequestException('El pedido ya salió: elige quién lo lleva.');
      }
      next.driverId = null;
      next.driverName = null;
    } else {
      const driver = deliveryDrivers(db, organizationId, branchId).find(
        (d) => d.id === input.driverId,
      );
      if (!driver) throw new BadRequestException('Ese repartidor no está disponible en esta sucursal.');
      next.driverId = driver.id;
      next.driverName = driver.name;
    }
  }
  if (input.estimatedMinutes !== undefined) {
    const minutes = input.estimatedMinutes;
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > 600)) {
      throw new BadRequestException('El tiempo estimado no es válido.');
    }
    next.estimatedMinutes = minutes;
  }
  if (input.comment !== undefined) next.comment = String(input.comment).trim().slice(0, 300);
  return next;
}

export function cleanDeliveryFee(value: unknown): number {
  const cents = Number(value);
  if (!Number.isInteger(cents) || cents < 0 || cents > 1_000_000) {
    throw new BadRequestException('El costo de envío no es válido.');
  }
  return cents;
}

export function cleanPaymentPlan(plan: unknown): PlannedPayment[] {
  if (!Array.isArray(plan) || plan.length > 10) {
    throw new BadRequestException('La forma de pago no es válida.');
  }
  return plan.map((line: Partial<PlannedPayment> | null) => {
    const amountCents = Number(line?.amountCents);
    if (!line?.method || !PAYMENT_METHODS.includes(line.method)) {
      throw new BadRequestException('Elige una forma de pago válida.');
    }
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      throw new BadRequestException('Cada forma de pago necesita un importe.');
    }
    return { method: line.method, amountCents };
  });
}

export function cleanCustomer(input: OrderCustomerInfo | null | undefined): OrderCustomerInfo | null {
  const name = input?.name?.trim();
  if (!input || !name) return null;
  const parts = input.addressParts && {
    street: String(input.addressParts.street ?? '').trim().slice(0, 120),
    number: String(input.addressParts.number ?? '').trim().slice(0, 20),
    interior: String(input.addressParts.interior ?? '').trim().slice(0, 20),
    neighborhood: String(input.addressParts.neighborhood ?? '').trim().slice(0, 80),
  };
  const location = cleanPoint(input.location);
  return {
    name,
    ...(typeof input.customerId === 'string' && input.customerId
      ? { customerId: input.customerId.slice(0, 80) }
      : {}),
    phone: input.phone?.trim(),
    address: parts?.street ? formatOrderAddress(parts) : input.address?.trim(),
    ...(parts?.street ? { addressParts: parts } : {}),
    ...(location ? { location } : {}),
  };
}

/** Enlace con el que el cliente sigue su pedido */
export function ensureTrackingToken(
  db: PersistedTenantDatabase,
  order: PersistedOrder,
  /** El que ya tiene el cliente, si pagó antes de crear el pedido */
  knownToken?: string,
): string {
  const token =
    knownToken ??
    order.trackingToken ??
    Object.entries(db.orderTrackingByToken).find(([, v]) => v.orderId === order.id)?.[0] ??
    `trk-${crypto.randomBytes(12).toString('hex')}`;
  db.orderTrackingByToken[token] ??= {
    organizationId: order.organizationId,
    branchId: order.branchId,
    orderId: order.id,
    createdAt: new Date().toISOString(),
  };
  order.trackingToken = token;
  return token;
}
