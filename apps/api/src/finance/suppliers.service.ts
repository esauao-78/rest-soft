import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  ReceivablePayableRecord,
  SupplierAccount,
  SupplierEntry,
  SupplierRecord,
  SuppliersResponse,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';
import { localDate, removeBankMovements } from './bank-ledger';
import { FinanceService } from './finance.service';
import { expenseDateOf, expensePaidOn } from './operation-entries';

type Actor = { userId: string; fullName: string };

export interface SupplierPaymentInput {
  amountCents: number;
  bankAccountId: string;
  paidOn?: string;
}

export interface SupplierChargeInput {
  amountCents: number;
  description: string;
  dueDate?: string;
}

const pendingOf = (r: ReceivablePayableRecord) => Math.max(0, r.amountCents - r.settledCents);

/** Cuenta corriente de cada proveedor, armada con compras, gastos, cargos y pagos reales */
@Injectable()
export class SuppliersService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(FinanceService) private readonly finance: FinanceService,
  ) {}

  private belongsTo(supplier: SupplierRecord) {
    const name = supplier.name.trim().toLowerCase();
    return (r: ReceivablePayableRecord) =>
      r.kind === 'por_pagar' &&
      (r.supplierId
        ? r.supplierId === supplier.id
        : r.counterparty.trim().toLowerCase() === name);
  }

  overview(organizationId: string, branchIds: readonly string[]): SuppliersResponse {
    const db = this.store.getRawDatabase();
    const branches = db.branches.filter(
      (b) => b.organizationId === organizationId && branchIds.includes(b.id),
    );
    const now = new Date().toISOString();
    const today = localDate(now, branches[0]?.timezone ?? 'America/Mexico_City');
    const paymentsOf = new Map<string, typeof movements>();
    const movements = (db.bankMovementsByOrg[organizationId] ?? []).filter(
      (m) => m.sourceType === 'por_cobrar_pagar' || m.id.startsWith('bmov-arap-'),
    );
    for (const m of movements) {
      const key = m.sourceId ?? m.reference;
      paymentsOf.set(key, [...(paymentsOf.get(key) ?? []), m]);
    }

    const entries: SupplierEntry[] = [];
    const suppliers = (db.suppliersByOrg[organizationId] ?? []).map<SupplierAccount>((supplier) => {
      const own: SupplierEntry[] = [];
      const isOwn = this.belongsTo(supplier);
      let pendingPayables = 0;
      let pendingExpenses = 0;
      let overdue = 0;

      for (const branch of branches) {
        const add = (
          entry: Pick<
            SupplierEntry,
            'id' | 'date' | 'createdAt' | 'kind' | 'description' | 'reference' | 'amountCents'
          > & { removable?: boolean },
        ) => {
          if (entry.amountCents === 0) return;
          own.push({
            removable: false,
            ...entry,
            supplierId: supplier.id,
            branchId: branch.id,
            branchName: branch.name,
            balanceCents: 0,
          });
        };
        const payables = (db.arApByBranch[branch.id] ?? []).filter(isOwn);

        for (const purchase of db.purchasesByBranch[branch.id] ?? []) {
          if (purchase.supplierId !== supplier.id) continue;
          const meta = {
            date: localDate(purchase.createdAt, branch.timezone),
            createdAt: purchase.createdAt,
            reference: purchase.invoiceRef,
          };
          const isPurchase = purchase.type === 'compra';
          add({
            ...meta,
            id: purchase.id,
            kind: purchase.type,
            description: purchase.items.map((i) => i.ingredientName).join(', '),
            amountCents: isPurchase ? purchase.totalCents : -purchase.totalCents,
          });
          if (!isPurchase) continue;
          const payable = payables.find((r) => r.purchaseId === purchase.id);
          add({
            ...meta,
            id: `${purchase.id}:pago`,
            kind: 'pago',
            description: 'Pagado al comprar',
            amountCents: -(purchase.totalCents - (payable?.amountCents ?? 0)),
          });
        }

        for (const record of payables) {
          const date = localDate(record.createdAt, branch.timezone);
          const pending = pendingOf(record);
          pendingPayables += pending;
          if (record.dueDate < today) overdue += pending;
          if (!record.purchaseId) {
            add({
              id: record.id,
              date,
              createdAt: record.createdAt,
              kind: 'cargo',
              description: record.description,
              reference: '',
              amountCents: record.amountCents,
              removable: record.settledCents === 0,
            });
          }
          const payments = paymentsOf.get(record.id) ?? [];
          for (const payment of payments) {
            add({
              id: payment.id,
              date: payment.date,
              createdAt: payment.createdAt,
              kind: 'pago',
              description: `Pago desde ${payment.bankAccountName}`,
              reference: record.description,
              amountCents: payment.amountCents,
              removable: true,
            });
          }
          const paid = payments.reduce((sum, p) => sum - p.amountCents, 0);
          add({
            id: `${record.id}:pago`,
            date,
            createdAt: record.createdAt,
            kind: 'pago',
            description: 'Pago sin cuenta indicada',
            reference: record.description,
            amountCents: -(record.settledCents - paid),
          });
        }

        for (const expense of db.expensesByBranch[branch.id] ?? []) {
          if (expense.supplierId !== supplier.id) continue;
          const meta = {
            createdAt: expense.createdAt,
            description: expense.description,
            reference: expense.privateReceiptRef ?? '',
          };
          const paidOn = expensePaidOn(expense, branch.timezone);
          add({
            ...meta,
            id: expense.id,
            date: expenseDateOf(expense, branch.timezone),
            kind: 'gasto',
            amountCents: expense.amountCents,
          });
          if (paidOn) {
            add({
              ...meta,
              id: `${expense.id}:pago`,
              date: paidOn,
              kind: 'pago',
              amountCents: -expense.amountCents,
            });
          } else {
            pendingExpenses += expense.amountCents;
            if (expense.dueDate < today) overdue += expense.amountCents;
          }
        }
      }

      own.sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.createdAt.localeCompare(b.createdAt) ||
          b.amountCents - a.amountCents,
      );
      let balance = 0;
      for (const entry of own) {
        balance += entry.amountCents;
        entry.balanceCents = balance;
      }
      entries.push(...own.reverse());
      const owed = Math.max(0, balance);
      return {
        ...supplier,
        balanceCents: balance,
        payableCents: Math.min(pendingPayables, owed),
        pendingExpensesCents: pendingExpenses,
        overdueCents: Math.min(overdue, owed),
      };
    });

    return { today, suppliers, entries };
  }

  private account(organizationId: string, branchIds: readonly string[], supplierId: string) {
    const account = this.overview(organizationId, branchIds).suppliers.find(
      (s) => s.id === supplierId,
    );
    if (!account) throw new NotFoundException('Proveedor no encontrado.');
    return account;
  }

  /** Reparte el pago entre lo que vence primero */
  pay(
    organizationId: string,
    branchIds: readonly string[],
    supplierId: string,
    input: SupplierPaymentInput,
    actor: Actor,
  ): SuppliersResponse {
    const account = this.account(organizationId, branchIds, supplierId);
    const amountCents = Number(input.amountCents);
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      throw new BadRequestException('Escribe cuánto se pagó.');
    }
    if (amountCents > account.payableCents) {
      throw new BadRequestException(
        `Solo se deben $${(account.payableCents / 100).toFixed(2)} por pagar desde aquí.`,
      );
    }
    if (!input.bankAccountId) throw new BadRequestException('Elige de qué cuenta salió el pago.');

    const db = this.store.getRawDatabase();
    const isOwn = this.belongsTo(account);
    const pending = branchIds
      .flatMap((id) => db.arApByBranch[id] ?? [])
      .filter((r) => r.organizationId === organizationId && isOwn(r) && pendingOf(r) > 0)
      .sort(
        (a, b) => a.dueDate.localeCompare(b.dueDate) || a.createdAt.localeCompare(b.createdAt),
      );
    let left = amountCents;
    for (const record of pending) {
      if (left === 0) break;
      const part = Math.min(left, pendingOf(record));
      this.finance.settleArAp(organizationId, record.branchId, record.id, actor, {
        bankAccountId: input.bankAccountId,
        paidOn: input.paidOn,
        amountCents: part,
      });
      left -= part;
    }
    return this.overview(organizationId, branchIds);
  }

  charge(
    organizationId: string,
    branchIds: readonly string[],
    branchId: string,
    supplierId: string,
    input: SupplierChargeInput,
    actor: Actor,
  ): SuppliersResponse {
    const account = this.account(organizationId, branchIds, supplierId);
    const description = (input.description ?? '').trim();
    if (description.length < 3) throw new BadRequestException('Escribe el concepto del cargo.');
    if (input.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) {
      throw new BadRequestException('La fecha de vencimiento no es válida.');
    }
    const { record } = this.finance.createArAp(
      organizationId,
      branchId,
      {
        kind: 'por_pagar',
        counterparty: account.name,
        description,
        amountCents: input.amountCents,
        dueDate: input.dueDate ?? '',
      },
      actor,
    );
    record.supplierId = supplierId;
    this.store.persistAndAudit();
    return this.overview(organizationId, branchIds);
  }

  /** Deshace un pago o un cargo capturado por error */
  removeEntry(
    organizationId: string,
    branchIds: readonly string[],
    entryId: string,
    actor: Actor,
  ): SuppliersResponse {
    const entry = this.overview(organizationId, branchIds).entries.find((e) => e.id === entryId);
    if (!entry) throw new NotFoundException('Movimiento no encontrado.');
    if (!entry.removable) {
      throw new ConflictException('Este movimiento se cambia desde Compras, Gastos o sus pagos.');
    }
    const db = this.store.getRawDatabase();
    const records = db.arApByBranch[entry.branchId] ?? [];
    if (entry.kind === 'cargo') {
      db.arApByBranch[entry.branchId] = records.filter((r) => r.id !== entryId);
    } else {
      const movement = (db.bankMovementsByOrg[organizationId] ?? []).find((m) => m.id === entryId)!;
      const record = records.find((r) => r.id === (movement.sourceId ?? movement.reference))!;
      const paid = -movement.amountCents;
      removeBankMovements(db, organizationId, (m) => m.id === entryId);
      record.settledCents = Math.max(0, record.settledCents - paid);
      record.status = record.settledCents > 0 ? 'parcial' : 'pendiente';
      const purchase = (db.purchasesByBranch[entry.branchId] ?? []).find(
        (p) => p.id === record.purchaseId,
      );
      if (purchase) purchase.paidCents = Math.max(0, purchase.paidCents - paid);
    }
    this.store.persistAndAudit({
      organizationId,
      branchId: entry.branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'supplier.entry_deleted',
      targetType: 'supplier',
      targetId: entry.supplierId,
      reason: `${entry.kind === 'cargo' ? 'Cargo' : 'Pago'} eliminado: ${entry.description} por $${(Math.abs(entry.amountCents) / 100).toFixed(2)}`,
    });
    return this.overview(organizationId, branchIds);
  }
}
