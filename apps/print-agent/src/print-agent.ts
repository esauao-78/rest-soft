import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildEscPosTemplate,
  type PaperWidthMm,
  type PrintDestination,
  type PrintJobRecord,
  type PrinterDeviceConfig,
} from '@mesa-norte/contracts';

export interface AgentPersistedState {
  pairingTokenHash: string | null;
  deviceName: string;
  printers: PrinterDeviceConfig[];
  jobs: PrintJobRecord[];
}

export type PrintDispatchOutcome = 'ok' | 'disconnected' | 'no_confirmation';

export type TransportHandler = (
  printer: PrinterDeviceConfig,
  escposBytes: Buffer,
) => PrintDispatchOutcome;

/**
 * Agente local de impresión ESC/POS para Windows (58 y 80 mm) con:
 * - Emparejamiento seguro por token SHA-256.
 * - Lista blanca de impresoras permitidas.
 * - Cola persistente en disco que sobrevive reinicios del proceso.
 * - Estado incierto cuando el puerto no devuelve confirmación.
 * - Reimpresión marcada explícitamente.
 */
export class WindowsPrintAgent {
  private state: AgentPersistedState;
  private readonly storePath: string | null;
  private transport: TransportHandler;

  constructor(options?: { storePath?: string | null; transport?: TransportHandler }) {
    this.storePath = options?.storePath ?? null;
    this.transport =
      options?.transport ??
      ((printer) => (printer.connected ? 'ok' : 'disconnected'));
    this.state = this.loadState();
  }

  private loadState(): AgentPersistedState {
    if (this.storePath && fs.existsSync(this.storePath)) {
      try {
        const raw = fs.readFileSync(this.storePath, 'utf8');
        return JSON.parse(raw) as AgentPersistedState;
      } catch {
        // fallback estado limpio
      }
    }
    return {
      pairingTokenHash: null,
      deviceName: 'WINDOWS-POS-LOCAL',
      printers: [],
      jobs: [],
    };
  }

  private saveState(): void {
    if (!this.storePath) return;
    fs.mkdirSync(path.dirname(this.storePath), { recursive: true });
    fs.writeFileSync(this.storePath, JSON.stringify(this.state, null, 2), 'utf8');
  }

  setTransport(transport: TransportHandler): void {
    this.transport = transport;
  }

  pair(deviceName: string, rawToken: string): { tokenFingerprint: string } {
    const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
    this.state.pairingTokenHash = hash;
    this.state.deviceName = deviceName.trim() || 'WINDOWS-POS-LOCAL';
    this.saveState();
    return { tokenFingerprint: hash.slice(0, 12) };
  }

  verifyToken(rawToken: string): boolean {
    if (!this.state.pairingTokenHash) return false;
    const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
    return crypto.timingSafeEqual(
      Buffer.from(hash, 'utf8'),
      Buffer.from(this.state.pairingTokenHash, 'utf8'),
    );
  }

  registerAllowedPrinter(printer: PrinterDeviceConfig): void {
    const idx = this.state.printers.findIndex((p) => p.id === printer.id);
    if (idx >= 0) {
      this.state.printers[idx] = printer;
    } else {
      this.state.printers.push(printer);
    }
    this.saveState();
  }

  setPrinterConnected(printerId: string, connected: boolean): void {
    const printer = this.state.printers.find((p) => p.id === printerId);
    if (printer) {
      printer.connected = connected;
      printer.updatedAt = new Date().toISOString();
      this.saveState();
    }
  }

  enqueueJob(params: {
    organizationId: string;
    branchId: string;
    printerId: string;
    organizationName: string;
    branchName: string;
    documentTitle: string;
    folio: string;
    lines: Array<{ label: string; right?: string; note?: string }>;
    footerLines?: string[];
    createdBy: string;
    isReprint?: boolean;
    reprintCount?: number;
  }): PrintJobRecord {
    const printer = this.state.printers.find(
      (p) => p.id === params.printerId && p.allowed,
    );
    if (!printer) {
      throw new Error('Impresora no permitida o no registrada en el agente.');
    }

    const template = buildEscPosTemplate({
      paperWidthMm: printer.paperWidthMm,
      destination: printer.destination,
      organizationName: params.organizationName,
      branchName: params.branchName,
      documentTitle: params.documentTitle,
      folio: params.folio,
      lines: params.lines,
      footerLines: params.footerLines,
      isReprint: params.isReprint,
      reprintCount: params.reprintCount,
      copyIndex: 1,
      totalCopies: printer.copies,
    });

    const now = new Date().toISOString();
    const job: PrintJobRecord = {
      id: `pjob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      organizationId: params.organizationId,
      branchId: params.branchId,
      printerId: printer.id,
      printerName: printer.name,
      destination: printer.destination,
      paperWidthMm: printer.paperWidthMm,
      copies: printer.copies,
      documentTitle: params.documentTitle,
      orderFolio: params.folio,
      isReprint: Boolean(params.isReprint),
      reprintCount: params.reprintCount ?? 0,
      status: 'en_cola',
      escposBase64: template.escposBase64,
      previewText: template.previewText,
      attempts: 0,
      lastError: null,
      createdBy: params.createdBy,
      createdAt: now,
      updatedAt: now,
      confirmedAt: null,
    };

    this.state.jobs.unshift(job);
    this.saveState();
    return this.dispatchJob(job.id);
  }

  dispatchJob(jobId: string): PrintJobRecord {
    const job = this.state.jobs.find((j) => j.id === jobId);
    if (!job) throw new Error('Trabajo de impresión no encontrado.');

    const printer = this.state.printers.find((p) => p.id === job.printerId);
    if (!printer || !printer.allowed) {
      job.status = 'error';
      job.lastError = 'Impresora deshabilitada o no permitida.';
      job.updatedAt = new Date().toISOString();
      this.saveState();
      return job;
    }

    job.attempts += 1;
    job.status = 'imprimiendo';
    const bytes = Buffer.from(job.escposBase64, 'base64');
    const outcome = this.transport(printer, bytes);
    const now = new Date().toISOString();

    if (outcome === 'ok') {
      job.status = 'impreso';
      job.lastError = null;
      job.confirmedAt = now;
    } else if (outcome === 'no_confirmation') {
      job.status = 'estado_incierto';
      job.lastError =
        'Sin confirmación del puerto de impresión. Verifica físicamente el papel antes de reimprimir.';
    } else {
      job.status = 'error';
      job.lastError = `Impresora «${printer.name}» desconectada o sin papel.`;
    }
    job.updatedAt = now;
    this.saveState();
    return job;
  }

  reprintMarked(jobId: string, createdBy: string): PrintJobRecord {
    const original = this.state.jobs.find((j) => j.id === jobId);
    if (!original) throw new Error('Trabajo original no encontrado.');
    const nextReprintCount = original.reprintCount + 1;
    const printer = this.state.printers.find((p) => p.id === original.printerId);
    if (!printer) throw new Error('Impresora no encontrada.');

    const template = buildEscPosTemplate({
      paperWidthMm: printer.paperWidthMm as PaperWidthMm,
      destination: original.destination as PrintDestination,
      organizationName: 'Brisa del Puerto',
      branchName: original.branchId,
      documentTitle: original.documentTitle,
      folio: original.orderFolio ?? 'S/F',
      lines: original.previewText
        .split('\n')
        .filter((l) => !l.startsWith('---') && !l.includes('REIMPRESION'))
        .slice(3, 8)
        .map((l) => ({ label: l.trim() })),
      isReprint: true,
      reprintCount: nextReprintCount,
    });

    const now = new Date().toISOString();
    const reprintJob: PrintJobRecord = {
      ...original,
      id: `pjob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      isReprint: true,
      reprintCount: nextReprintCount,
      status: 'en_cola',
      escposBase64: template.escposBase64,
      previewText: template.previewText,
      attempts: 0,
      lastError: null,
      createdBy,
      createdAt: now,
      updatedAt: now,
      confirmedAt: null,
    };
    this.state.jobs.unshift(reprintJob);
    this.saveState();
    return this.dispatchJob(reprintJob.id);
  }

  listJobs(): PrintJobRecord[] {
    return this.state.jobs;
  }

  listPrinters(): PrinterDeviceConfig[] {
    return this.state.printers;
  }
}
