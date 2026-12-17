import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WindowsPrintAgent } from './print-agent';

describe('WindowsPrintAgent · Fase 07 (ESC/POS 58/80mm, desconexión, reinicio y reimpresión)', () => {
  it('soporta emparejamiento seguro, impresora desconectada, persistencia tras reinicio, estado incierto y reimpresión marcada', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mesa-norte-print-'));
    const storePath = path.join(tmpDir, 'queue.json');

    const agent1 = new WindowsPrintAgent({ storePath });
    const pairing = agent1.pair('CAJA-WIN-01', 'secreto-emparejamiento-2026');
    expect(pairing.tokenFingerprint.length).toBe(12);
    expect(agent1.verifyToken('secreto-emparejamiento-2026')).toBe(true);
    expect(agent1.verifyToken('token-invalido')).toBe(false);

    // Registrar impresora 80mm desconectada inicialmente
    agent1.registerAllowedPrinter({
      id: 'prn-cocina-80',
      organizationId: 'org-brisa',
      branchId: 'branch-brisa-centro',
      name: 'Cocina Térmica 80mm',
      destination: 'cocina',
      paperWidthMm: 80,
      copies: 2,
      physicalModel: 'Epson TM-T20III (pendiente prueba física)',
      connectionMode: 'windows_spooler',
      portOrQueue: 'USB001',
      allowed: true,
      connected: false,
      hardwareVerified: false,
      verifiedNotes: '',
      updatedAt: new Date().toISOString(),
    });

    // 1. Impresora desconectada -> error en cola persistente
    const failedJob = agent1.enqueueJob({
      organizationId: 'org-brisa',
      branchId: 'branch-brisa-centro',
      printerId: 'prn-cocina-80',
      organizationName: 'Brisa del Puerto',
      branchName: 'Sucursal Centro',
      documentTitle: 'COMANDA MESA 3',
      folio: 'BP-0001',
      lines: [{ label: '2x California', note: '1 sin aguacate' }],
      createdBy: 'Ana Beltrán',
    });
    expect(failedJob.status).toBe('error');
    expect(failedJob.previewText).toContain('ANCHO 80MM');
    expect(Buffer.from(failedJob.escposBase64, 'base64')[0]).toBe(0x1b); // ESC @

    // 2. Simular reinicio completo del agente leyendo del mismo archivo persistente
    const agent2 = new WindowsPrintAgent({ storePath });
    expect(agent2.verifyToken('secreto-emparejamiento-2026')).toBe(true);
    expect(agent2.listJobs().length).toBe(1);

    // 3. Simular falta de confirmación -> estado_incierto
    agent2.setPrinterConnected('prn-cocina-80', true);
    agent2.setTransport(() => 'no_confirmation');
    const uncertain = agent2.dispatchJob(failedJob.id);
    expect(uncertain.status).toBe('estado_incierto');

    // 4. Reconectar con confirmación real -> impreso + reimpresión marcada explícitamente
    agent2.setTransport(() => 'ok');
    const printed = agent2.dispatchJob(failedJob.id);
    expect(printed.status).toBe('impreso');

    const reprint = agent2.reprintMarked(failedJob.id, 'Ana Beltrán');
    expect(reprint.status).toBe('impreso');
    expect(reprint.isReprint).toBe(true);
    expect(reprint.reprintCount).toBe(1);
    expect(reprint.previewText).toContain('*** REIMPRESION #1 ***');

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
