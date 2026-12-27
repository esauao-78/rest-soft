'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  sessionHasAction,
  type CashRegisterConfig,
  type CashSessionView,
  type CatalogCategory,
  type CatalogProduct,
  type CustomerRecord,
  type DeliveryDriverOption,
  type DemoPromotion,
  type DiscountReasonRecord,
  type OrderPaymentEntry,
  type OrderRefundEntry,
  type PersistedOrder,
  type SessionContext,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { suiteApi } from '@/lib/suite-api';

/** Lo que necesitan las pantallas de pedido además del pedido mismo */
export interface OrderDesk {
  branchId: string;
  businessName: string;
  categories: CatalogCategory[];
  products: CatalogProduct[];
  promotions: DemoPromotion[];
  customers: CustomerRecord[];
  drivers: DeliveryDriverOption[];
  discountReasons: DiscountReasonRecord[];
  registers: CashRegisterConfig[];
  openSessions: CashSessionView[];
  payments: OrderPaymentEntry[];
  refunds: OrderRefundEntry[];
  canCharge: boolean;
  canDiscount: boolean;
  canCancelSent: boolean;
  /** Dueño y gerente quitan cancelados del historial */
  canRemove: boolean;
  /** Vuelve a pedir pedidos y caja */
  reload: () => Promise<void>;
}

const NO_CASH = {
  registers: [] as CashRegisterConfig[],
  openSessions: [] as CashSessionView[],
  payments: [] as OrderPaymentEntry[],
  refunds: [] as OrderRefundEntry[],
};

export function useOrderDesk({
  session,
  branchId,
  categories,
  products,
  promotions,
  orders,
  reloadOrders,
}: {
  session: SessionContext | null;
  branchId: string | null;
  categories: CatalogCategory[];
  products: CatalogProduct[];
  promotions: DemoPromotion[];
  orders: PersistedOrder[];
  reloadOrders: () => Promise<void>;
}): OrderDesk | null {
  const [cash, setCash] = useState(NO_CASH);
  const [people, setPeople] = useState({
    customers: [] as CustomerRecord[],
    drivers: [] as DeliveryDriverOption[],
    discountReasons: [] as DiscountReasonRecord[],
  });
  const canCharge = sessionHasAction(session, 'caja.cobrar');

  const loadCash = useCallback(async () => {
    if (!branchId || !canCharge) return;
    const res = await apiClient.getCashState(branchId).catch(() => null);
    if (res) setCash(res);
  }, [branchId, canCharge]);

  // Un cobro hecho en otra pantalla llega junto con el cambio del pedido
  useEffect(() => {
    void loadCash();
  }, [loadCash, orders]);

  useEffect(() => {
    if (!branchId) return;
    let active = true;
    void Promise.all([
      apiClient.getBranchCrm(branchId).catch(() => null),
      apiClient.listDeliveryDrivers(branchId).catch(() => null),
      suiteApi.discountReasons(branchId).catch(() => null),
    ]).then(([crm, drivers, reasons]) => {
      if (!active) return;
      setPeople({
        customers: crm?.customers ?? [],
        drivers: drivers?.drivers ?? [],
        discountReasons: (reasons?.discountReasons ?? []).filter((r) => r.active),
      });
    });
    return () => {
      active = false;
    };
  }, [branchId]);

  if (!branchId) return null;
  return {
    branchId,
    businessName: session?.organization.name ?? '',
    categories,
    products,
    promotions,
    ...people,
    ...cash,
    canCharge,
    canDiscount: sessionHasAction(session, 'descuentos.aplicar'),
    canCancelSent: sessionHasAction(session, 'comandas.cancelar_enviada'),
    canRemove: session?.role === 'owner' || session?.role === 'manager',
    reload: reloadOrders,
  };
}

export const lastDigits = (phone: string | undefined) => (phone ?? '').replace(/\D/g, '').slice(-10);
