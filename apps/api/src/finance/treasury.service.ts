import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  OTHER_TRANSACTION_CATEGORIES,
  addDays,
  isCardMethod,
  receivableFeeCents,
  type AccountReconciliation,
  type BankAccountRecord,
  type OtherTransactionCategory,
  type OtherTransactionRecord,
  type PaymentMethod,
  type PaymentTerms,
  type ReceivableRow,
  type ReceivableSettlement,
  type ReceivablesResponse,
  type ReconciliationDetail,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';
import {
  addBankMovement,
  findAccount,
  findActiveAccount,
  localDate,
  removeBankMovements,
} from './bank-ledger';
import { positiveCents, requireDate, type Actor } from './expenses.service';

const DEFAULT_TERMS: readonly PaymentTerms[] = [
  { channel: 'tarjeta', feePercent: 0, feeFixedCents: 0, daysToSettle: 1, bankAccountId: null },
  { channel: 'transferencia', feePercent: 0, feeFixedCents: 0, daysToSettle: 0, bankAccountId: null },
  { channel: 'mercado_pago', feePercent: 0, feeFixedCents: 0, daysToSettle: 0, bankAccountId: null },
];

export interface SaveAccountInput {
  name?: string;
  bankName?: string;
  last4?: string;
  kind?: 'banco' | 'efectivo';
  openingBalanceCents?: number;
  active?: boolean;
}

export interface SettleReceivablesInput {
  ids: string[];
  bankAccountId: string;
  date: string;
  /** Lo que de verdad depositó el banco; sin él se usan las comisiones configuradas */
  depositCents?: number;
}

export interface OtherTransactionInput {
  date: string;
  category: OtherTransactionCategory;
  description: string;
  bankAccountId: string;
  amountCents: number;
}

@Injectable()
export class TreasuryService {
  constructor(@Inject(TenantStoreService) private readonly store: TenantStoreService) {}

  private timezone(organizationId: string): string {
    return (
      this.store.getRawDatabase().branches.find((b) => b.organizationId === organizationId)
        ?.timezone ?? 'America/Mazatlan'
    );
  }

  today(organizationId: string): string {
    return localDate(new Date().toISOString(), this.timezone(organizationId));
  }

  private audit(
    organizationId: string,
    branchId: string | null,
    actor: Actor,
    action: string,
    targetId: string,
    reason: string,
  ) {
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: `finance.${action}`,
      targetType: 'finance',
      targetId,
      reason,
    });
  }

  private pastDate(organizationId: string, value: unknown, label: string): string {
    const date = requireDate(value, label);
    if (date > this.today(organizationId)) {
      throw new BadRequestException(`${label} no puede ser futura.`);
    }
    return date;
  }

  // ---------- Cuentas ----------

  accounts(organizationId: string): BankAccountRecord[] {
    return this.store.getRawDatabase().bankAccountsByOrg[organizationId] ?? [];
  }

  saveAccount(
    organizationId: string,
    accountId: string | null,
    input: SaveAccountInput,
    actor: Actor,
  ): { account: BankAccountRecord } {
    const db = this.store.getRawDatabase();
    const existing = accountId ? findAccount(db, organizationId, accountId) : null;
    const name = (input.name ?? existing?.name ?? '').trim();
    if (name.length < 2 || name.length > 60) {
      throw new BadRequestException('El nombre de la cuenta debe tener de 2 a 60 letras.');
    }
    const last4 = (input.last4 ?? existing?.last4 ?? '').replace(/\D/g, '').slice(-4);
    const kind = input.kind ?? existing?.kind;
    if (kind && kind !== 'banco' && kind !== 'efectivo') {
      throw new BadRequestException('Tipo de cuenta no válido.');
    }
    const data = {
      name,
      bankName: (input.bankName ?? existing?.bankName ?? '').trim(),
      last4,
      kind,
      active: input.active ?? existing?.active ?? true,
      updatedAt: new Date().toISOString(),
    };
    let account: BankAccountRecord;
    if (existing) {
      account = Object.assign(existing, data);
    } else {
      const openingCents = Math.round(Number(input.openingBalanceCents ?? 0));
      if (!Number.isSafeInteger(openingCents)) {
        throw new BadRequestException('El saldo inicial no es válido.');
      }
      account = {
        id: `bank-${crypto.randomUUID()}`,
        organizationId,
        ...data,
        kind: kind ?? 'banco',
        balanceCents: openingCents,
        openedOn: this.today(organizationId),
      };
      db.bankAccountsByOrg[organizationId] = [...this.accounts(organizationId), account];
    }
    this.audit(
      organizationId,
      null,
      actor,
      existing ? 'account_updated' : 'account_created',
      account.id,
      `Cuenta ${name}${account.active ? '' : ' (inactiva)'}`,
    );
    return { account };
  }

  // ---------- Cuentas a cobrar ----------

  terms(organizationId: string): PaymentTerms[] {
    const saved = this.store.getRawDatabase().paymentTermsByOrg?.[organizationId] ?? [];
    return DEFAULT_TERMS.map((d) => saved.find((s) => s.channel === d.channel) ?? { ...d });
  }

  saveTerms(organizationId: string, input: PaymentTerms[], actor: Actor) {
    const db = this.store.getRawDatabase();
    const terms = this.terms(organizationId).map((current) => {
      const next = (Array.isArray(input) ? input : []).find((t) => t.channel === current.channel);
      if (!next) return current;
      const feePercent = Number(next.feePercent);
      const feeFixedCents = Math.round(Number(next.feeFixedCents));
      const daysToSettle = Math.round(Number(next.daysToSettle));
      if (!(feePercent >= 0 && feePercent <= 50)) {
        throw new BadRequestException('La comisión debe estar entre 0 y 50%.');
      }
      if (!(feeFixedCents >= 0 && feeFixedCents <= 100_000)) {
        throw new BadRequestException('La cuota fija no es válida.');
      }
      if (!(daysToSettle >= 0 && daysToSettle <= 90)) {
        throw new BadRequestException('Los días para cobrar deben estar entre 0 y 90.');
      }
      if (next.bankAccountId) findActiveAccount(db, organizationId, next.bankAccountId);
      return {
        channel: current.channel,
        feePercent,
        feeFixedCents,
        daysToSettle,
        bankAccountId: next.bankAccountId || null,
      };
    });
    db.paymentTermsByOrg ??= {};
    db.paymentTermsByOrg[organizationId] = terms;
    this.audit(organizationId, null, actor, 'payment_terms_saved', organizationId, 'Plazos y comisiones de cobro actualizados');
    return { terms };
  }

  receivables(organizationId: string, branchIds: readonly string[]): ReceivablesResponse {
    const db = this.store.getRawDatabase();
    const timezone = this.timezone(organizationId);
    const terms = this.terms(organizationId);
    const settled = new Map(
      (db.receivableSettlementsByOrg?.[organizationId] ?? []).flatMap((s) =>
        s.items.map((item) => [item.sourceId, { settlement: s, item }] as const),
      ),
    );
    const build = (
      row: Pick<ReceivableRow, 'id' | 'channel' | 'date' | 'dueDate' | 'reference' | 'grossCents'>,
      pendingFeeCents: number,
      bankAccountId: string | null,
    ): ReceivableRow => {
      const done = settled.get(row.id);
      const feeCents = done ? done.item.feeCents : pendingFeeCents;
      return {
        ...row,
        status: done ? 'cobrada' : 'por_cobrar',
        feeCents,
        netCents: row.grossCents - feeCents,
        collectedOn: done?.settlement.date ?? null,
        bankAccountId: done?.settlement.bankAccountId ?? bankAccountId,
        settlementId: done?.settlement.id ?? null,
      };
    };

    const rows: ReceivableRow[] = [];
    for (const branchId of branchIds) {
      const payments = db.paymentsByBranch[branchId] ?? [];
      const onlineOrders = new Set(
        payments.filter((p) => p.externalReference?.startsWith('MP:')).map((p) => p.orderId),
      );
      const channelOf = (method: PaymentMethod, orderId: string): PaymentTerms['channel'] =>
        isCardMethod(method) || method === 'voucher'
          ? 'tarjeta'
          : onlineOrders.has(orderId)
            ? 'mercado_pago'
            : 'transferencia';
      const add = (
        entry: { id: string; orderId: string; orderFolio: string; method: PaymentMethod; createdAt: string },
        grossCents: number,
        label: string,
      ) => {
        // Lo cargado a un cliente aparece abajo, como cuenta por cobrar
        if (entry.method === 'efectivo' || entry.method === 'cta_cliente') return;
        const channel = channelOf(entry.method, entry.orderId);
        const term = terms.find((t) => t.channel === channel)!;
        const date = localDate(entry.createdAt, timezone);
        rows.push(
          build(
            {
              id: entry.id,
              channel,
              date,
              dueDate: addDays(date, term.daysToSettle),
              reference: `${label}${entry.orderFolio}`,
              grossCents,
            },
            receivableFeeCents(grossCents, term),
            term.bankAccountId,
          ),
        );
      };
      for (const p of payments) add(p, p.amountAppliedCents + p.tipCents, '');
      for (const r of db.refundsByBranch[branchId] ?? []) add(r, -r.amountCents, 'Reembolso ');

      for (const record of db.arApByBranch[branchId] ?? []) {
        if (record.kind !== 'por_cobrar') continue;
        const row = build(
          {
            id: record.id,
            channel: 'cliente',
            date: localDate(record.createdAt, timezone),
            dueDate: record.dueDate,
            reference: `${record.counterparty} · ${record.description}`,
            grossCents: record.amountCents,
          },
          0,
          null,
        );
        // Liquidadas antes de que existiera este módulo
        if (record.status === 'liquidado' && row.status === 'por_cobrar') {
          const movement = (db.bankMovementsByOrg[organizationId] ?? []).find(
            (m) => (m.sourceId ?? m.reference) === record.id,
          );
          row.status = 'cobrada';
          row.collectedOn = movement?.date ?? row.date;
          row.bankAccountId = movement?.bankAccountId ?? null;
        }
        rows.push(row);
      }
    }
    return {
      today: this.today(organizationId),
      rows: rows.sort((a, b) => b.dueDate.localeCompare(a.dueDate) || b.date.localeCompare(a.date)),
      terms,
      accounts: this.accounts(organizationId),
    };
  }

  settleReceivables(
    organizationId: string,
    branchIds: readonly string[],
    branchId: string,
    input: SettleReceivablesInput,
    actor: Actor,
  ): { settlement: ReceivableSettlement } {
    const db = this.store.getRawDatabase();
    const ids = new Set(Array.isArray(input.ids) ? input.ids : []);
    if (ids.size === 0) throw new BadRequestException('Elige al menos un cobro.');
    const rows = this.receivables(organizationId, branchIds).rows.filter((r) => ids.has(r.id));
    if (rows.length !== ids.size) throw new NotFoundException('Uno de los cobros ya no existe.');
    if (rows.some((r) => r.status === 'cobrada')) {
      throw new ConflictException('Uno de los cobros ya estaba marcado como cobrado. Actualiza la lista.');
    }
    const account = findActiveAccount(db, organizationId, input.bankAccountId);
    const date = this.pastDate(organizationId, input.date, 'La fecha de cobro');
    const grossCents = rows.reduce((sum, r) => sum + r.grossCents, 0);
    const items = rows.map((r) => ({
      sourceId: r.id,
      grossCents: r.grossCents,
      feeCents: r.feeCents,
    }));
    if (input.depositCents !== undefined) {
      const deposit = positiveCents(input.depositCents, 'El depósito');
      if (deposit > grossCents) {
        throw new BadRequestException('El depósito no puede ser mayor a lo vendido.');
      }
      // La comisión real se reparte según el importe de cada venta; el último lleva el redondeo
      const charged = items.filter((i) => i.grossCents > 0);
      const base = charged.reduce((sum, i) => sum + i.grossCents, 0);
      let left = grossCents - deposit;
      for (const item of items) item.feeCents = 0;
      charged.forEach((item, index) => {
        const share =
          index === charged.length - 1
            ? left
            : Math.min(left, Math.round(((grossCents - deposit) * item.grossCents) / base));
        item.feeCents = share;
        left -= share;
      });
    }
    const feeCents = items.reduce((sum, i) => sum + i.feeCents, 0);
    const netCents = grossCents - feeCents;
    if (netCents <= 0) {
      throw new BadRequestException(
        'Lo elegido suma cero o menos. Incluye ventas que cubran los reembolsos.',
      );
    }
    const settlement: ReceivableSettlement = {
      id: `liq-${crypto.randomUUID()}`,
      organizationId,
      branchId,
      bankAccountId: account.id,
      date,
      items,
      grossCents,
      feeCents,
      netCents,
      createdBy: actor.fullName,
      createdAt: new Date().toISOString(),
    };
    db.receivableSettlementsByOrg ??= {};
    db.receivableSettlementsByOrg[organizationId] = [
      settlement,
      ...(db.receivableSettlementsByOrg[organizationId] ?? []),
    ];
    for (const record of branchIds.flatMap((id) => db.arApByBranch[id] ?? [])) {
      if (!ids.has(record.id)) continue;
      record.settledCents = record.amountCents;
      record.status = 'liquidado';
    }
    addBankMovement(db, account, {
      branchId,
      type: 'venta_liquidacion',
      amountCents: netCents,
      date,
      reference: settlement.id,
      description: `Depósito de ${rows.length} ${rows.length === 1 ? 'cobro' : 'cobros'}`,
      createdBy: actor.fullName,
      sourceType: 'liquidacion',
      sourceId: settlement.id,
    });
    this.audit(
      organizationId,
      branchId,
      actor,
      'receivables_settled',
      settlement.id,
      `Depósito $${(netCents / 100).toFixed(2)} en ${account.name}; comisiones $${(feeCents / 100).toFixed(2)}`,
    );
    return { settlement };
  }

  undoSettlement(organizationId: string, settlementId: string, actor: Actor) {
    const db = this.store.getRawDatabase();
    const all = db.receivableSettlementsByOrg?.[organizationId] ?? [];
    const settlement = all.find((s) => s.id === settlementId);
    if (!settlement) throw new NotFoundException('Depósito no encontrado.');
    removeBankMovements(db, organizationId, (m) => m.sourceId === settlement.id);
    db.receivableSettlementsByOrg![organizationId] = all.filter((s) => s !== settlement);
    const ids = new Set(settlement.items.map((i) => i.sourceId));
    for (const branch of db.branches.filter((b) => b.organizationId === organizationId)) {
      for (const record of db.arApByBranch[branch.id] ?? []) {
        if (!ids.has(record.id)) continue;
        record.settledCents = 0;
        record.status = 'pendiente';
      }
    }
    this.audit(organizationId, settlement.branchId, actor, 'receivables_unsettled', settlement.id, `Depósito de $${(settlement.netCents / 100).toFixed(2)} deshecho`);
    return { deletedId: settlement.id };
  }

  // ---------- Otras transacciones ----------

  otherTransactions(organizationId: string): OtherTransactionRecord[] {
    return this.store.getRawDatabase().otherTransactionsByOrg?.[organizationId] ?? [];
  }

  createOtherTransaction(
    organizationId: string,
    branchId: string,
    input: OtherTransactionInput,
    actor: Actor,
  ): { transaction: OtherTransactionRecord } {
    const db = this.store.getRawDatabase();
    const category = OTHER_TRANSACTION_CATEGORIES[input.category];
    if (!category) throw new BadRequestException('Elige una categoría.');
    const description = (input.description ?? '').trim();
    if (description.length < 3) throw new BadRequestException('Escribe una descripción.');
    const amountCents = positiveCents(input.amountCents, 'El importe') * category.sign;
    const date = this.pastDate(organizationId, input.date, 'La fecha');
    const account = findActiveAccount(db, organizationId, input.bankAccountId);
    const transaction: OtherTransactionRecord = {
      id: `otx-${crypto.randomUUID()}`,
      organizationId,
      branchId,
      date,
      category: input.category,
      description,
      bankAccountId: account.id,
      amountCents,
      createdBy: actor.fullName,
      createdAt: new Date().toISOString(),
    };
    db.otherTransactionsByOrg ??= {};
    db.otherTransactionsByOrg[organizationId] = [
      transaction,
      ...this.otherTransactions(organizationId),
    ];
    addBankMovement(db, account, {
      branchId,
      type: 'no_operativo',
      amountCents,
      date,
      reference: transaction.id,
      description: `${category.label} · ${description}`,
      createdBy: actor.fullName,
      sourceType: 'otra_transaccion',
      sourceId: transaction.id,
    });
    this.audit(organizationId, branchId, actor, 'other_transaction_created', transaction.id, `${category.label}: $${(amountCents / 100).toFixed(2)} — ${description}`);
    return { transaction };
  }

  deleteOtherTransaction(organizationId: string, transactionId: string, actor: Actor) {
    const db = this.store.getRawDatabase();
    const all = this.otherTransactions(organizationId);
    const transaction = all.find((t) => t.id === transactionId);
    if (!transaction) throw new NotFoundException('Transacción no encontrada.');
    removeBankMovements(db, organizationId, (m) => m.sourceId === transaction.id);
    db.otherTransactionsByOrg![organizationId] = all.filter((t) => t !== transaction);
    this.audit(organizationId, transaction.branchId, actor, 'other_transaction_deleted', transaction.id, `Transacción eliminada: ${transaction.description}`);
    return { deletedId: transaction.id };
  }

  // ---------- Conciliación bancaria ----------

  reconciliations(organizationId: string): AccountReconciliation[] {
    return this.store.getRawDatabase().accountReconciliationsByOrg?.[organizationId] ?? [];
  }

  private findReconciliation(organizationId: string, id: string): AccountReconciliation {
    const found = this.reconciliations(organizationId).find((r) => r.id === id);
    if (!found) throw new NotFoundException('Conciliación no encontrada.');
    return found;
  }

  createReconciliation(
    organizationId: string,
    input: { bankAccountId: string; from: string; to: string; statementBalanceCents: number },
    actor: Actor,
  ): { reconciliation: AccountReconciliation } {
    const db = this.store.getRawDatabase();
    const account = findAccount(db, organizationId, input.bankAccountId);
    const from = requireDate(input.from, 'La fecha inicial');
    const to = this.pastDate(organizationId, input.to, 'La fecha final');
    if (from > to) throw new BadRequestException('La fecha inicial es posterior a la final.');
    const statementBalanceCents = Math.round(Number(input.statementBalanceCents));
    if (!Number.isSafeInteger(statementBalanceCents)) {
      throw new BadRequestException('Escribe el saldo final del estado de cuenta.');
    }
    if (
      this.reconciliations(organizationId).some(
        (r) => r.bankAccountId === account.id && r.from <= to && r.to >= from,
      )
    ) {
      throw new ConflictException(`Ya hay una conciliación de ${account.name} en esas fechas.`);
    }
    const reconciliation: AccountReconciliation = {
      id: `conc-${crypto.randomUUID()}`,
      organizationId,
      bankAccountId: account.id,
      from,
      to,
      statementBalanceCents,
      checkedMovementIds: [],
      status: 'en_proceso',
      createdBy: actor.fullName,
      createdAt: new Date().toISOString(),
      completedAt: null,
    };
    db.accountReconciliationsByOrg ??= {};
    db.accountReconciliationsByOrg[organizationId] = [
      reconciliation,
      ...this.reconciliations(organizationId),
    ];
    this.audit(organizationId, null, actor, 'reconciliation_created', reconciliation.id, `Conciliación de ${account.name} del ${from} al ${to}`);
    return { reconciliation };
  }

  reconciliationDetail(organizationId: string, id: string): ReconciliationDetail {
    const db = this.store.getRawDatabase();
    const reconciliation = this.findReconciliation(organizationId, id);
    const account = findAccount(db, organizationId, reconciliation.bankAccountId);
    const all = (db.bankMovementsByOrg[organizationId] ?? []).filter(
      (m) => m.bankAccountId === account.id,
    );
    const after = all.filter((m) => m.date > reconciliation.to);
    const bookBalanceCents =
      account.balanceCents - after.reduce((sum, m) => sum + m.amountCents, 0);
    // Lo marcado en periodos anteriores ya está en el banco
    const before = new Set(
      this.reconciliations(organizationId)
        .filter((r) => r.bankAccountId === account.id && r.status === 'conciliada' && r.id !== id)
        .flatMap((r) => r.checkedMovementIds),
    );
    const checked = new Set(reconciliation.checkedMovementIds);
    const firstEver = !this.reconciliations(organizationId).some(
      (r) => r.bankAccountId === account.id && r.to < reconciliation.from,
    );
    const movements = all
      .filter(
        (m) =>
          m.date <= reconciliation.to &&
          !before.has(m.id) &&
          // En la primera conciliación, lo anterior al periodo se da por reflejado
          (!firstEver || m.date >= reconciliation.from),
      )
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((m) => ({
        id: m.id,
        date: m.date,
        description: m.description,
        reference: m.reference,
        amountCents: m.amountCents,
        checked: checked.has(m.id),
      }));
    const outstandingCents = movements
      .filter((m) => !m.checked)
      .reduce((sum, m) => sum + m.amountCents, 0);
    return {
      reconciliation,
      movements,
      bookBalanceCents,
      outstandingCents,
      differenceCents:
        reconciliation.statementBalanceCents - (bookBalanceCents - outstandingCents),
    };
  }

  updateReconciliation(
    organizationId: string,
    id: string,
    input: {
      checkedMovementIds?: string[];
      statementBalanceCents?: number;
      status?: AccountReconciliation['status'];
    },
    actor: Actor,
  ): ReconciliationDetail {
    const reconciliation = this.findReconciliation(organizationId, id);
    if (reconciliation.status === 'conciliada' && input.status !== 'en_proceso') {
      throw new ConflictException('Reabre la conciliación para cambiarla.');
    }
    const saved = { ...reconciliation };
    if (input.status === 'en_proceso') {
      reconciliation.status = 'en_proceso';
      reconciliation.completedAt = null;
    }
    if (input.statementBalanceCents !== undefined) {
      const cents = Math.round(Number(input.statementBalanceCents));
      if (!Number.isSafeInteger(cents)) throw new BadRequestException('Saldo no válido.');
      reconciliation.statementBalanceCents = cents;
    }
    if (Array.isArray(input.checkedMovementIds)) {
      const valid = new Set(this.reconciliationDetail(organizationId, id).movements.map((m) => m.id));
      reconciliation.checkedMovementIds = input.checkedMovementIds.filter((m) => valid.has(m));
    }
    if (input.status === 'conciliada') {
      if (this.reconciliationDetail(organizationId, id).differenceCents !== 0) {
        Object.assign(reconciliation, saved);
        throw new ConflictException('Todavía hay una diferencia con el estado de cuenta.');
      }
      reconciliation.status = 'conciliada';
      reconciliation.completedAt = new Date().toISOString();
    }
    this.audit(organizationId, null, actor, 'reconciliation_updated', id, `Conciliación ${reconciliation.status === 'conciliada' ? 'terminada' : 'guardada'}`);
    return this.reconciliationDetail(organizationId, id);
  }

  deleteReconciliation(organizationId: string, id: string, actor: Actor) {
    const reconciliation = this.findReconciliation(organizationId, id);
    if (reconciliation.status === 'conciliada') {
      throw new ConflictException('Reabre la conciliación antes de eliminarla.');
    }
    this.store.getRawDatabase().accountReconciliationsByOrg![organizationId] = this.reconciliations(
      organizationId,
    ).filter((r) => r !== reconciliation);
    this.audit(organizationId, null, actor, 'reconciliation_deleted', id, 'Conciliación eliminada');
    return { deletedId: id };
  }
}
