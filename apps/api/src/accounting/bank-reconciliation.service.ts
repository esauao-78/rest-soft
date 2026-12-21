import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import type {
  BankCandidateMatchResult,
  BankImportBatchSummary,
  BankReconciliationOverviewResponse,
  BankStatementLine,
  SessionContext,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

export interface ImportBankCsvInput {
  bankAccountId: string;
  fileName?: string;
  csvText: string;
}

export interface ReconcileBridgeSettlementInput {
  lineId: string;
  grossAmountCents: number;
  documentedFeeCents: number;
  matchedRefs?: string[];
  notes?: string;
}

@Injectable()
export class BankReconciliationService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  private assertAccess(session: SessionContext): void {
    if (
      session.role !== 'owner' &&
      session.role !== 'manager' &&
      session.role !== 'accounting'
    ) {
      throw new ForbiddenException(
        'Solo Dueño, Gerente o Contador pueden acceder a Bancos y conciliación.',
      );
    }
  }

  private ensureCollections(orgId: string) {
    const db = this.store.getRawDatabase();
    db.bankStatementLinesByOrg = db.bankStatementLinesByOrg ?? {};
    db.bankImportBatchesByOrg = db.bankImportBatchesByOrg ?? {};
    db.bankStatementLinesByOrg[orgId] = db.bankStatementLinesByOrg[orgId] ?? [];
    db.bankImportBatchesByOrg[orgId] = db.bankImportBatchesByOrg[orgId] ?? [];
    return {
      lines: db.bankStatementLinesByOrg[orgId]!,
      batches: db.bankImportBatchesByOrg[orgId]!,
    };
  }

  getOverview(
    session: SessionContext,
    bankAccountId = 'default',
    requestId = 'req-bank-ov',
  ): BankReconciliationOverviewResponse {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const { lines, batches } = this.ensureCollections(orgId);
    const scoped = lines.filter((l) => l.bankAccountId === bankAccountId);

    return {
      requestId,
      organizationId: orgId,
      bankAccountId,
      lines: scoped,
      batches: batches.filter((b) => b.bankAccountId === bankAccountId),
      pendingCount: scoped.filter((l) => l.status === 'pendiente').length,
      reconciledCount: scoped.filter((l) => l.status === 'conciliado').length,
      ambiguousCount: scoped.filter((l) => l.status === 'revision_ambigua').length,
      totalBridgeResidualCents: scoped.reduce((s, l) => s + l.bridgeResidualCents, 0),
    };
  }

  importCsv(
    session: SessionContext,
    input: ImportBankCsvInput,
  ): {
    batch: BankImportBatchSummary;
    importedLines: BankStatementLine[];
  } {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const bankAccountId = (input.bankAccountId ?? 'default').trim() || 'default';
    const { lines, batches } = this.ensureCollections(orgId);

    const rows = (input.csvText ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (rows.length === 0) {
      throw new BadRequestException('El CSV bancario está vacío.');
    }

    const startIdx = /^fecha|date/i.test(rows[0]!) ? 1 : 0;
    const batchId = `bbatch-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const importedLines: BankStatementLine[] = [];
    let duplicatesSkippedCount = 0;

    for (let i = startIdx; i < rows.length; i += 1) {
      const cols = rows[i]!.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const txDate = cols[0] ?? '';
      const description = cols[1] ?? '';
      const reference = cols[2] ?? '';
      const thirdParty = cols[3] ?? '';
      const amountMxn = Number.parseFloat(cols[4] ?? '0');
      if (!txDate || Number.isNaN(amountMxn)) continue;

      const amountCents = Math.round(amountMxn * 100);
      const dedupKey = `${bankAccountId}|${txDate}|${amountCents}|${reference.toLowerCase()}|${description.toLowerCase()}`;

      if (lines.some((l) => l.dedupKey === dedupKey)) {
        duplicatesSkippedCount += 1;
        continue;
      }

      const line: BankStatementLine = {
        id: `bl-${Date.now().toString(36)}-${i}-${crypto.randomBytes(2).toString('hex')}`,
        organizationId: orgId,
        bankAccountId,
        importBatchId: batchId,
        dedupKey,
        txDate,
        description,
        reference,
        thirdParty,
        amountCents,
        status: 'pendiente',
        matchedGrossCents: 0,
        documentedFeeCents: 0,
        bridgeResidualCents: 0,
        matchedRefs: [],
        notes: '',
        createdAt: new Date().toISOString(),
      };
      lines.unshift(line);
      importedLines.push(line);
    }

    const batch: BankImportBatchSummary = {
      id: batchId,
      organizationId: orgId,
      bankAccountId,
      fileName: input.fileName?.trim() || 'estado-cuenta.csv',
      importedCount: importedLines.length,
      duplicatesSkippedCount,
      importedBy: session.user.fullName,
      importedAt: new Date().toISOString(),
    };
    batches.unshift(batch);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'bank.statement_imported',
      targetType: 'bank_import_batch',
      targetId: batch.id,
      reason: `Importación bancaria: ${batch.importedCount} nuevas, ${batch.duplicatesSkippedCount} duplicadas omitidas`,
    });

    return { batch, importedLines };
  }

  /**
   * Concilia una liquidación bruta (ej. $1,000) menos comisión documentada ($30)
   * contra el depósito real ($970) dejando la cuenta puente en cero ($0).
   */
  reconcileBridgeSettlement(
    session: SessionContext,
    input: ReconcileBridgeSettlementInput,
  ): { line: BankStatementLine } {
    this.assertAccess(session);
    const { lines } = this.ensureCollections(session.organization.id);
    const line = lines.find((l) => l.id === input.lineId);
    if (!line) throw new NotFoundException('Movimiento bancario no encontrado.');

    const gross = Math.round(Number(input.grossAmountCents || 0));
    const fee = Math.round(Number(input.documentedFeeCents || 0));
    if (gross <= 0 || fee < 0) {
      throw new BadRequestException('Importe bruto debe ser > 0 y comisión >= 0.');
    }

    const residual = gross - fee - line.amountCents;
    line.matchedGrossCents = gross;
    line.documentedFeeCents = fee;
    line.bridgeResidualCents = residual;
    line.matchedRefs = input.matchedRefs ?? line.matchedRefs;
    line.status = residual === 0 ? 'conciliado' : 'pendiente';
    line.notes =
      input.notes?.trim() ||
      (residual === 0
        ? `Liquidación conciliada: bruto $${(gross / 100).toFixed(2)} - comisión $${(fee / 100).toFixed(2)} = depósito $${(line.amountCents / 100).toFixed(2)} (cuenta puente $0.00).`
        : `Diferencia pendiente en cuenta puente: $${(residual / 100).toFixed(2)}.`);

    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'bank.bridge_reconciled',
      targetType: 'bank_statement_line',
      targetId: line.id,
      reason: line.notes,
    });

    return { line };
  }

  /**
   * Busca candidatos por fecha e importe exacto.
   * Si existen 2+ candidatos iguales, NO fuerza coincidencia y exige revisión humana.
   */
  findCandidates(
    session: SessionContext,
    bankAccountId: string,
    txDate: string,
    amountCents: number,
  ): BankCandidateMatchResult {
    this.assertAccess(session);
    const { lines } = this.ensureCollections(session.organization.id);
    const matches = lines.filter(
      (l) =>
        l.bankAccountId === bankAccountId &&
        l.txDate === txDate &&
        l.amountCents === amountCents &&
        l.status !== 'conciliado',
    );

    if (matches.length >= 2) {
      for (const m of matches) {
        m.status = 'revision_ambigua';
        m.notes = `Coincidencia ambigua (${matches.length} movimientos iguales): requiere selección humana.`;
      }
      this.store.persistAndAudit();
      return {
        targetAmountCents: amountCents,
        txDate,
        candidateLineIds: matches.map((m) => m.id),
        requiresHumanReview: true,
        reason: `Se encontraron ${matches.length} candidatos iguales; no se fuerza conciliación automática.`,
      };
    }

    return {
      targetAmountCents: amountCents,
      txDate,
      candidateLineIds: matches.map((m) => m.id),
      requiresHumanReview: false,
      reason:
        matches.length === 1
          ? 'Candidato único encontrado.'
          : 'Sin candidatos coincidentes.',
    };
  }
}
