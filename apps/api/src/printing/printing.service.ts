import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  buildEscPosTemplate,
  type BranchContingencyPolicy,
  type PaperWidthMm,
  type PrintAgentPairing,
  type PrintDestination,
  type PrintJobRecord,
  type PrinterConnectionMode,
  type PrinterDeviceConfig,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

export interface PairAgentInput {
  deviceName: string;
}

export interface UpsertPrinterInput {
  id?: string;
  name: string;
  destination: PrintDestination;
  paperWidthMm: PaperWidthMm;
  copies: number;
  physicalModel: string;
  connectionMode: PrinterConnectionMode;
  portOrQueue: string;
  allowed?: boolean;
  connected?: boolean;
  hardwareVerified?: boolean;
  verifiedNotes?: string;
}

export interface EnqueuePrintJobInput {
  printerId: string;
  documentTitle: string;
  orderFolio?: string;
  lines: Array<{ label: string; right?: string; note?: string }>;
  footerLines?: string[];
  simulateNoConfirmation?: boolean;
}

export interface UpdateContingencyPolicyInput {
  authorizedCashDeviceId: string;
  authorizedCashDeviceLabel: string;
  allowOnlyCashWhenOffline?: boolean;
}

@Injectable()
export class PrintingService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  getBranchPrintingState(organizationId: string, branchId: string) {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada en tu empresa.');

    const db = this.store.getRawDatabase();
    const pairings = (db.printPairingsByBranch[branchId] ?? []).filter(
      (p) => p.organizationId === organizationId,
    );
    const printers = (db.printersByBranch[branchId] ?? []).filter(
      (p) => p.organizationId === organizationId,
    );
    const jobs = (db.printJobsByBranch[branchId] ?? []).filter(
      (j) => j.organizationId === organizationId,
    );
    const policy: BranchContingencyPolicy =
      db.contingencyPolicyByBranch[branchId] ?? {
        organizationId,
        branchId,
        authorizedCashDeviceId: 'CAJA-WIN-PRINCIPAL',
        authorizedCashDeviceLabel: 'PC Caja Principal (Windows)',
        allowOnlyCashWhenOffline: true,
        blockCardSimulationWhenOffline: true,
        updatedAt: new Date().toISOString(),
      };

    return {
      branchId,
      pairings,
      printers,
      jobs,
      policy,
    };
  }

  pairWindowsAgent(
    organizationId: string,
    branchId: string,
    input: PairAgentInput,
    actor: { userId: string; fullName: string },
  ): { pairing: PrintAgentPairing; pairingSecretOnce: string } {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada en tu empresa.');

    const deviceName = (input.deviceName ?? '').trim();
    if (deviceName.length < 2) {
      throw new BadRequestException(
        'Indica el nombre del equipo Windows a emparejar (mín. 2 caracteres).',
      );
    }

    const rawSecret = `mn-win-${crypto.randomBytes(16).toString('hex')}`;
    const fingerprint = crypto
      .createHash('sha256')
      .update(rawSecret)
      .digest('hex')
      .slice(0, 12);
    const now = new Date().toISOString();

    const pairing: PrintAgentPairing = {
      id: `pair-${Date.now().toString(36)}`,
      organizationId,
      branchId,
      deviceName,
      osPlatform: 'windows',
      tokenFingerprint: fingerprint,
      status: 'emparejado',
      pairedBy: actor.fullName,
      pairedAt: now,
      lastHeartbeatAt: now,
    };

    const db = this.store.getRawDatabase();
    db.printPairingsByBranch[branchId] = [
      pairing,
      ...(db.printPairingsByBranch[branchId] ?? []),
    ];

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'printing.agent_paired',
      targetType: 'print_agent',
      targetId: pairing.id,
      reason: `Agente Windows emparejado: ${deviceName} (huella ${fingerprint})`,
    });

    return { pairing, pairingSecretOnce: rawSecret };
  }

  upsertPrinter(
    organizationId: string,
    branchId: string,
    input: UpsertPrinterInput,
    actor: { userId: string; fullName: string },
  ): { printer: PrinterDeviceConfig } {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada en tu empresa.');

    const name = (input.name ?? '').trim();
    if (name.length < 2) {
      throw new BadRequestException('Escribe un nombre válido para la impresora.');
    }
    const paperWidthMm: PaperWidthMm = input.paperWidthMm === 58 ? 58 : 80;
    const copies = Math.min(5, Math.max(1, Math.round(Number(input.copies) || 1)));

    const db = this.store.getRawDatabase();
    const list = db.printersByBranch[branchId] ?? [];
    const existing = input.id ? list.find((p) => p.id === input.id) : null;
    const now = new Date().toISOString();

    const saved: PrinterDeviceConfig = {
      id: existing?.id ?? `prn-${Date.now().toString(36)}`,
      organizationId,
      branchId,
      name,
      destination: input.destination,
      paperWidthMm,
      copies,
      physicalModel: (input.physicalModel ?? '').trim() || 'Modelo genérico ESC/POS',
      connectionMode: input.connectionMode ?? 'windows_spooler',
      portOrQueue: (input.portOrQueue ?? '').trim() || 'USB001',
      allowed: input.allowed ?? true,
      connected: input.connected ?? true,
      hardwareVerified: Boolean(input.hardwareVerified),
      verifiedNotes: (input.verifiedNotes ?? '').trim(),
      updatedAt: now,
    };

    db.printersByBranch[branchId] = existing
      ? list.map((p) => (p.id === existing.id ? saved : p))
      : [...list, saved];

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'printing.printer_saved',
      targetType: 'printer',
      targetId: saved.id,
      reason: `Impresora ${saved.name} (${saved.paperWidthMm}mm, ${saved.copies} copia(s), ${saved.connected ? 'conectada' : 'desconectada'})`,
    });

    return { printer: saved };
  }

  enqueuePrintJob(
    organizationId: string,
    branchId: string,
    input: EnqueuePrintJobInput,
    actor: { userId: string; fullName: string },
  ): { job: PrintJobRecord } {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada en tu empresa.');
    const org = this.store.findOrganizationById(organizationId);

    const db = this.store.getRawDatabase();
    const printer = (db.printersByBranch[branchId] ?? []).find(
      (p) => p.id === input.printerId && p.organizationId === organizationId,
    );
    if (!printer || !printer.allowed) {
      throw new BadRequestException(
        'La impresora seleccionada no está en la lista de impresoras permitidas.',
      );
    }

    const template = buildEscPosTemplate({
      paperWidthMm: printer.paperWidthMm,
      destination: printer.destination,
      organizationName: org?.name ?? 'Mesa Norte',
      branchName: branch.name,
      documentTitle: input.documentTitle || 'DOCUMENTO',
      folio: input.orderFolio || 'S/F',
      lines: input.lines?.length ? input.lines : [{ label: 'Prueba de impresión' }],
      footerLines: input.footerLines,
      isReprint: false,
      reprintCount: 0,
      copyIndex: 1,
      totalCopies: printer.copies,
    });

    const now = new Date().toISOString();
    let status: PrintJobRecord['status'] = 'impreso';
    let lastError: string | null = null;
    let confirmedAt: string | null = now;

    if (!printer.connected) {
      status = 'error';
      lastError = `Impresora «${printer.name}» desconectada. Trabajo conservado en cola persistente.`;
      confirmedAt = null;
    } else if (input.simulateNoConfirmation) {
      status = 'estado_incierto';
      lastError =
        'Sin confirmación del puerto de impresión. Revisa físicamente el ticket antes de reimprimir.';
      confirmedAt = null;
    }

    const job: PrintJobRecord = {
      id: `pjob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      organizationId,
      branchId,
      printerId: printer.id,
      printerName: printer.name,
      destination: printer.destination,
      paperWidthMm: printer.paperWidthMm,
      copies: printer.copies,
      documentTitle: input.documentTitle || 'DOCUMENTO',
      orderFolio: input.orderFolio ?? null,
      isReprint: false,
      reprintCount: 0,
      status,
      escposBase64: template.escposBase64,
      previewText: template.previewText,
      attempts: 1,
      lastError,
      createdBy: actor.fullName,
      createdAt: now,
      updatedAt: now,
      confirmedAt,
    };

    db.printJobsByBranch[branchId] = [job, ...(db.printJobsByBranch[branchId] ?? [])];
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'printing.job_enqueued',
      targetType: 'print_job',
      targetId: job.id,
      reason: `Impresión ${job.destination} (${job.paperWidthMm}mm) en ${printer.name}: ${job.status}`,
    });

    return { job };
  }

  retryOrConfirmJob(
    organizationId: string,
    branchId: string,
    jobId: string,
    mode: 'retry' | 'confirm_printed',
    actor: { userId: string; fullName: string },
  ): { job: PrintJobRecord } {
    const db = this.store.getRawDatabase();
    const job = (db.printJobsByBranch[branchId] ?? []).find(
      (j) => j.id === jobId && j.organizationId === organizationId,
    );
    if (!job) throw new NotFoundException('Trabajo de impresión no encontrado.');

    const now = new Date().toISOString();
    if (mode === 'confirm_printed') {
      job.status = 'impreso';
      job.lastError = null;
      job.confirmedAt = now;
      job.updatedAt = now;
    } else {
      const printer = (db.printersByBranch[branchId] ?? []).find(
        (p) => p.id === job.printerId,
      );
      job.attempts += 1;
      if (!printer || !printer.connected) {
        job.status = 'error';
        job.lastError = `Impresora «${job.printerName}» sigue desconectada.`;
      } else {
        job.status = 'impreso';
        job.lastError = null;
        job.confirmedAt = now;
      }
      job.updatedAt = now;
    }

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: `printing.job_${mode}`,
      targetType: 'print_job',
      targetId: job.id,
      reason: `Resolución de trabajo ${job.id}: ${job.status}`,
    });

    return { job };
  }

  reprintJobMarked(
    organizationId: string,
    branchId: string,
    jobId: string,
    actor: { userId: string; fullName: string },
  ): { job: PrintJobRecord } {
    const db = this.store.getRawDatabase();
    const original = (db.printJobsByBranch[branchId] ?? []).find(
      (j) => j.id === jobId && j.organizationId === organizationId,
    );
    if (!original) throw new NotFoundException('Trabajo original no encontrado.');

    const printer = (db.printersByBranch[branchId] ?? []).find(
      (p) => p.id === original.printerId,
    );
    if (!printer || !printer.allowed) {
      throw new BadRequestException('La impresora ya no está permitida.');
    }

    const branch = this.store.findBranchScoped(organizationId, branchId);
    const org = this.store.findOrganizationById(organizationId);
    const nextReprintCount = original.reprintCount + 1;
    original.reprintCount = nextReprintCount;

    const extractedLines = original.previewText
      .split('\n')
      .filter((l) => !l.startsWith('---') && !l.includes('REIMPRESION') && !l.includes('ANCHO '))
      .slice(3)
      .map((l) => ({ label: l.trim() }))
      .filter((l) => l.label.length > 0);

    const template = buildEscPosTemplate({
      paperWidthMm: printer.paperWidthMm,
      destination: original.destination,
      organizationName: org?.name ?? 'Mesa Norte',
      branchName: branch?.name ?? branchId,
      documentTitle: original.documentTitle,
      folio: original.orderFolio ?? 'S/F',
      lines: extractedLines.length ? extractedLines : [{ label: 'Contenido reimpreso' }],
      isReprint: true,
      reprintCount: nextReprintCount,
      copyIndex: 1,
      totalCopies: printer.copies,
    });

    const now = new Date().toISOString();
    const reprintJob: PrintJobRecord = {
      ...original,
      id: `pjob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      isReprint: true,
      reprintCount: nextReprintCount,
      status: printer.connected ? 'impreso' : 'error',
      escposBase64: template.escposBase64,
      previewText: template.previewText,
      attempts: 1,
      lastError: printer.connected
        ? null
        : `Impresora «${printer.name}» desconectada durante reimpresión.`,
      createdBy: actor.fullName,
      createdAt: now,
      updatedAt: now,
      confirmedAt: printer.connected ? now : null,
    };

    db.printJobsByBranch[branchId] = [
      reprintJob,
      ...(db.printJobsByBranch[branchId] ?? []),
    ];

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'printing.job_reprinted',
      targetType: 'print_job',
      targetId: reprintJob.id,
      reason: `Reimpresión marcada #${nextReprintCount} de ${original.documentTitle}`,
    });

    return { job: reprintJob };
  }

  updateContingencyPolicy(
    organizationId: string,
    branchId: string,
    input: UpdateContingencyPolicyInput,
    actor: { userId: string; fullName: string },
  ): { policy: BranchContingencyPolicy } {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada en tu empresa.');

    const deviceId = (input.authorizedCashDeviceId ?? '').trim();
    if (deviceId.length < 2) {
      throw new BadRequestException(
        'Indica un identificador válido para el dispositivo autorizado de caja.',
      );
    }

    const policy: BranchContingencyPolicy = {
      organizationId,
      branchId,
      authorizedCashDeviceId: deviceId,
      authorizedCashDeviceLabel:
        (input.authorizedCashDeviceLabel ?? '').trim() || deviceId,
      allowOnlyCashWhenOffline: input.allowOnlyCashWhenOffline ?? true,
      // Regla obligatoria: nunca simular aprobación bancaria sin conexión
      blockCardSimulationWhenOffline: true,
      updatedAt: new Date().toISOString(),
    };

    const db = this.store.getRawDatabase();
    db.contingencyPolicyByBranch[branchId] = policy;
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'contingency.policy_updated',
      targetType: 'branch_contingency_policy',
      targetId: branchId,
      reason: `Dispositivo autorizado de caja en contingencia: ${policy.authorizedCashDeviceLabel} (solo efectivo)`,
    });

    return { policy };
  }
}
