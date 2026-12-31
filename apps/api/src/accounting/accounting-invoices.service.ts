import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AccountingInvoicesResponse,
  BranchSummary,
  CfdiVaultRecord,
  ExpenseRecord,
  InvoiceMatch,
  IssuedInvoiceRow,
  PurchaseRecord,
  ReceivedInvoiceRow,
  SessionContext,
} from '@mesa-norte/contracts';
import { localDate } from '../finance/bank-ledger';
import { ExpensesService } from '../finance/expenses.service';
import { expenseDateOf } from '../finance/operation-entries';
import { TreasuryService } from '../finance/treasury.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { AccountingService } from './accounting.service';

/** Las facturas y las capturas a mano pueden diferir por redondeo */
const TOLERANCE_CENTS = 100;
const MAX_DAYS_APART = 45;
const MAX_SUGGESTIONS = 5;

type Target =
  | { kind: 'compra'; record: PurchaseRecord; match: InvoiceMatch }
  | { kind: 'gasto'; record: ExpenseRecord; match: InvoiceMatch };

const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** Relaciona las facturas emitidas con las ventas, y las recibidas con compras y gastos */
@Injectable()
export class AccountingInvoicesService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(AccountingService) private readonly accounting: AccountingService,
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
    @Inject(TreasuryService) private readonly treasury: TreasuryService,
  ) {}

  private get db() {
    return this.store.getRawDatabase();
  }

  overview(session: SessionContext, requestedMonth?: string): AccountingInvoicesResponse {
    this.accounting.assertAccess(session);
    const orgId = session.organization.id;
    const month = requestedMonth || this.treasury.today(orgId).slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException('Elige el mes.');

    const issued = this.issued(session, month);
    let salesCents = 0;
    for (const branch of session.allowedBranches) {
      const inMonth = (r: { createdAt: string }) =>
        localDate(r.createdAt, branch.timezone).startsWith(month);
      for (const p of this.db.paymentsByBranch[branch.id] ?? []) {
        if (inMonth(p)) salesCents += p.amountAppliedCents;
      }
      for (const r of this.db.refundsByBranch[branch.id] ?? []) {
        if (inMonth(r)) salesCents -= r.amountCents;
      }
    }
    return {
      month,
      salesCents,
      invoicedCents: issued
        .filter((i) => i.status === 'vigente' || i.status === 'cancelacion_pendiente')
        .reduce((sum, i) => sum + i.totalCents, 0),
      issued,
      received: session.allowedBranches
        .flatMap((branch) => this.received(orgId, branch, month))
        .sort((a, b) => b.issuedOn.localeCompare(a.issuedOn)),
    };
  }

  private issued(session: SessionContext, month: string): IssuedInvoiceRow[] {
    const orgId = session.organization.id;
    const branches = new Map(session.allowedBranches.map((b) => [b.id, b]));
    // Las de prueba no tienen valor fiscal: solo se ven mientras la plataforma está en pruebas
    const mode = this.db.invoicing?.mode === 'test' ? 'test' : 'live';
    const rows = (this.db.invoicesByOrg?.[orgId] ?? []).flatMap((invoice) => {
      const branch = branches.get(invoice.branchId);
      if (!branch || invoice.mode !== mode) return [];
      const issuedOn = localDate(invoice.stampedAt ?? invoice.createdAt, branch.timezone);
      return issuedOn.startsWith(month) ? [{ invoice, branch, issuedOn }] : [];
    });
    if (rows.length === 0) return [];

    const folioOf = new Map<string, string>();
    for (const entry of this.db.accountingJournalEntriesByOrg?.[orgId] ?? []) {
      const sales = /^op:ventas:(.+)#\d+$/.exec(entry.idempotencyKey ?? '');
      if (sales && entry.status === 'contabilizado') folioOf.set(sales[1]!, entry.folio);
    }
    const daysOf = new Map<string, Set<string>>();
    for (const branch of new Set(rows.map((r) => r.branch))) {
      for (const p of this.db.paymentsByBranch[branch.id] ?? []) {
        const days = daysOf.get(p.orderId) ?? new Set<string>();
        days.add(`${branch.id}:${localDate(p.createdAt, branch.timezone)}`);
        daysOf.set(p.orderId, days);
      }
    }
    return rows
      .map(({ invoice, issuedOn }) => ({
        id: invoice.id,
        uuid: invoice.uuid,
        folio: `${invoice.series}${invoice.folio}`,
        issuedOn,
        recipientName: invoice.receiver.name,
        totalCents: invoice.totalCents,
        taxCents: invoice.vatCents,
        isGlobal: invoice.kind === 'global',
        status: invoice.status,
        entryFolios: [...new Set(invoice.orderIds.flatMap((id) => [...(daysOf.get(id) ?? [])]))]
          .sort()
          .flatMap((day) => folioOf.get(day) ?? []),
      }))
      .sort((a, b) => b.issuedOn.localeCompare(a.issuedOn));
  }

  private targets(branch: BranchSummary): Target[] {
    const purchases = (this.db.purchasesByBranch[branch.id] ?? [])
      .filter((p) => p.type === 'compra')
      .map(
        (record): Target => ({
          kind: 'compra',
          record,
          match: {
            kind: 'compra',
            id: record.id,
            label: `${record.supplierName} · ${record.invoiceRef}`,
            date: localDate(record.createdAt, branch.timezone),
            totalCents: record.totalCents,
          },
        }),
      );
    const expenses = (this.db.expensesByBranch[branch.id] ?? [])
      .filter((e) => !e.id.startsWith('exp-nom-'))
      .map(
        (record): Target => ({
          kind: 'gasto',
          record,
          match: {
            kind: 'gasto',
            id: record.id,
            label: [record.supplierName, record.description].filter(Boolean).join(' · '),
            date: expenseDateOf(record, branch.timezone),
            totalCents: record.amountCents,
          },
        }),
      );
    return [...purchases, ...expenses];
  }

  private isReceivedInvoice(record: CfdiVaultRecord): boolean {
    return (
      record.direction === 'recibido' &&
      record.voucherType === 'I' &&
      record.classification !== 'ajeno_rfc_no_coincide'
    );
  }

  /** La compra o el gasto pudo eliminarse después: entonces la factura queda libre */
  private linkedTarget(record: CfdiVaultRecord, targets: readonly Target[]): Target | undefined {
    return targets.find(
      (t) =>
        t.kind === record.linkedTo?.kind &&
        t.record.id === record.linkedTo.id &&
        t.record.cfdiUuid === record.uuid,
    );
  }

  private received(orgId: string, branch: BranchSummary, month: string): ReceivedInvoiceRow[] {
    const records = (this.db.cfdiVaultRecordsByOrg?.[orgId] ?? []).filter(
      (r) => r.branchId === branch.id && r.issueDate.startsWith(month) && this.isReceivedInvoice(r),
    );
    if (records.length === 0) return [];
    const targets = this.targets(branch);
    return records.map((record) => {
      const cancelled = record.satStatus === 'cancelado';
      const linked = this.linkedTarget(record, targets)?.match ?? null;
      const suggestions =
        linked || cancelled
          ? []
          : targets
              .filter(
                (t) =>
                  !t.record.cfdiUuid &&
                  Math.abs(t.match.totalCents - record.totalCents) <= TOLERANCE_CENTS &&
                  daysApart(t.match.date, record.issueDate) <= MAX_DAYS_APART,
              )
              .map((t) => t.match)
              .sort((a, b) => daysApart(a.date, record.issueDate) - daysApart(b.date, record.issueDate))
              .slice(0, MAX_SUGGESTIONS);
      return {
        id: record.id,
        branchId: record.branchId,
        uuid: record.uuid,
        issuedOn: record.issueDate,
        issuerName: record.issuerName,
        issuerRfc: record.issuerRfc,
        totalCents: record.totalCents,
        taxCents: record.ivaCents,
        cancelled,
        linked,
        suggestions,
      };
    });
  }

  private find(session: SessionContext, recordId: string) {
    this.accounting.assertAccess(session);
    const record = (this.db.cfdiVaultRecordsByOrg?.[session.organization.id] ?? []).find(
      (r) => r.id === recordId && this.isReceivedInvoice(r),
    );
    if (!record) throw new NotFoundException('No encontramos esa factura.');
    const branch = session.allowedBranches.find((b) => b.id === record.branchId);
    if (!branch) throw new ForbiddenException('No tienes acceso a la sucursal de esta factura.');
    return { record, branch, targets: this.targets(branch) };
  }

  private assertLinkable(record: CfdiVaultRecord, targets: readonly Target[]): void {
    if (record.satStatus === 'cancelado') {
      throw new ConflictException('Esta factura está cancelada: no ampara ninguna compra ni gasto.');
    }
    if (this.linkedTarget(record, targets)) {
      throw new ConflictException('Esta factura ya está ligada.');
    }
  }

  private attach(session: SessionContext, record: CfdiVaultRecord, target: Target): void {
    target.record.cfdiUuid = record.uuid;
    target.record.taxCents = Math.min(record.ivaCents, target.match.totalCents);
    if (target.kind === 'gasto') target.record.documentType = 'factura';
    const supplier = (this.db.suppliersByOrg[session.organization.id] ?? []).find(
      (s) => s.id === target.record.supplierId,
    );
    if (supplier && !supplier.rfc) supplier.rfc = record.issuerRfc;
    record.linkedTo = { kind: target.kind, id: target.record.id };
    record.linkedPurchaseRef = target.match.label;
    record.classification = 'conciliado_compra_existente';
    record.differenceNotes = `Ligada a ${target.match.label}`;
    this.audit(session, record, 'accounting.invoice_linked', record.differenceNotes);
  }

  link(session: SessionContext, recordId: string, input: { kind?: unknown; id?: unknown }) {
    const { record, targets } = this.find(session, recordId);
    this.assertLinkable(record, targets);
    const target = targets.find((t) => t.kind === input?.kind && t.record.id === input?.id);
    if (!target) throw new NotFoundException('No encontramos esa compra o gasto en la sucursal.');
    if (target.record.cfdiUuid) {
      throw new ConflictException('Esa compra o gasto ya tiene su factura.');
    }
    if (Math.abs(target.match.totalCents - record.totalCents) > TOLERANCE_CENTS) {
      throw new BadRequestException('El total de la factura no coincide con el de la compra o gasto.');
    }
    this.attach(session, record, target);
    return { linked: target.match };
  }

  unlink(session: SessionContext, recordId: string) {
    const { record, targets } = this.find(session, recordId);
    const target = this.linkedTarget(record, targets);
    if (!target) throw new ConflictException('Esta factura no está ligada.');
    // El IVA llegó con la factura: sin ella no se acredita
    target.record.cfdiUuid = null;
    target.record.taxCents = 0;
    record.linkedTo = null;
    record.linkedPurchaseRef = null;
    record.classification = 'vigente';
    record.differenceNotes = '';
    this.audit(session, record, 'accounting.invoice_unlinked', `Se separó de ${target.match.label}`);
    return { unlinked: target.match };
  }

  /** La factura no estaba capturada: crea su gasto, pendiente de pago */
  createExpense(session: SessionContext, recordId: string, categoryId: unknown) {
    const { record, branch, targets } = this.find(session, recordId);
    this.assertLinkable(record, targets);
    const orgId = session.organization.id;
    const supplier = (this.db.suppliersByOrg[orgId] ?? []).find(
      (s) => s.rfc?.toUpperCase() === record.issuerRfc,
    );
    const { expense } = this.expenses.create(
      orgId,
      branch.id,
      {
        description: `Factura de ${record.issuerName || record.issuerRfc}`.slice(0, 120),
        amountCents: record.totalCents,
        taxCents: record.ivaCents,
        categoryId: String(categoryId ?? ''),
        expenseDate: record.issueDate,
        supplierId: supplier?.id ?? null,
        supplierName: supplier?.name ?? record.issuerName,
        documentType: 'factura',
        documentRef: record.uuid,
      },
      { userId: session.user.id, fullName: session.user.fullName },
    );
    const target = this.targets(branch).find((t) => t.kind === 'gasto' && t.record.id === expense.id)!;
    this.attach(session, record, target);
    return { linked: target.match };
  }

  private audit(session: SessionContext, record: CfdiVaultRecord, action: string, reason: string) {
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: record.branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action,
      targetType: 'cfdi_vault_record',
      targetId: record.id,
      reason,
    });
  }
}
