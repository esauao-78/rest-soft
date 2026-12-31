import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  EXPENSE_DOCUMENT_LABELS,
  EXPENSE_GROUP_ACCOUNT,
  EXPENSE_GROUP_LABELS,
  PAYMENT_METHOD_LABELS,
  isIsoDate,
  type BankAccountRecord,
  type CashSession,
  type ExpenseCategory,
  type ExpenseCategoryRecord,
  type ExpenseFinancialGroup,
  type ExpensePaymentInput,
  type ExpenseRecord,
  type ExpenseRow,
  type ExpenseRowStatus,
  type ExpensesResponse,
  type SaveExpenseInput,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';
import { addBankMovement, findActiveAccount, localDate, removeBankMovements } from './bank-ledger';
import {
  expenseCategories,
  expenseCategoryId,
  expenseDateOf,
  expensePaidOn,
  movementOfExpense,
} from './operation-entries';

export interface Actor {
  userId: string;
  fullName: string;
}

export interface SaveCategoryInput {
  name?: string;
  parentId?: string | null;
  group?: ExpenseFinancialGroup;
  active?: boolean;
}

const LEGACY_BY_GROUP: Record<ExpenseFinancialGroup, ExpenseCategory> = {
  mercaderia: 'insumos_operativos',
  operacionales: 'otros',
  administrativos: 'otros',
  financieros: 'comisiones',
  no_operativos: 'otros',
};

const MAX_IMPORT_ROWS = 1000;

/** Importe en centavos mayor a cero */
export function positiveCents(value: unknown, label: string): number {
  const cents = Math.round(Number(value));
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    throw new BadRequestException(`${label} debe ser mayor a $0.00.`);
  }
  return cents;
}

export function requireDate(value: unknown, label: string): string {
  if (!isIsoDate(value)) throw new BadRequestException(`${label} no es válida.`);
  return value;
}

/** Separa un CSV respetando comillas */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (char === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else if (char !== '\r') cell += char;
  }
  row.push(cell.trim());
  rows.push(row);
  return rows.filter((r) => r.some((c) => c.length > 0));
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

@Injectable()
export class ExpensesService {
  constructor(@Inject(TenantStoreService) private readonly store: TenantStoreService) {}

  private branch(organizationId: string, branchId: string) {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada en tu empresa.');
    return branch;
  }

  private today(timezone: string) {
    return localDate(new Date().toISOString(), timezone);
  }

  list(organizationId: string, branchId: string): ExpensesResponse {
    const { timezone } = this.branch(organizationId, branchId);
    const db = this.store.getRawDatabase();
    const today = this.today(timezone);
    const accounts = db.bankAccountsByOrg[organizationId] ?? [];
    const accountName = new Map(accounts.map((a) => [a.id, a.name]));
    const sessions = db.cashSessionsByBranch[branchId] ?? [];
    const registerOf = new Map(sessions.map((s) => [s.id, s.registerName]));
    const statusOf = (pendingCents: number, dueDate: string): ExpenseRowStatus =>
      pendingCents <= 0 ? 'pagado' : dueDate < today ? 'vencido' : 'pendiente';

    const rows: ExpenseRow[] = (db.expensesByBranch[branchId] ?? []).map((e) => {
      const paidOn = expensePaidOn(e, timezone);
      const registerName = registerOf.get(e.cashSessionId ?? '') ?? null;
      return {
        id: e.id,
        source: 'gasto',
        payableId: null,
        date: expenseDateOf(e, timezone),
        dueDate: e.dueDate,
        supplierId: e.supplierId ?? null,
        supplierName: e.supplierName ?? null,
        categoryId: expenseCategoryId(e),
        description: e.description,
        status: statusOf(paidOn ? 0 : e.amountCents, e.dueDate),
        amountCents: e.amountCents,
        paidCents: paidOn ? e.amountCents : 0,
        taxCents: e.taxCents ?? 0,
        paidOn,
        paidFrom: paidOn ? (registerName ?? accountName.get(e.bankAccountId ?? '') ?? null) : null,
        paymentMethod: e.paymentMethod ?? null,
        cashSessionId: e.cashSessionId ?? null,
        registerName,
        bankAccountId: e.bankAccountId,
        documentType: e.documentType ?? 'sin_comprobante',
        documentRef: e.privateReceiptRef,
        isRecurring: e.isRecurring,
        createdBy: e.createdBy,
        createdAt: e.createdAt,
        editable: true,
      };
    });

    const blank = {
      supplierId: null,
      taxCents: 0,
      paymentMethod: null,
      cashSessionId: null,
      registerName: null,
      bankAccountId: null,
      documentType: 'sin_comprobante',
      documentRef: null,
      isRecurring: false,
      editable: false,
    } as const;

    const payables = (db.arApByBranch[branchId] ?? []).filter((r) => r.kind === 'por_pagar');
    const payableOfPurchase = new Map(payables.map((r) => [r.purchaseId, r]));
    for (const purchase of db.purchasesByBranch[branchId] ?? []) {
      if (purchase.type !== 'compra') continue;
      const payable = payableOfPurchase.get(purchase.id);
      const date = localDate(purchase.createdAt, timezone);
      const pending = payable ? payable.amountCents - payable.settledCents : 0;
      rows.push({
        ...blank,
        id: purchase.id,
        source: 'compra',
        payableId: pending > 0 ? payable!.id : null,
        date,
        dueDate: payable?.dueDate ?? date,
        supplierId: purchase.supplierId,
        supplierName: purchase.supplierName,
        categoryId: 'expcat-compras',
        description: purchase.items.map((i) => i.ingredientName).join(', '),
        status: statusOf(pending, payable?.dueDate ?? date),
        amountCents: purchase.totalCents,
        taxCents: purchase.taxCents ?? 0,
        paidCents: purchase.totalCents - pending,
        paidOn: pending > 0 ? null : date,
        paidFrom: null,
        documentRef: purchase.invoiceRef,
        createdBy: purchase.createdBy,
        createdAt: purchase.createdAt,
      });
    }
    for (const record of payables) {
      if (record.purchaseId) continue;
      const pending = record.amountCents - record.settledCents;
      const date = localDate(record.createdAt, timezone);
      rows.push({
        ...blank,
        id: record.id,
        source: 'por_pagar',
        payableId: pending > 0 ? record.id : null,
        date,
        dueDate: record.dueDate,
        supplierName: record.counterparty,
        categoryId: 'expcat-otros',
        description: record.description,
        status: statusOf(pending, record.dueDate),
        amountCents: record.amountCents,
        paidCents: record.settledCents,
        paidOn: null,
        paidFrom: null,
        createdBy: '',
        createdAt: record.createdAt,
      });
    }
    for (const session of sessions) {
      for (const movement of session.movements) {
        if (movement.type !== 'gasto_caja' || movement.expenseId) continue;
        const date = localDate(movement.createdAt, timezone);
        rows.push({
          ...blank,
          id: movement.id,
          source: 'caja',
          payableId: null,
          date,
          dueDate: date,
          supplierName: null,
          categoryId: movement.categoryId ?? 'expcat-otros',
          description: movement.reason,
          status: 'pagado',
          amountCents: movement.amountCents,
          paidCents: movement.amountCents,
          paidOn: date,
          paidFrom: session.registerName,
          paymentMethod: 'efectivo',
          cashSessionId: session.id,
          registerName: session.registerName,
          createdBy: movement.createdBy,
          createdAt: movement.createdAt,
        });
      }
    }

    return {
      today,
      rows: rows.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
      categories: expenseCategories(db, organizationId),
      suppliers: (db.suppliersByOrg[organizationId] ?? [])
        .filter((s) => s.active)
        .map(({ id, name }) => ({ id, name })),
      accounts: accounts
        .filter((a) => a.active !== false)
        .map(({ id, name, kind }) => ({ id, name, kind })),
      openSessions: sessions
        .filter((s) => s.status === 'abierta')
        .map(({ id, registerName }) => ({ id, registerName })),
    };
  }

  /** Valida el gasto completo antes de tocar nada */
  private prepare(organizationId: string, branchId: string, input: SaveExpenseInput) {
    const { timezone } = this.branch(organizationId, branchId);
    const db = this.store.getRawDatabase();
    const description = (input.description ?? '').trim();
    if (description.length < 2) throw new BadRequestException('Escribe qué se pagó.');
    const amountCents = positiveCents(input.amountCents, 'El importe del gasto');
    const taxCents = Math.max(0, Math.round(Number(input.taxCents) || 0));
    if (taxCents >= amountCents) {
      throw new BadRequestException('El IVA no puede ser igual o mayor al importe.');
    }
    const category = expenseCategories(db, organizationId).find((c) => c.id === input.categoryId);
    if (!category) throw new BadRequestException('Elige una categoría.');
    const expenseDate = requireDate(input.expenseDate, 'La fecha del gasto');
    const dueDate = input.dueDate
      ? requireDate(input.dueDate, 'La fecha de vencimiento')
      : expenseDate;
    const supplier = (db.suppliersByOrg[organizationId] ?? []).find(
      (s) => s.id === input.supplierId,
    );
    if (input.supplierId && !supplier) throw new BadRequestException('Proveedor no encontrado.');
    const documentType = input.documentType ?? 'sin_comprobante';
    if (!(documentType in EXPENSE_DOCUMENT_LABELS)) {
      throw new BadRequestException('Tipo de comprobante no válido.');
    }
    return {
      timezone,
      data: {
        category: category.legacyCategory,
        categoryId: category.id,
        description,
        amountCents,
        taxCents,
        expenseDate,
        dueDate,
        isRecurring: Boolean(input.isRecurring),
        recurrencePeriod: input.isRecurring ? (input.recurrencePeriod ?? 'mensual') : null,
        isOperating: category.group !== 'no_operativos',
        privateReceiptRef: input.documentRef?.trim() || null,
        documentType,
        supplierId: supplier?.id ?? null,
        supplierName: supplier?.name ?? (input.supplierName?.trim() || null),
      } satisfies Partial<ExpenseRecord>,
    };
  }

  private preparePayment(
    organizationId: string,
    branchId: string,
    timezone: string,
    input: ExpensePaymentInput,
  ): {
    paidOn: string;
    method: ExpensePaymentInput['paymentMethod'];
    session: CashSession | null;
    account: BankAccountRecord | null;
  } {
    const db = this.store.getRawDatabase();
    if (!(input.paymentMethod in PAYMENT_METHOD_LABELS)) {
      throw new BadRequestException('Medio de pago no válido.');
    }
    const today = this.today(timezone);
    if (input.cashSessionId) {
      const session = (db.cashSessionsByBranch[branchId] ?? []).find(
        (s) => s.id === input.cashSessionId,
      );
      if (!session || session.status !== 'abierta') {
        throw new ConflictException('Esa caja ya está cerrada. Elige una caja abierta o una cuenta.');
      }
      // El efectivo sale del cajón en este momento
      return { paidOn: today, method: 'efectivo', session, account: null };
    }
    if (!input.bankAccountId) {
      throw new BadRequestException('Elige de qué caja o cuenta salió el dinero.');
    }
    const paidOn = requireDate(input.paidOn, 'La fecha de pago');
    if (paidOn > today) throw new BadRequestException('La fecha de pago no puede ser futura.');
    return {
      paidOn,
      method: input.paymentMethod,
      session: null,
      account: findActiveAccount(db, organizationId, input.bankAccountId),
    };
  }

  private applyPayment(
    expense: ExpenseRecord,
    payment: ReturnType<ExpensesService['preparePayment']>,
    actor: Actor,
  ) {
    const db = this.store.getRawDatabase();
    expense.status = 'pagado';
    expense.paidOn = payment.paidOn;
    expense.paymentMethod = payment.method;
    expense.cashSessionId = payment.session?.id ?? null;
    expense.bankAccountId = payment.account?.id ?? null;
    if (payment.session) {
      payment.session.movements.push({
        id: `cmov-${crypto.randomUUID()}`,
        organizationId: expense.organizationId,
        branchId: expense.branchId,
        cashSessionId: payment.session.id,
        type: 'gasto_caja',
        amountCents: expense.amountCents,
        reason: expense.description,
        createdBy: actor.fullName,
        createdAt: new Date().toISOString(),
        categoryId: expense.categoryId,
        expenseId: expense.id,
      });
    } else if (payment.account) {
      addBankMovement(db, payment.account, {
        branchId: expense.branchId,
        type: expense.isOperating ? 'gasto' : 'no_operativo',
        amountCents: -expense.amountCents,
        date: payment.paidOn,
        reference: expense.privateReceiptRef || expense.id,
        description: expense.supplierName
          ? `${expense.description} · ${expense.supplierName}`
          : expense.description,
        createdBy: actor.fullName,
        sourceType: 'gasto',
        sourceId: expense.id,
      });
    }
  }

  /** Regresa el dinero a su caja o cuenta; falla sin cambiar nada si el turno ya cerró */
  private undoPayment(expense: ExpenseRecord) {
    if (expense.status !== 'pagado') return;
    const db = this.store.getRawDatabase();
    if (expense.cashSessionId) {
      const session = (db.cashSessionsByBranch[expense.branchId] ?? []).find(
        (s) => s.id === expense.cashSessionId,
      );
      if (session?.status === 'cerrada') {
        throw new ConflictException(
          'Este gasto se pagó con una caja que ya se cerró; su importe y pago no se pueden cambiar.',
        );
      }
      if (session) session.movements = session.movements.filter((m) => m.expenseId !== expense.id);
    } else {
      const movement = movementOfExpense(
        db.bankMovementsByOrg[expense.organizationId] ?? [],
        expense,
      );
      removeBankMovements(db, expense.organizationId, (m) => m.id === movement?.id);
    }
    expense.status = 'pendiente';
    expense.paidOn = null;
    expense.paymentMethod = null;
    expense.cashSessionId = null;
    expense.bankAccountId = null;
  }

  private find(organizationId: string, branchId: string, expenseId: string): ExpenseRecord {
    const expense = (this.store.getRawDatabase().expensesByBranch[branchId] ?? []).find(
      (e) => e.id === expenseId && e.organizationId === organizationId,
    );
    if (!expense) throw new NotFoundException('Gasto no encontrado.');
    return expense;
  }

  private audit(expense: ExpenseRecord, actor: Actor, action: string, verb: string) {
    this.store.persistAndAudit({
      organizationId: expense.organizationId,
      branchId: expense.branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action,
      targetType: 'expense',
      targetId: expense.id,
      reason: `${verb}: ${expense.description} $${(expense.amountCents / 100).toFixed(2)}`,
    });
  }

  private newExpense(
    organizationId: string,
    branchId: string,
    data: ReturnType<ExpensesService['prepare']>['data'],
    actor: Actor,
  ): ExpenseRecord {
    const expense: ExpenseRecord = {
      ...data,
      id: `exp-${crypto.randomUUID()}`,
      organizationId,
      branchId,
      status: 'pendiente',
      bankAccountId: null,
      createdBy: actor.fullName,
      createdAt: new Date().toISOString(),
    };
    const db = this.store.getRawDatabase();
    db.expensesByBranch[branchId] = [expense, ...(db.expensesByBranch[branchId] ?? [])];
    return expense;
  }

  create(organizationId: string, branchId: string, input: SaveExpenseInput, actor: Actor) {
    const { data, timezone } = this.prepare(organizationId, branchId, input);
    const payment = input.payment
      ? this.preparePayment(organizationId, branchId, timezone, input.payment)
      : null;
    const expense = this.newExpense(organizationId, branchId, data, actor);
    if (payment) this.applyPayment(expense, payment, actor);
    this.audit(expense, actor, 'finance.expense_created', 'Gasto capturado');
    return { expense };
  }

  update(
    organizationId: string,
    branchId: string,
    expenseId: string,
    input: SaveExpenseInput,
    actor: Actor,
  ) {
    const expense = this.find(organizationId, branchId, expenseId);
    const { data, timezone } = this.prepare(organizationId, branchId, input);
    const next = input.payment;
    const moneyChanged =
      data.amountCents !== expense.amountCents ||
      Boolean(next) !== (expense.status === 'pagado') ||
      (next &&
        ((next.cashSessionId || null) !== (expense.cashSessionId ?? null) ||
          (!next.cashSessionId &&
            ((next.bankAccountId || null) !== expense.bankAccountId ||
              next.paidOn !== expensePaidOn(expense, timezone)))));
    if (moneyChanged) {
      const payment = next
        ? this.preparePayment(organizationId, branchId, timezone, next)
        : null;
      this.undoPayment(expense);
      Object.assign(expense, data);
      if (payment) this.applyPayment(expense, payment, actor);
    } else {
      // La referencia vieja liga el movimiento con el gasto: se guarda antes de cambiarla
      const movement = movementOfExpense(
        this.store.getRawDatabase().bankMovementsByOrg[organizationId] ?? [],
        expense,
      );
      if (movement) {
        movement.sourceType = 'gasto';
        movement.sourceId = expense.id;
      }
      Object.assign(expense, data);
      if (next && !expense.cashSessionId) expense.paymentMethod = next.paymentMethod;
    }
    this.audit(expense, actor, 'finance.expense_updated', 'Gasto actualizado');
    return { expense };
  }

  pay(
    organizationId: string,
    branchId: string,
    expenseId: string,
    input: ExpensePaymentInput,
    actor: Actor,
  ) {
    const expense = this.find(organizationId, branchId, expenseId);
    if (expense.status === 'pagado') throw new ConflictException('Este gasto ya está pagado.');
    const { timezone } = this.branch(organizationId, branchId);
    this.applyPayment(
      expense,
      this.preparePayment(organizationId, branchId, timezone, input),
      actor,
    );
    this.audit(expense, actor, 'finance.expense_paid', 'Gasto pagado');
    return { expense };
  }

  remove(organizationId: string, branchId: string, expenseId: string, actor: Actor) {
    const expense = this.find(organizationId, branchId, expenseId);
    if (expense.id.startsWith('exp-nom-')) {
      throw new ConflictException('Este gasto viene de Nómina y no se elimina desde aquí.');
    }
    this.undoPayment(expense);
    const db = this.store.getRawDatabase();
    db.expensesByBranch[branchId] = (db.expensesByBranch[branchId] ?? []).filter(
      (e) => e.id !== expense.id,
    );
    this.audit(expense, actor, 'finance.expense_deleted', 'Gasto eliminado');
    return { deletedId: expense.id };
  }

  /** Columnas: fecha, descripción, categoría, proveedor, importe, estado, vencimiento */
  importCsv(
    organizationId: string,
    branchId: string,
    input: { csvText: string; bankAccountId?: string | null },
    actor: Actor,
  ): { imported: number; duplicates: number; errors: string[] } {
    const { timezone } = this.branch(organizationId, branchId);
    const db = this.store.getRawDatabase();
    const rows = parseCsv(String(input.csvText ?? ''));
    if (rows[0] && /^fecha$/i.test(rows[0][0] ?? '')) rows.shift();
    if (rows.length === 0) throw new BadRequestException('El archivo no tiene gastos.');
    if (rows.length > MAX_IMPORT_ROWS) {
      throw new BadRequestException(`Importa hasta ${MAX_IMPORT_ROWS} gastos por archivo.`);
    }
    if (input.bankAccountId) findActiveAccount(db, organizationId, input.bankAccountId);
    const isoDate = (raw: string) => {
      const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
      return match ? `${match[3]}-${match[2]!.padStart(2, '0')}-${match[1]!.padStart(2, '0')}` : raw;
    };
    const signature = (date: string, description: string, cents: number) =>
      `${date}|${plain(description)}|${cents}`;
    const known = new Set(
      (db.expensesByBranch[branchId] ?? []).map((e) =>
        signature(expenseDateOf(e, timezone), e.description, e.amountCents),
      ),
    );
    const categories = expenseCategories(db, organizationId);
    const result = { imported: 0, duplicates: 0, errors: [] as string[] };
    rows.forEach((row, index) => {
      const [date = '', description = '', categoryName = '', supplierName = '', amount = '', status = '', due = ''] = row;
      try {
        const expenseDate = isoDate(date);
        const amountCents = Math.round(Number(amount.replace(/[$,\s]/g, '')) * 100);
        const key = signature(expenseDate, description, amountCents);
        if (known.has(key)) {
          result.duplicates += 1;
          return;
        }
        const category = categories.find((c) => plain(c.name) === plain(categoryName));
        if (categoryName && !category) {
          throw new BadRequestException(`no existe la categoría «${categoryName}»`);
        }
        const isPaid = plain(status) === 'pagado';
        if (isPaid && !input.bankAccountId) {
          throw new BadRequestException('elige la cuenta con la que se pagaron los gastos pagados');
        }
        this.create(
          organizationId,
          branchId,
          {
            description,
            amountCents,
            categoryId: category?.id ?? 'expcat-otros',
            expenseDate,
            dueDate: due ? isoDate(due) : undefined,
            supplierName,
            payment: isPaid
              ? { paidOn: expenseDate, paymentMethod: 'transferencia', bankAccountId: input.bankAccountId }
              : null,
          },
          actor,
        );
        known.add(key);
        result.imported += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'dato no válido';
        result.errors.push(`Renglón ${index + 1}: ${message}`);
      }
    });
    return result;
  }

  saveCategory(
    organizationId: string,
    categoryId: string | null,
    input: SaveCategoryInput,
    actor: Actor,
  ): { category: ExpenseCategoryRecord } {
    const categories = expenseCategories(this.store.getRawDatabase(), organizationId);
    const existing = categoryId ? categories.find((c) => c.id === categoryId) : undefined;
    if (categoryId && !existing) throw new NotFoundException('Categoría no encontrada.');

    const name = (input.name ?? existing?.name ?? '').trim();
    if (name.length < 2 || name.length > 60) {
      throw new BadRequestException('El nombre de la categoría debe tener de 2 a 60 letras.');
    }
    const parentId = input.parentId === undefined ? (existing?.parentId ?? null) : input.parentId;
    const parent = parentId ? categories.find((c) => c.id === parentId) : undefined;
    if (parentId && (!parent || parent.parentId || parent.id === categoryId)) {
      throw new BadRequestException('Elige una categoría principal.');
    }
    const children = categories.filter((c) => c.parentId === categoryId && categoryId);
    if (parent && children.length > 0) {
      throw new ConflictException('Esta categoría tiene subcategorías; no puede quedar dentro de otra.');
    }
    if (
      categories.some(
        (c) => c.id !== categoryId && c.parentId === parentId && plain(c.name) === plain(name),
      )
    ) {
      throw new ConflictException(`Ya existe la categoría «${name}».`);
    }
    const group = parent?.group ?? input.group ?? existing?.group ?? 'operacionales';
    if (!(group in EXPENSE_GROUP_LABELS)) {
      throw new BadRequestException('Elige una categoría financiera.');
    }
    const keepsAccount = existing && existing.group === group && existing.parentId === parentId;
    const accountCode =
      parent?.accountCode ?? (keepsAccount ? existing.accountCode : EXPENSE_GROUP_ACCOUNT[group]);
    const data = {
      name,
      parentId,
      group,
      accountCode,
      legacyCategory:
        parent?.legacyCategory ??
        (keepsAccount ? existing.legacyCategory : LEGACY_BY_GROUP[group]),
      active: input.active ?? existing?.active ?? true,
    };
    const category = existing
      ? Object.assign(existing, data)
      : { id: `expcat-${crypto.randomUUID()}`, organizationId, ...data };
    if (!existing) categories.push(category);
    for (const child of children) {
      child.group = group;
      child.accountCode = accountCode;
      child.legacyCategory = data.legacyCategory;
      if (input.active !== undefined) child.active = input.active;
    }
    this.store.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'finance.expense_category_saved',
      targetType: 'expense_category',
      targetId: category.id,
      reason: `${name} · ${EXPENSE_GROUP_LABELS[group]}${category.active ? '' : ' (inactiva)'}`,
    });
    return { category };
  }
}
