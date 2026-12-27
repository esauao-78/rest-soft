import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  ORDER_CHANNEL_LABELS,
  buildSafeCsv,
  computeIncomeStatement,
  formatMxn,
  getIngredientAvailableBaseQty,
  isIsoDate,
  sanitizeSpreadsheetCell,
  type BankAccountRecord,
  type BankMovementRecord,
  type CashFlowSummary,
  type ExpenseCategory,
  type ExpenseRecord,
  type FinancePeriodFilter,
  type IncomeStatementSummary,
  type OperationalReportsSummary,
  type ReceivablePayableRecord,
  type RecurrencePeriod,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';
import { addBankMovement, findActiveAccount } from './bank-ledger';

export interface CreateExpenseInput {
  category: ExpenseCategory;
  description: string;
  amountCents: number;
  dueDate: string;
  status?: 'pendiente' | 'pagado' | 'vencido';
  isRecurring?: boolean;
  recurrencePeriod?: RecurrencePeriod | null;
  isOperating?: boolean;
  privateReceiptRef?: string | null;
  bankAccountId?: string | null;
}

export interface CreateArApInput {
  kind: 'por_cobrar' | 'por_pagar';
  counterparty: string;
  description: string;
  dueDate: string;
  amountCents: number;
}

export interface InternalTransferInput {
  fromAccountId: string;
  toAccountId: string;
  amountCents: number;
  reference?: string;
  description?: string;
  date?: string;
}

export interface ImportBankStatementInput {
  bankAccountId: string;
  /** Formato CSV por línea: fecha,referencia,descripcion,monto_pesos */
  csvText: string;
}

@Injectable()
export class FinanceService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  getOverview(
    organizationId: string,
    branchId: string,
    period: FinancePeriodFilter = 'mensual',
  ): {
    branchId: string;
    incomeStatement: IncomeStatementSummary;
    cashFlow: CashFlowSummary;
    reports: OperationalReportsSummary;
    expenses: ExpenseRecord[];
    arAp: ReceivablePayableRecord[];
    bankAccounts: BankAccountRecord[];
    bankMovements: BankMovementRecord[];
  } {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada en tu empresa.');

    const periodDaysMap: Record<FinancePeriodFilter, number> = {
      dia: 1,
      semana: 7,
      quincena: 15,
      mensual: 30,
      anual: 365,
    };
    const cutoffMs = Date.now() - (periodDaysMap[period] ?? 30) * 24 * 60 * 60 * 1000;
    const isWithinPeriod = (iso?: string | null) => {
      if (!iso) return true;
      const t = new Date(iso).getTime();
      return Number.isNaN(t) || t >= cutoffMs;
    };

    const db = this.store.getRawDatabase();
    const orders = (db.ordersByBranch[branchId] ?? []).filter(
      (o) =>
        o.organizationId === organizationId &&
        o.elaborationStatus !== 'cancelado' &&
        isWithinPeriod(o.updatedAt || o.createdAt),
    );
    const payments = (db.paymentsByBranch[branchId] ?? []).filter(
      (p) => p.organizationId === organizationId && isWithinPeriod(p.createdAt),
    );
    const refunds = (db.refundsByBranch[branchId] ?? []).filter(
      (r) => r.organizationId === organizationId && isWithinPeriod(r.createdAt),
    );
    const products = db.productsByOrg[organizationId] ?? [];
    const recipes = db.productRecipesByOrg[organizationId] ?? [];
    const expenses = (db.expensesByBranch[branchId] ?? []).filter(
      (e) => e.organizationId === organizationId && isWithinPeriod(e.dueDate || e.createdAt),
    );
    const arAp = (db.arApByBranch[branchId] ?? []).filter(
      (a) => a.organizationId === organizationId,
    );
    const bankAccounts = db.bankAccountsByOrg[organizationId] ?? [];
    const bankMovements = (db.bankMovementsByOrg[organizationId] ?? []).filter(
      (m) => m.organizationId === organizationId && isWithinPeriod(m.date || m.createdAt),
    );
    const purchases = (db.purchasesByBranch[branchId] ?? []).filter(
      (p) =>
        p.organizationId === organizationId &&
        p.type === 'compra' &&
        isWithinPeriod(p.createdAt),
    );

    // 1. Ventas netas (ya descontando promociones/descuentos, sin propinas) y Costo Vendido (COGS)
    const paidOrderIds = new Set(
      orders
        .filter((o) => o.paymentStatus !== 'pendiente' && o.paymentStatus !== 'reembolsado')
        .map((o) => o.id),
    );
    const grossPaidCents = payments.reduce((sum, p) => sum + p.amountAppliedCents, 0);
    const totalRefundsCents = refunds.reduce((sum, r) => sum + r.amountCents, 0);
    const netSalesCents = Math.max(0, grossPaidCents - totalRefundsCents);

    const discountsAndPromotionsCents = orders
      .filter((o) => paidOrderIds.has(o.id))
      .reduce((sum, o) => sum + Math.max(0, o.discountCents ?? 0), 0);
    const grossSalesBeforeDiscountsCents = netSalesCents + discountsAndPromotionsCents;

    // Calcular COGS solo de pedidos con venta cobrada (separado de compras de inventario)
    let costOfGoodsSoldCents = 0;
    for (const order of orders) {
      if (!paidOrderIds.has(order.id)) continue;
      for (const item of order.items) {
        if (item.elaborationStatus === 'cancelado') continue;
        const recipe = recipes.find((r) => r.productId === item.productId);
        const prod = products.find((p) => p.id === item.productId);
        const unitCost =
          prod?.costMode === 'auto_recipe' && recipe
            ? recipe.computedCostCents
            : (prod?.costCents ?? recipe?.computedCostCents ?? 0);
        costOfGoodsSoldCents += unitCost * item.quantity;
      }
    }

    const operatingExpensesCents = expenses
      .filter((e) => e.isOperating)
      .reduce((sum, e) => sum + e.amountCents, 0);
    const nonOperatingNetCents = -expenses
      .filter((e) => !e.isOperating)
      .reduce((sum, e) => sum + e.amountCents, 0);
    const inventoryPurchasesCents = purchases.reduce((sum, p) => sum + p.totalCents, 0);
    const internalTransfersVolumeCents = bankMovements
      .filter((m) => m.type === 'traspaso_interno' && m.amountCents > 0)
      .reduce((sum, m) => sum + m.amountCents, 0);

    const baseStatement = computeIncomeStatement({
      netSalesCents,
      costOfGoodsSoldCents,
      operatingExpensesCents,
      nonOperatingNetCents,
      inventoryPurchasesCents,
      internalTransfersVolumeCents,
    });
    const incomeStatement: IncomeStatementSummary = {
      ...baseStatement,
      period,
      grossSalesBeforeDiscountsCents,
      discountsAndPromotionsCents,
      grossMarginPercent:
        netSalesCents > 0
          ? Math.round((baseStatement.grossMarginCents / netSalesCents) * 100)
          : 0,
    };

    // 2. Flujo realizado y previsto
    const realizedInflowsCents = netSalesCents;
    const realizedOutflowsCents =
      expenses
        .filter((e) => e.status === 'pagado')
        .reduce((sum, e) => sum + e.amountCents, 0) +
      purchases.reduce((sum, p) => sum + p.paidCents, 0);

    const projectedInflowsCents = arAp
      .filter((a) => a.kind === 'por_cobrar' && a.status !== 'liquidado')
      .reduce((sum, a) => sum + (a.amountCents - a.settledCents), 0);
    const projectedOutflowsCents =
      arAp
        .filter((a) => a.kind === 'por_pagar' && a.status !== 'liquidado')
        .reduce((sum, a) => sum + (a.amountCents - a.settledCents), 0) +
      expenses
        .filter((e) => e.status !== 'pagado')
        .reduce((sum, e) => sum + e.amountCents, 0);

    const cashFlow: CashFlowSummary = {
      realizedInflowsCents,
      realizedOutflowsCents,
      realizedNetCents: realizedInflowsCents - realizedOutflowsCents,
      projectedInflowsCents,
      projectedOutflowsCents,
      projectedNetCents: projectedInflowsCents - projectedOutflowsCents,
    };

    // 3. Reportes operativos (10 vistas)
    const channelMap = new Map<string, { ordersCount: number; salesCents: number }>();
    const waiterMap = new Map<string, { ordersCount: number; salesCents: number }>();
    const productMap = new Map<string, { quantity: number; salesCents: number }>();
    const tableMap = new Map<string, { ordersCount: number; salesCents: number }>();
    let discountsTotalCents = 0;
    // Lo cobrado menos lo devuelto: así cada reporte suma lo mismo que las ventas
    const paidByOrder = new Map<string, number>();
    for (const p of payments) {
      paidByOrder.set(p.orderId, (paidByOrder.get(p.orderId) ?? 0) + p.amountAppliedCents);
    }
    for (const r of refunds) {
      paidByOrder.set(r.orderId, (paidByOrder.get(r.orderId) ?? 0) - r.amountCents);
    }
    const soldOrders = orders.filter((o) => (paidByOrder.get(o.id) ?? 0) > 0);

    for (const order of soldOrders) {
      const total = paidByOrder.get(order.id) ?? 0;
      discountsTotalCents += order.discountCents;

      const chLabel = ORDER_CHANNEL_LABELS[order.channel];
      const chCur = channelMap.get(chLabel) ?? { ordersCount: 0, salesCents: 0 };
      chCur.ordersCount += 1;
      chCur.salesCents += total;
      channelMap.set(chLabel, chCur);

      const wCur = waiterMap.get(order.waiterName) ?? { ordersCount: 0, salesCents: 0 };
      wCur.ordersCount += 1;
      wCur.salesCents += total;
      waiterMap.set(order.waiterName, wCur);

      if (order.tableNumber !== null) {
        const tLabel = `Mesa #${order.tableNumber}`;
        const tCur = tableMap.get(tLabel) ?? { ordersCount: 0, salesCents: 0 };
        tCur.ordersCount += 1;
        tCur.salesCents += total;
        tableMap.set(tLabel, tCur);
      }

      for (const item of order.items) {
        if (item.elaborationStatus === 'cancelado') continue;
        const pCur = productMap.get(item.name) ?? { quantity: 0, salesCents: 0 };
        pCur.quantity += item.quantity;
        pCur.salesCents += item.unitPriceCents * item.quantity;
        productMap.set(item.name, pCur);
      }
    }

    const sessions = db.cashSessionsByBranch[branchId] ?? [];
    const byShiftOrRegister = sessions.map((s) => {
      const sPays = payments.filter((p) => p.cashSessionId === s.id);
      return {
        label: `${s.registerName} (${s.status})`,
        salesCents: sPays.reduce((acc, p) => acc + p.amountAppliedCents, 0),
        tipsCents: sPays.reduce((acc, p) => acc + p.tipCents, 0),
      };
    });

    const kdsTickets = db.kdsTicketsByBranch[branchId] ?? [];
    const ingredients = db.ingredientsByBranch[branchId] ?? [];
    const inventoryValueCents = ingredients.reduce((acc, ing) => {
      const divisor = ing.baseUnit === 'pza' ? 1 : 1000;
      return acc + Math.round((ing.onHandBaseQty * ing.avgCostPerMajorUnitCents) / divisor);
    }, 0);

    const orgBranches = db.branches.filter((b) => b.organizationId === organizationId);
    const byBranch = orgBranches.map((b) => {
      const bPays =
        (db.paymentsByBranch[b.id] ?? [])
          .filter((p) => isWithinPeriod(p.createdAt))
          .reduce((acc, p) => acc + p.amountAppliedCents, 0) -
        (db.refundsByBranch[b.id] ?? [])
          .filter((r) => isWithinPeriod(r.createdAt))
          .reduce((acc, r) => acc + r.amountCents, 0);
      return { branchId: b.id, branchName: b.name, salesCents: bPays };
    });

    // Serie histórica para gráfico de líneas Ingresos vs Egresos vs Resultado
    const dayKeys: string[] = [];
    const today = new Date();
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(today.getTime() - i * 86_400_000);
      dayKeys.push(d.toISOString().slice(0, 10));
    }
    const incomeExpenseSeries = dayKeys.map((isoDay, idx) => {
      const dayIncome = payments
        .filter((p) => p.createdAt.slice(0, 10) === isoDay)
        .reduce((acc, p) => acc + p.amountAppliedCents, 0);
      const dayExpenses =
        expenses
          .filter((e) => e.createdAt.slice(0, 10) === isoDay)
          .reduce((acc, e) => acc + e.amountCents, 0) +
        purchases
          .filter((p) => p.createdAt.slice(0, 10) === isoDay)
          .reduce((acc, p) => acc + p.totalCents, 0);
      const label = idx === 6 ? 'Hoy' : isoDay.slice(5);
      return {
        label,
        incomeCents: dayIncome,
        expenseCents: dayExpenses,
        resultCents: dayIncome - dayExpenses,
      };
    });

    // Reporte de compras por categoría de proveedor
    const suppliers = db.suppliersByOrg[organizationId] ?? [];
    const supplierCatById = new Map<string, string>();
    for (const s of suppliers) {
      supplierCatById.set(s.id, s.category?.trim() || 'General');
    }
    const purchaseCatMap = new Map<string, { count: number; totalCents: number }>();
    for (const pur of purchases) {
      const cat = supplierCatById.get(pur.supplierId) ?? 'General';
      const cur = purchaseCatMap.get(cat) ?? { count: 0, totalCents: 0 };
      cur.count += 1;
      cur.totalCents += pur.totalCents;
      purchaseCatMap.set(cat, cur);
    }
    const purchasesByCategory = [...purchaseCatMap.entries()]
      .map(([category, v]) => ({ category, ...v }))
      .sort((a, b) => b.totalCents - a.totalCents);

    // Mapa de calor visual de mesas
    const floor = db.floorsByBranch[branchId];
    const tableOrderStats = new Map<number, { ordersCount: number; salesCents: number }>();
    for (const order of soldOrders) {
      if (order.tableNumber === null) continue;
      const cur = tableOrderStats.get(order.tableNumber) ?? { ordersCount: 0, salesCents: 0 };
      cur.ordersCount += 1;
      cur.salesCents += paidByOrder.get(order.id) ?? 0;
      tableOrderStats.set(order.tableNumber, cur);
    }
    const floorTables = floor?.tables ?? [];
    const maxTableSales = Math.max(
      1,
      ...floorTables.map((t) => tableOrderStats.get(t.number)?.salesCents ?? 0),
    );
    const tableHeatmap = floorTables.map((t) => {
      const stats = tableOrderStats.get(t.number) ?? { ordersCount: 0, salesCents: 0 };
      const roomName = floor?.areas.find((a) => a.id === t.areaId)?.name ?? 'Salón';
      return {
        tableLabel: `Mesa #${t.number} · ${roomName}`,
        ordersCount: stats.ordersCount,
        salesCents: stats.salesCents,
        intensity:
          stats.salesCents > 0
            ? Math.min(100, Math.round((stats.salesCents / maxTableSales) * 100))
            : 0,
      };
    });

    const reports: OperationalReportsSummary = {
      byChannel: [...channelMap.entries()].map(([channel, v]) => ({ channel, ...v })),
      byShiftOrRegister,
      byWaiter: [...waiterMap.entries()].map(([waiterName, v]) => ({ waiterName, ...v })),
      byProduct: [...productMap.entries()].map(([productName, v]) => ({ productName, ...v })),
      byTable: [...tableMap.entries()].map(([tableLabel, v]) => ({ tableLabel, ...v })),
      discountsTotalCents,
      kitchenSummary: {
        totalTickets: kdsTickets.length,
        readyOrDelivered: kdsTickets.filter(
          (t) => t.status === 'listo' || t.status === 'entregado',
        ).length,
        canceled: kdsTickets.filter((t) => t.status === 'cancelado').length,
      },
      inventorySummary: {
        totalIngredients: ingredients.length,
        lowStockCount: ingredients.filter(
          (i) => getIngredientAvailableBaseQty(i) <= i.minStockBaseQty,
        ).length,
        inventoryValueCents,
      },
      auditCount: db.auditLogs.filter((l) => l.organizationId === organizationId).length,
      byBranch,
      incomeExpenseSeries,
      purchasesByCategory,
      tableHeatmap,
    };

    return {
      branchId,
      incomeStatement,
      cashFlow,
      reports,
      expenses,
      arAp,
      bankAccounts,
      bankMovements,
    };
  }

  createExpense(
    organizationId: string,
    branchId: string,
    input: CreateExpenseInput,
    actor: { userId: string; fullName: string },
  ): { expense: ExpenseRecord } {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');

    const description = (input.description ?? '').trim();
    if (description.length < 2) {
      throw new BadRequestException('Escribe una descripción válida para el gasto.');
    }
    const amountCents = Math.round(Number(input.amountCents));
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      throw new BadRequestException('El monto del gasto debe ser mayor a $0.00.');
    }

    const now = new Date().toISOString();
    const expense: ExpenseRecord = {
      id: `exp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      organizationId,
      branchId,
      category: input.category ?? 'otros',
      description,
      amountCents,
      dueDate: input.dueDate || now.slice(0, 10),
      status: input.status ?? 'pagado',
      isRecurring: Boolean(input.isRecurring),
      recurrencePeriod: input.isRecurring ? (input.recurrencePeriod ?? 'mensual') : null,
      isOperating: input.isOperating ?? true,
      privateReceiptRef: input.privateReceiptRef?.trim() || null,
      bankAccountId: input.bankAccountId ?? null,
      createdBy: actor.fullName,
      createdAt: now,
    };

    const db = this.store.getRawDatabase();
    db.expensesByBranch[branchId] = [expense, ...(db.expensesByBranch[branchId] ?? [])];

    if (expense.status === 'pagado' && expense.bankAccountId) {
      const account = (db.bankAccountsByOrg[organizationId] ?? []).find(
        (a) => a.id === expense.bankAccountId,
      );
      if (account) {
        account.balanceCents -= amountCents;
        account.updatedAt = now;
        db.bankMovementsByOrg[organizationId] = [
          {
            id: `bmov-${Date.now().toString(36)}`,
            organizationId,
            branchId,
            bankAccountId: account.id,
            bankAccountName: account.name,
            type: expense.isOperating ? 'gasto' : 'no_operativo',
            amountCents: -amountCents,
            date: expense.dueDate,
            reference: expense.privateReceiptRef || expense.id,
            description: expense.description,
            reconciled: true,
            externalHash: null,
            createdBy: actor.fullName,
            createdAt: now,
          },
          ...(db.bankMovementsByOrg[organizationId] ?? []),
        ];
      }
    }

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'finance.expense_created',
      targetType: 'expense',
      targetId: expense.id,
      reason: `Gasto ${expense.category} (${expense.status}): $${(amountCents / 100).toFixed(2)} — ${description}`,
    });

    return { expense };
  }

  createArAp(
    organizationId: string,
    branchId: string,
    input: CreateArApInput,
    actor: { userId: string; fullName: string },
  ): { record: ReceivablePayableRecord } {
    const counterparty = (input.counterparty ?? '').trim();
    if (counterparty.length < 2) {
      throw new BadRequestException('Indica el cliente o proveedor.');
    }
    const amountCents = Math.round(Number(input.amountCents));
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      throw new BadRequestException('El monto debe ser mayor a $0.00.');
    }

    const now = new Date().toISOString();
    const db = this.store.getRawDatabase();
    const supplier =
      input.kind === 'por_pagar'
        ? (db.suppliersByOrg[organizationId] ?? []).find(
            (s) => s.name.toLowerCase() === counterparty.toLowerCase(),
          )
        : undefined;
    const record: ReceivablePayableRecord = {
      id: `arap-${Date.now().toString(36)}`,
      organizationId,
      branchId,
      kind: input.kind,
      counterparty,
      description: (input.description ?? '').trim() || 'Documento pendiente',
      dueDate: input.dueDate || now.slice(0, 10),
      amountCents,
      settledCents: 0,
      status: 'pendiente',
      ...(supplier ? { supplierId: supplier.id } : {}),
      createdAt: now,
    };

    db.arApByBranch[branchId] = [record, ...(db.arApByBranch[branchId] ?? [])];
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: `finance.${input.kind}_created`,
      targetType: 'ar_ap',
      targetId: record.id,
      reason: `${input.kind} con ${counterparty}: $${(amountCents / 100).toFixed(2)}`,
    });

    return { record };
  }

  settleArAp(
    organizationId: string,
    branchId: string,
    recordId: string,
    actor: { userId: string; fullName: string },
    /** Sin cuenta se usa la primera de la empresa */
    payment: { bankAccountId?: string | null; paidOn?: string; amountCents?: number } = {},
  ): { record: ReceivablePayableRecord } {
    const db = this.store.getRawDatabase();
    const list = db.arApByBranch[branchId] ?? [];
    const record = list.find(
      (r) => r.id === recordId && r.organizationId === organizationId,
    );
    if (!record) {
      throw new NotFoundException('Cuenta por cobrar/pagar no encontrada.');
    }
    if (record.status === 'liquidado') {
      return { record };
    }
    const account = payment.bankAccountId
      ? findActiveAccount(db, organizationId, payment.bankAccountId)
      : (db.bankAccountsByOrg[organizationId] ?? [])[0];
    if (payment.paidOn && !isIsoDate(payment.paidOn)) {
      throw new BadRequestException('La fecha de pago no es válida.');
    }

    const pendingCents = Math.max(0, record.amountCents - record.settledCents);
    const remainingCents = payment.amountCents ?? pendingCents;
    if (
      payment.amountCents !== undefined &&
      (!Number.isInteger(remainingCents) || remainingCents <= 0 || remainingCents > pendingCents)
    ) {
      throw new BadRequestException('El pago no puede ser mayor a lo que se debe.');
    }
    record.settledCents += remainingCents;
    record.status = record.settledCents >= record.amountCents ? 'liquidado' : 'parcial';

    const now = new Date().toISOString();

    // Si es CxP vinculada a proveedor, bajar automáticamente su saldo por pagar
    if (record.kind === 'por_pagar' && remainingCents > 0) {
      const supplier = (db.suppliersByOrg[organizationId] ?? []).find(
        (s) =>
          (record.supplierId && s.id === record.supplierId) ||
          s.name.toLowerCase() === record.counterparty.toLowerCase(),
      );
      if (supplier) {
        supplier.balanceCents = Math.max(0, supplier.balanceCents - remainingCents);
        supplier.updatedAt = now;
      }
      if (record.purchaseId) {
        const pur = (db.purchasesByBranch[branchId] ?? []).find(
          (p) => p.id === record.purchaseId,
        );
        if (pur) {
          pur.paidCents = Math.min(pur.totalCents, pur.paidCents + remainingCents);
        }
      }
    }

    if (account && remainingCents > 0) {
      addBankMovement(db, account, {
        branchId,
        type: record.kind === 'por_cobrar' ? 'venta_liquidacion' : 'gasto',
        amountCents: record.kind === 'por_cobrar' ? remainingCents : -remainingCents,
        date: payment.paidOn ?? now.slice(0, 10),
        reference: record.id,
        description: `Liquidación ${record.kind === 'por_cobrar' ? 'CxC' : 'CxP'} · ${record.counterparty} (${record.description})`,
        createdBy: actor.fullName,
        sourceType: 'por_cobrar_pagar',
        sourceId: record.id,
      });
    }

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: `finance.${record.kind}_settled`,
      targetType: 'ar_ap',
      targetId: record.id,
      reason: `Liquidado ${record.kind} con ${record.counterparty}: $${(remainingCents / 100).toFixed(2)}`,
    });

    return { record };
  }

  transferInternal(
    organizationId: string,
    branchId: string,
    input: InternalTransferInput,
    actor: { userId: string; fullName: string },
  ): { fromAccount: BankAccountRecord; toAccount: BankAccountRecord } {
    const db = this.store.getRawDatabase();
    const accounts = db.bankAccountsByOrg[organizationId] ?? [];
    const from = accounts.find((a) => a.id === input.fromAccountId);
    const to = accounts.find((a) => a.id === input.toAccountId);
    if (!from || !to) throw new NotFoundException('Cuenta origen o destino no encontrada.');
    if (from.id === to.id) {
      throw new BadRequestException('Selecciona cuentas bancarias distintas para el traspaso.');
    }
    const amountCents = Math.round(Number(input.amountCents));
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      throw new BadRequestException('El monto del traspaso interno debe ser mayor a $0.00.');
    }
    if (from.balanceCents < amountCents) {
      throw new ConflictException('Saldo insuficiente en la cuenta origen.');
    }

    if (from.active === false || to.active === false) {
      throw new ConflictException('Una de las cuentas está inactiva.');
    }
    if (input.date && !isIsoDate(input.date)) {
      throw new BadRequestException('La fecha del traspaso no es válida.');
    }
    const transferId = `trasp-${crypto.randomUUID()}`;
    const movement = {
      branchId,
      type: 'traspaso_interno' as const,
      date: input.date ?? new Date().toISOString().slice(0, 10),
      reference: (input.reference ?? '').trim() || 'TRASPASO',
      description: (input.description ?? '').trim() || `Traspaso ${from.name} → ${to.name}`,
      createdBy: actor.fullName,
      sourceType: 'traspaso' as const,
      sourceId: transferId,
    };
    addBankMovement(db, from, { ...movement, amountCents: -amountCents });
    addBankMovement(db, to, { ...movement, amountCents });

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'finance.internal_transfer',
      targetType: 'bank_account',
      targetId: from.id,
      reason: `Traspaso interno $${(amountCents / 100).toFixed(2)} (${from.name} -> ${to.name}) — sin impacto en utilidad`,
    });

    return { fromAccount: from, toAccount: to };
  }

  importBankStatementCsv(
    organizationId: string,
    branchId: string,
    input: ImportBankStatementInput,
    actor: { userId: string; fullName: string },
  ): { importedCount: number; duplicatesSkipped: number; totalRows: number } {
    const db = this.store.getRawDatabase();
    const account = (db.bankAccountsByOrg[organizationId] ?? []).find(
      (a) => a.id === input.bankAccountId,
    );
    if (!account) throw new NotFoundException('Cuenta bancaria no encontrada.');

    const rawLines = (input.csvText ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (rawLines.length === 0) {
      throw new BadRequestException('Pega al menos una línea del estado de cuenta CSV.');
    }

    const existing = db.bankMovementsByOrg[organizationId] ?? [];
    const existingHashes = new Set(
      existing
        .filter((m) => m.bankAccountId === account.id && m.externalHash)
        .map((m) => m.externalHash as string),
    );

    let importedCount = 0;
    let duplicatesSkipped = 0;
    let totalRows = 0;
    const now = new Date().toISOString();

    for (const line of rawLines) {
      if (line.toLowerCase().startsWith('fecha,')) continue;
      totalRows += 1;
      const parts = line.split(',').map((p) => p.trim());
      if (parts.length < 4) continue;
      const [date, ref, desc, amountRaw] = parts;
      const amountPesos = Number.parseFloat(amountRaw ?? '0');
      if (!Number.isFinite(amountPesos)) continue;
      const amountCents = Math.round(amountPesos * 100);

      const externalHash = crypto
        .createHash('sha256')
        .update(`${account.id}|${date}|${ref}|${desc}|${amountCents}`)
        .digest('hex');

      if (existingHashes.has(externalHash)) {
        duplicatesSkipped += 1;
        continue;
      }

      existingHashes.add(externalHash);
      account.balanceCents += amountCents;
      account.updatedAt = now;
      existing.unshift({
        id: `bmov-${Date.now().toString(36)}-${importedCount}`,
        organizationId,
        branchId,
        bankAccountId: account.id,
        bankAccountName: account.name,
        type: 'importado_estado',
        amountCents,
        date: date || now.slice(0, 10),
        reference: ref || 'BANCO',
        description: desc || 'Movimiento bancario',
        reconciled: true,
        externalHash,
        createdBy: actor.fullName,
        createdAt: now,
      });
      importedCount += 1;
    }

    db.bankMovementsByOrg[organizationId] = existing;
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'finance.bank_statement_imported',
      targetType: 'bank_account',
      targetId: account.id,
      reason: `Conciliación ${account.name}: ${importedCount} importado(s), ${duplicatesSkipped} duplicado(s) omitido(s)`,
    });

    return { importedCount, duplicatesSkipped, totalRows };
  }

  exportReport(
    organizationId: string,
    branchId: string,
    format: 'csv' | 'excel' | 'pdf',
  ): { filename: string; mimeType: string; content: string } {
    const overview = this.getOverview(organizationId, branchId);
    const headers = ['Tipo', 'Fecha', 'Referencia', 'Descripcion', 'Monto_MXN'];
    const rows: Array<Array<string | number>> = [];

    for (const exp of overview.expenses) {
      rows.push([
        exp.isOperating ? 'Gasto Operativo' : 'No Operativo',
        exp.dueDate,
        exp.privateReceiptRef || exp.id,
        exp.description,
        `-${(exp.amountCents / 100).toFixed(2)}`,
      ]);
    }
    for (const mov of overview.bankMovements) {
      rows.push([
        `Banco (${mov.type})`,
        mov.date,
        mov.reference,
        mov.description,
        (mov.amountCents / 100).toFixed(2),
      ]);
    }
    rows.push([
      'RESUMEN',
      new Date().toISOString().slice(0, 10),
      'RESULTADO_OPERATIVO',
      `Ventas ${formatMxn(overview.incomeStatement.netSalesCents)} | COGS ${formatMxn(overview.incomeStatement.costOfGoodsSoldCents)} | Margen Bruto ${formatMxn(overview.incomeStatement.grossMarginCents)}`,
      (overview.incomeStatement.operatingResultCents / 100).toFixed(2),
    ]);

    if (format === 'csv') {
      return {
        filename: `restia-finanzas-${branchId}.csv`,
        mimeType: 'text/csv; charset=utf-8',
        content: buildSafeCsv(headers, rows),
      };
    }

    if (format === 'excel') {
      const xmlEscape = (v: string | number) =>
        sanitizeSpreadsheetCell(v)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      const allRows = [headers, ...rows];
      const xmlRows = allRows
        .map(
          (r) =>
            `<Row>${r
              .map((c) => `<Cell><Data ss:Type="String">${xmlEscape(c)}</Data></Cell>`)
              .join('')}</Row>`,
        )
        .join('');
      const content = `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Finanzas"><Table>${xmlRows}</Table></Worksheet></Workbook>`;
      return {
        filename: `restia-finanzas-${branchId}.xls`,
        mimeType: 'application/vnd.ms-excel; charset=utf-8',
        content,
      };
    }

    // Formato PDF (documento HTML estructurado seguro para imprimir/guardar como PDF)
    const htmlEscape = (v: string | number) =>
      sanitizeSpreadsheetCell(v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    const trHtml = rows
      .map(
        (r) =>
          `<tr>${r.map((c) => `<td style="border:1px solid #ccc;padding:6px;">${htmlEscape(c)}</td>`).join('')}</tr>`,
      )
      .join('');
    const content = `<!doctype html><html lang="es-MX"><head><meta charset="utf-8"><title>Reporte Financiero Restia</title></head><body style="font-family:sans-serif;padding:24px;"><h1>Estado de Resultados y Movimientos · Restia</h1><p>Ventas Netas: ${formatMxn(overview.incomeStatement.netSalesCents)} · Costo Vendido: ${formatMxn(overview.incomeStatement.costOfGoodsSoldCents)} · Margen Bruto: ${formatMxn(overview.incomeStatement.grossMarginCents)} · Resultado Operativo: ${formatMxn(overview.incomeStatement.operatingResultCents)}</p><table style="border-collapse:collapse;width:100%;font-size:12px;"><thead><tr>${headers.map((h) => `<th style="border:1px solid #ccc;padding:6px;background:#103D40;color:#fff;">${h}</th>`).join('')}</tr></thead><tbody>${trHtml}</tbody></table></body></html>`;
    return {
      filename: `restia-finanzas-${branchId}.html`,
      mimeType: 'text/html; charset=utf-8',
      content,
    };
  }
}
