import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import type {
  PortfolioAccountDocument,
  PortfolioAgingBuckets,
  PortfolioDirection,
  PortfolioOverviewResponse,
  PortfolioUnappliedPayment,
  SessionContext,
} from '@mesa-norte/contracts';
import { expenseDateOf } from '../finance/operation-entries';
import { TreasuryService } from '../finance/treasury.service';
import { localDate } from '../finance/bank-ledger';
import { TenantStoreService } from '../store/tenant-store.service';

export interface CreatePortfolioDocumentInput {
  direction: PortfolioDirection;
  counterpartyName: string;
  counterpartyRfc?: string;
  reference: string;
  issueDate: string;
  dueDate: string;
  originalAmountCents: number;
  creditLimitCents?: number | null;
  fiscalUuid?: string | null;
}

export interface ApplyPortfolioMovementInput {
  documentId: string;
  kind: 'pago' | 'nota_credito';
  amountCents: number;
  reference?: string;
}

export interface RegisterUnappliedPaymentInput {
  direction: PortfolioDirection;
  counterpartyName: string;
  amountCents: number;
  paymentDate: string;
  reference?: string;
}

function emptyBuckets(): PortfolioAgingBuckets {
  return { currentCents: 0, days1to30Cents: 0, days31to60Cents: 0, over60Cents: 0 };
}

function addAging(buckets: PortfolioAgingBuckets, doc: PortfolioAccountDocument, todayIso: string): void {
  if (doc.balanceCents <= 0) return;
  const dueMs = Date.parse(`${doc.dueDate}T00:00:00Z`);
  const nowMs = Date.parse(`${todayIso}T00:00:00Z`);
  const daysOver = Math.floor((nowMs - dueMs) / 86_400_000);
  if (daysOver <= 0) buckets.currentCents += doc.balanceCents;
  else if (daysOver <= 30) buckets.days1to30Cents += doc.balanceCents;
  else if (daysOver <= 60) buckets.days31to60Cents += doc.balanceCents;
  else buckets.over60Cents += doc.balanceCents;
}

@Injectable()
export class PortfolioService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(TreasuryService) private readonly treasury: TreasuryService,
  ) {}

  private assertAccess(session: SessionContext): void {
    if (
      session.role !== 'owner' &&
      session.role !== 'manager' &&
      session.role !== 'accounting'
    ) {
      throw new ForbiddenException(
        'Solo Dueño, Gerente o Contador autorizado pueden gestionar la cartera.',
      );
    }
  }

  private ensureCollections(orgId: string) {
    const db = this.store.getRawDatabase();
    db.portfolioDocumentsByOrg = db.portfolioDocumentsByOrg ?? {};
    db.portfolioUnappliedByOrg = db.portfolioUnappliedByOrg ?? {};
    db.portfolioDocumentsByOrg[orgId] = db.portfolioDocumentsByOrg[orgId] ?? [];
    db.portfolioUnappliedByOrg[orgId] = db.portfolioUnappliedByOrg[orgId] ?? [];
    return {
      documents: db.portfolioDocumentsByOrg[orgId]!,
      unapplied: db.portfolioUnappliedByOrg[orgId]!,
    };
  }

  /** Lo que de verdad se debe y nos deben: ventas a cuenta, compras a crédito y gastos sin pagar */
  private operationDocuments(session: SessionContext, today: string): PortfolioAccountDocument[] {
    const db = this.store.getRawDatabase();
    const orgId = session.organization.id;
    const suppliers = db.suppliersByOrg[orgId] ?? [];
    const document = (
      data: Pick<
        PortfolioAccountDocument,
        'id' | 'direction' | 'counterpartyName' | 'reference' | 'issueDate' | 'dueDate' | 'originalAmountCents' | 'source'
      > &
        Partial<PortfolioAccountDocument>,
    ): PortfolioAccountDocument => {
      const paid = data.paidAmountCents ?? 0;
      return {
        organizationId: orgId,
        counterpartyRfc:
          suppliers.find((s) => s.name.toLowerCase() === data.counterpartyName.toLowerCase())?.rfc ?? '',
        creditNotesCents: 0,
        creditLimitCents: null,
        fiscalUuid: null,
        createdBy: 'Restia (automático)',
        createdAt: `${data.issueDate}T12:00:00.000Z`,
        ...data,
        paidAmountCents: paid,
        balanceCents: data.originalAmountCents - paid,
        status: data.dueDate < today ? 'vencida' : paid > 0 ? 'parcial' : 'abierta',
      };
    };
    const documents = this.treasury
      .receivables(
        orgId,
        session.allowedBranches.map((b) => b.id),
      )
      .rows.filter((r) => r.channel === 'cliente' && r.status === 'por_cobrar')
      .map((r) => {
        const [name = '', ...rest] = r.reference.split(' · ');
        return document({
          id: r.id,
          direction: 'cxc',
          source: 'cliente',
          counterpartyName: name,
          reference: rest.join(' · '),
          issueDate: r.date,
          dueDate: r.dueDate,
          originalAmountCents: r.grossCents,
        });
      });
    for (const branch of session.allowedBranches) {
      const purchases = new Map((db.purchasesByBranch[branch.id] ?? []).map((p) => [p.id, p]));
      for (const r of db.arApByBranch[branch.id] ?? []) {
        if (r.kind !== 'por_pagar' || r.amountCents <= r.settledCents) continue;
        documents.push(
          document({
            id: r.id,
            direction: 'cxp',
            source: r.purchaseId ? 'compra' : 'por_pagar',
            counterpartyName: r.counterparty,
            reference: purchases.get(r.purchaseId ?? '')?.invoiceRef ?? r.description,
            issueDate: localDate(r.createdAt, branch.timezone),
            dueDate: r.dueDate,
            originalAmountCents: r.amountCents,
            paidAmountCents: r.settledCents,
            fiscalUuid: purchases.get(r.purchaseId ?? '')?.cfdiUuid ?? null,
          }),
        );
      }
      for (const e of db.expensesByBranch[branch.id] ?? []) {
        if (e.status === 'pagado') continue;
        documents.push(
          document({
            id: e.id,
            direction: 'cxp',
            source: 'gasto',
            counterpartyName: e.supplierName || e.description,
            reference: e.description,
            issueDate: expenseDateOf(e, branch.timezone),
            dueDate: e.dueDate,
            originalAmountCents: e.amountCents,
            fiscalUuid: e.cfdiUuid ?? null,
          }),
        );
      }
    }
    return documents.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }

  getOverview(
    session: SessionContext,
    requestId = 'req-port-ov',
  ): PortfolioOverviewResponse {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const { documents: captured, unapplied } = this.ensureCollections(orgId);
    const todayIso = this.treasury.today(orgId);
    const documents = [...this.operationDocuments(session, todayIso), ...captured];
    const agingCxc = emptyBuckets();
    const agingCxp = emptyBuckets();

    for (const d of documents) {
      if (d.direction === 'cxc') addAging(agingCxc, d, todayIso);
      else addAging(agingCxp, d, todayIso);
    }

    return {
      requestId,
      organizationId: orgId,
      documents,
      unappliedPayments: unapplied,
      totalReceivableCents: documents
        .filter((d) => d.direction === 'cxc')
        .reduce((s, d) => s + d.balanceCents, 0),
      totalPayableCents: documents
        .filter((d) => d.direction === 'cxp')
        .reduce((s, d) => s + d.balanceCents, 0),
      totalUnappliedCents: unapplied
        .filter((u) => u.status === 'no_aplicado')
        .reduce((s, u) => s + u.amountCents, 0),
      agingCxc,
      agingCxp,
    };
  }

  createDocument(
    session: SessionContext,
    input: CreatePortfolioDocumentInput,
  ): { document: PortfolioAccountDocument } {
    this.assertAccess(session);
    const orig = Math.round(Number(input.originalAmountCents || 0));
    if (orig <= 0) {
      throw new BadRequestException('El monto original debe ser mayor a 0.');
    }
    const { documents } = this.ensureCollections(session.organization.id);
    const doc: PortfolioAccountDocument = {
      id: `pdoc-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      direction: input.direction,
      counterpartyName: input.counterpartyName.trim(),
      counterpartyRfc: (input.counterpartyRfc ?? '').trim().toUpperCase(),
      reference: input.reference.trim(),
      issueDate: input.issueDate,
      dueDate: input.dueDate,
      originalAmountCents: orig,
      paidAmountCents: 0,
      creditNotesCents: 0,
      balanceCents: orig,
      creditLimitCents:
        typeof input.creditLimitCents === 'number' ? Math.round(input.creditLimitCents) : null,
      status: 'abierta',
      fiscalUuid: input.fiscalUuid?.trim().toUpperCase() || null,
      createdBy: session.user.fullName,
      createdAt: new Date().toISOString(),
    };
    documents.unshift(doc);
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'portfolio.document_created',
      targetType: 'portfolio_document',
      targetId: doc.id,
      reason: `${doc.direction.toUpperCase()} ${doc.reference} por $${(orig / 100).toFixed(2)}`,
    });
    return { document: doc };
  }

  applyMovement(
    session: SessionContext,
    input: ApplyPortfolioMovementInput,
  ): { document: PortfolioAccountDocument } {
    this.assertAccess(session);
    const amount = Math.round(Number(input.amountCents || 0));
    if (amount <= 0) {
      throw new BadRequestException('El importe del movimiento debe ser mayor a 0.');
    }
    const { documents } = this.ensureCollections(session.organization.id);
    const doc = documents.find((d) => d.id === input.documentId);
    if (!doc) throw new NotFoundException('Documento de cartera no encontrado.');
    if (amount > doc.balanceCents) {
      throw new BadRequestException(
        `El movimiento excede el saldo actual ($${(doc.balanceCents / 100).toFixed(2)}).`,
      );
    }

    if (input.kind === 'pago') {
      doc.paidAmountCents += amount;
    } else {
      doc.creditNotesCents += amount;
    }
    doc.balanceCents = Math.max(
      0,
      doc.originalAmountCents - doc.paidAmountCents - doc.creditNotesCents,
    );
    doc.status = doc.balanceCents === 0 ? 'liquidada' : 'parcial';

    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: `portfolio.${input.kind}_applied`,
      targetType: 'portfolio_document',
      targetId: doc.id,
      reason: `${input.kind} $${(amount / 100).toFixed(2)} aplicado a ${doc.reference}. Saldo: $${(doc.balanceCents / 100).toFixed(2)}`,
    });
    return { document: doc };
  }

  registerUnappliedPayment(
    session: SessionContext,
    input: RegisterUnappliedPaymentInput,
  ): { payment: PortfolioUnappliedPayment } {
    this.assertAccess(session);
    const amount = Math.round(Number(input.amountCents || 0));
    if (amount <= 0) {
      throw new BadRequestException('El monto del pago debe ser mayor a 0.');
    }
    const { unapplied } = this.ensureCollections(session.organization.id);
    const payment: PortfolioUnappliedPayment = {
      id: `pup-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      direction: input.direction,
      counterpartyName: input.counterpartyName.trim(),
      amountCents: amount,
      paymentDate: input.paymentDate,
      reference: (input.reference ?? '').trim(),
      appliedToDocumentId: null,
      status: 'no_aplicado',
      createdAt: new Date().toISOString(),
    };
    unapplied.unshift(payment);
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'portfolio.unapplied_payment_registered',
      targetType: 'portfolio_unapplied_payment',
      targetId: payment.id,
      reason: `Pago no aplicado de $${(amount / 100).toFixed(2)} (${payment.counterpartyName})`,
    });
    return { payment };
  }
}
