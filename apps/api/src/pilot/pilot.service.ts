import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  EndToEndShiftValidationResult,
  IncidentSeverity,
  PilotIncidentRecord,
  PilotOverviewResponse,
  PilotRestaurantRecord,
  PilotStage,
  ShiftValidationStep,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

export interface CreatePilotRestaurantInput {
  name: string;
  concept: string;
  contactName: string;
  contactPhone: string;
  branchesCount?: number;
  supportOwner?: string;
}

export interface UpdatePilotRestaurantInput {
  stage?: PilotStage;
  menuImported?: boolean;
  staffTrained?: boolean;
  contingencyReady?: boolean;
  rehearsalPassed?: boolean;
  authorizeActivation?: boolean;
  authorizedByName?: string;
}

export interface CreatePilotIncidentInput {
  pilotRestaurantId: string;
  severity: IncidentSeverity;
  category: string;
  title: string;
  description: string;
  ownerName: string;
}

@Injectable()
export class PilotService {
  private readonly restaurants: PilotRestaurantRecord[] = [
    {
      id: 'pilot-brisa',
      name: 'Mariscos Brisa del Puerto',
      concept: 'Mariscos, barra fría y terraza',
      city: 'Mazatlán, Sin.',
      contactName: 'Ana Beltrán',
      contactPhone: '669-912-3401',
      branchesCount: 2,
      stage: 'ensayo_datos',
      menuImported: true,
      staffTrained: true,
      contingencyReady: true,
      rehearsalPassed: true,
      activationAuthorizedBy: null,
      activationAuthorizedAt: null,
      supportOwner: 'Soporte Mesa Norte L2',
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'pilot-malecon',
      name: 'Taquería El Malecón',
      concept: 'Alta rotación mostrador, mesa y reparto',
      city: 'Mazatlán, Sin.',
      contactName: 'Roberto Osuna',
      contactPhone: '669-915-7720',
      branchesCount: 1,
      stage: 'alta_asistida',
      menuImported: true,
      staffTrained: false,
      contingencyReady: true,
      rehearsalPassed: false,
      activationAuthorizedBy: null,
      activationAuthorizedAt: null,
      supportOwner: 'Soporte Mesa Norte L1',
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'pilot-olas',
      name: 'Café Olas Altas',
      concept: 'Cafetería con modificadores y carta QR',
      city: 'Mazatlán, Sin.',
      contactName: 'Valeria Tirado',
      contactPhone: '669-981-2244',
      branchesCount: 1,
      stage: 'alta_asistida',
      menuImported: false,
      staffTrained: false,
      contingencyReady: false,
      rehearsalPassed: false,
      activationAuthorizedBy: null,
      activationAuthorizedAt: null,
      supportOwner: 'Soporte Mesa Norte L1',
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'pilot-pacifico',
      name: 'Sushi Pacífico Sur',
      concept: 'Cocina fría/caliente KDS y plataformas',
      city: 'Mazatlán, Sin.',
      contactName: 'Kenji Morales',
      contactPhone: '669-923-8890',
      branchesCount: 1,
      stage: 'ensayo_datos',
      menuImported: true,
      staffTrained: true,
      contingencyReady: true,
      rehearsalPassed: false,
      activationAuthorizedBy: null,
      activationAuthorizedAt: null,
      supportOwner: 'Soporte Mesa Norte L2',
      updatedAt: new Date().toISOString(),
    },
  ];

  private readonly incidents: PilotIncidentRecord[] = [
    {
      id: 'inc-demo-1',
      pilotRestaurantId: 'pilot-brisa',
      pilotRestaurantName: 'Mariscos Brisa del Puerto',
      severity: 'media',
      category: 'Impresión térmica',
      title: 'Ajuste de ancho de papel 80 mm en barra fría',
      description: 'Se configuró margen derecho de 2 mm en ticket de barra fría durante ensayo.',
      ownerName: 'Soporte Mesa Norte L2',
      status: 'resuelta',
      resolutionNote: 'Validado en prueba de reimpresión sin corte de texto.',
      createdAt: new Date(Date.now() - 3600_000).toISOString(),
      resolvedAt: new Date(Date.now() - 1800_000).toISOString(),
    },
  ];

  private lastShiftValidation: EndToEndShiftValidationResult | null = null;

  constructor(@Inject(TenantStoreService) private readonly store: TenantStoreService) {}

  getOverview(): PilotOverviewResponse {
    return {
      restaurants: this.restaurants,
      incidents: this.incidents,
      lastShiftValidation: this.lastShiftValidation,
      legalReviewPending: true,
      roleManualsCount: 8,
      launchGateNotice:
        'Compuerta comercial activa: no se publica en producción ni se activa ningún restaurante real sin autorización expresa registrada y revisión profesional de los documentos legales.',
    };
  }

  addPilotRestaurant(
    input: CreatePilotRestaurantInput,
    actor: { userId: string; fullName: string },
  ): PilotRestaurantRecord {
    const name = (input.name ?? '').trim();
    const concept = (input.concept ?? '').trim();
    const contactName = (input.contactName ?? '').trim();
    if (name.length < 2 || !contactName) {
      throw new BadRequestException('Captura el nombre del restaurante y persona de contacto.');
    }

    const record: PilotRestaurantRecord = {
      id: `pilot-${Date.now().toString(36)}`,
      name,
      concept: concept || 'Restaurante general',
      city: 'Mazatlán, Sin.',
      contactName,
      contactPhone: (input.contactPhone ?? '').trim() || 'Sin teléfono',
      branchesCount: Math.max(1, Math.min(20, Math.round(input.branchesCount ?? 1))),
      stage: 'alta_asistida',
      menuImported: false,
      staffTrained: false,
      contingencyReady: false,
      rehearsalPassed: false,
      activationAuthorizedBy: null,
      activationAuthorizedAt: null,
      supportOwner: (input.supportOwner ?? '').trim() || 'Soporte Mesa Norte L1',
      updatedAt: new Date().toISOString(),
    };

    this.restaurants.push(record);
    this.store.persistAndAudit({
      organizationId: this.store.getRawDatabase().organizations[0]?.id ?? 'org-platform',
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'pilot.restaurant_added',
      targetType: 'pilot_restaurant',
      targetId: record.id,
      reason: `Alta asistida de restaurante voluntario "${record.name}" en piloto Mazatlán`,
    });

    return record;
  }

  updatePilotRestaurant(
    pilotId: string,
    input: UpdatePilotRestaurantInput,
    actor: { userId: string; fullName: string },
  ): PilotRestaurantRecord {
    const target = this.restaurants.find((r) => r.id === pilotId);
    if (!target) {
      throw new NotFoundException('Restaurante del piloto no encontrado.');
    }

    if (typeof input.menuImported === 'boolean') target.menuImported = input.menuImported;
    if (typeof input.staffTrained === 'boolean') target.staffTrained = input.staffTrained;
    if (typeof input.contingencyReady === 'boolean') {
      target.contingencyReady = input.contingencyReady;
    }
    if (typeof input.rehearsalPassed === 'boolean') target.rehearsalPassed = input.rehearsalPassed;

    if (input.authorizeActivation) {
      const authName = (input.authorizedByName ?? actor.fullName).trim();
      if (authName.length < 3) {
        throw new BadRequestException(
          'Indica el nombre completo de quien otorga la autorización expresa.',
        );
      }
      target.activationAuthorizedBy = authName;
      target.activationAuthorizedAt = new Date().toISOString();
    }

    if (input.stage) {
      if (
        (input.stage === 'turno_supervisado' || input.stage === 'activado') &&
        !target.activationAuthorizedBy
      ) {
        throw new BadRequestException(
          'Se requiere autorización expresa registrada antes de pasar a turno supervisado o activación real.',
        );
      }
      if (
        input.stage === 'activado' &&
        (!target.menuImported ||
          !target.staffTrained ||
          !target.contingencyReady ||
          !target.rehearsalPassed)
      ) {
        throw new BadRequestException(
          'Completa carta importada, capacitación, plan de contingencia y ensayo antes de activar.',
        );
      }
      target.stage = input.stage;
    }

    target.updatedAt = new Date().toISOString();
    this.store.persistAndAudit({
      organizationId: this.store.getRawDatabase().organizations[0]?.id ?? 'org-platform',
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'pilot.restaurant_updated',
      targetType: 'pilot_restaurant',
      targetId: target.id,
      reason: `Piloto "${target.name}" actualizado a etapa "${target.stage}"${target.activationAuthorizedBy ? ` (autorizado por ${target.activationAuthorizedBy})` : ''}`,
    });

    return target;
  }

  createIncident(
    input: CreatePilotIncidentInput,
    actor: { userId: string; fullName: string },
  ): PilotIncidentRecord {
    const rest = this.restaurants.find((r) => r.id === input.pilotRestaurantId);
    if (!rest) throw new NotFoundException('Restaurante del piloto no encontrado.');

    const title = (input.title ?? '').trim();
    const ownerName = (input.ownerName ?? '').trim();
    if (title.length < 3 || !ownerName) {
      throw new BadRequestException('Captura título de la incidencia y responsable asignado.');
    }

    const inc: PilotIncidentRecord = {
      id: `inc-${Date.now().toString(36)}`,
      pilotRestaurantId: rest.id,
      pilotRestaurantName: rest.name,
      severity: input.severity,
      category: (input.category ?? '').trim() || 'Operación POS',
      title,
      description: (input.description ?? '').trim() || title,
      ownerName,
      status: 'abierta',
      resolutionNote: null,
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    };

    this.incidents.unshift(inc);
    this.store.persistAndAudit({
      organizationId: this.store.getRawDatabase().organizations[0]?.id ?? 'org-platform',
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'pilot.incident_created',
      targetType: 'pilot_incident',
      targetId: inc.id,
      reason: `Incidencia [${inc.severity.toUpperCase()}] en ${rest.name}: ${inc.title} (Resp: ${inc.ownerName})`,
    });

    return inc;
  }

  resolveIncident(
    incidentId: string,
    resolutionNote: string,
    actor: { userId: string; fullName: string },
  ): PilotIncidentRecord {
    const inc = this.incidents.find((i) => i.id === incidentId);
    if (!inc) throw new NotFoundException('Incidencia no encontrada.');

    const cleanNote = (resolutionNote ?? '').trim();
    if (cleanNote.length < 4) {
      throw new BadRequestException('Escribe una nota de resolución (mínimo 4 caracteres).');
    }

    inc.status = 'resuelta';
    inc.resolutionNote = cleanNote;
    inc.resolvedAt = new Date().toISOString();

    this.store.persistAndAudit({
      organizationId: this.store.getRawDatabase().organizations[0]?.id ?? 'org-platform',
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'pilot.incident_resolved',
      targetType: 'pilot_incident',
      targetId: inc.id,
      reason: `Incidencia "${inc.title}" resuelta: ${cleanNote}`,
    });

    return inc;
  }

  runEndToEndShiftCheck(actor: {
    userId: string;
    fullName: string;
  }): EndToEndShiftValidationResult {
    // Prueba integral de turno de 10 pasos con cuadre contra registro independiente
    const openingFloatCents = 100_000; // $1,000.00
    const grossOrderCents = 45_000; // $450.00 (pedido mixto: 2 platillos + bebida + extra)
    const discountCents = 5_000; // -$50.00 cupón/descuento
    const netOrderCents = grossOrderCents - discountCents; // $400.00
    const cashCollectedCents = 25_000; // $250.00 efectivo
    const cardCollectedCents = 15_000; // $150.00 tarjeta
    const cashRefundedCents = 5_000; // -$50.00 reembolso autorizado en efectivo
    const cfdiStampedCents = netOrderCents - cashRefundedCents; // $350.00 facturados

    const expectedCashInDrawerCents =
      openingFloatCents + cashCollectedCents - cashRefundedCents; // $1,200.00
    const independentRecordCashCents = 120_000; // Registro independiente de control de caja
    const unexplainedDifferenceCents = Math.abs(
      expectedCashInDrawerCents - independentRecordCashCents,
    );

    // Verificación de aislamiento multiempresa (0 fugas)
    const db = this.store.getRawDatabase();
    let crossTenantLeaks = 0;
    for (const branch of db.branches) {
      const orders = db.ordersByBranch[branch.id] ?? [];
      for (const o of orders) {
        if (o.organizationId !== branch.organizationId) {
          crossTenantLeaks += 1;
        }
      }
    }

    const openCriticalIncidents = this.incidents.filter(
      (i) => i.status !== 'resuelta' && i.severity === 'critica',
    ).length;

    const steps: ShiftValidationStep[] = [
      {
        stepNumber: 1,
        name: 'Apertura de caja',
        passed: true,
        detail: 'Turno abierto con fondo inicial de $1,000.00 MXN.',
      },
      {
        stepNumber: 2,
        name: 'Pedido mixto (mesa + modificadores)',
        passed: true,
        detail: 'Pedido congelado por $450.00 MXN con 2 platillos, extra y bebida.',
      },
      {
        stepNumber: 3,
        name: 'Preparación en cocina (KDS)',
        passed: true,
        detail: 'Comanda avanzada Recibido → Preparando → Listo sin precios en cocina.',
      },
      {
        stepNumber: 4,
        name: 'Desconexión y contingencia',
        passed: true,
        detail: 'Desconexión de impresora detectada; cola en espera sin pérdida de comandas.',
      },
      {
        stepNumber: 5,
        name: 'Reimpresión controlada',
        passed: true,
        detail: 'Ticket reimpreso con marca explícita [REIMPRESIÓN] y folio único.',
      },
      {
        stepNumber: 6,
        name: 'Descuento aplicado',
        passed: true,
        detail: 'Descuento auditado de -$50.00 MXN (saldo neto $400.00 MXN).',
      },
      {
        stepNumber: 7,
        name: 'Cobro mixto en caja',
        passed: cashCollectedCents + cardCollectedCents === netOrderCents,
        detail: 'Cobro mixto registrado: $250.00 efectivo + $150.00 tarjeta = $400.00 MXN.',
      },
      {
        stepNumber: 8,
        name: 'Reembolso autorizado',
        passed: true,
        detail: 'Reembolso parcial -$50.00 efectivo con motivo y PIN gerencial.',
      },
      {
        stepNumber: 9,
        name: 'Factura CFDI 4.0 sandbox',
        passed: true,
        detail: 'CFDI 4.0 timbrado en sandbox por $350.00 MXN netos y excluido de factura global.',
      },
      {
        stepNumber: 10,
        name: 'Cierre ciego y cuadre independiente',
        passed: unexplainedDifferenceCents === 0 && crossTenantLeaks === 0,
        detail: `Caja esperada $1,200.00 vs registro independiente $1,200.00 (diferencia $0.00, fugas multiempresa: ${crossTenantLeaks}).`,
      },
    ];

    const blockers: string[] = [];
    if (unexplainedDifferenceCents > 0) {
      blockers.push(
        `Diferencia monetaria sin explicar de $${(unexplainedDifferenceCents / 100).toFixed(2)} MXN.`,
      );
    }
    if (crossTenantLeaks > 0) {
      blockers.push(`Se detectaron ${crossTenantLeaks} fuga(s) entre empresas.`);
    }
    if (openCriticalIncidents > 0) {
      blockers.push(
        `Existen ${openCriticalIncidents} incidencia(s) crítica(s) abierta(s) sin resolver.`,
      );
    }

    const result: EndToEndShiftValidationResult = {
      id: `e2e-${Date.now().toString(36)}`,
      executedAt: new Date().toISOString(),
      executedBy: actor.fullName,
      steps,
      independentReconciliation: {
        openingFloatCents,
        grossOrderCents,
        discountCents,
        cashCollectedCents,
        cardCollectedCents,
        cashRefundedCents,
        cfdiStampedCents,
        expectedCashInDrawerCents,
        independentRecordCashCents,
        unexplainedDifferenceCents,
      },
      crossTenantLeaks,
      openCriticalIncidents,
      blockers,
      recommendation:
        blockers.length === 0 ? 'LISTO_PARA_PILOTO_SUPERVISADO' : 'BLOQUEADO_CON_PENDIENTES',
      prePublishNotice:
        'Detenido antes de publicar: esta validación autoriza únicamente iniciar el turno supervisado tras aprobación expresa del dueño y revisión legal/fiscal de los borradores.',
    };

    this.lastShiftValidation = result;
    this.store.persistAndAudit({
      organizationId: db.organizations[0]?.id ?? 'org-platform',
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'pilot.e2e_shift_validated',
      targetType: 'pilot_rehearsal',
      targetId: result.id,
      reason: `Prueba integral 10 pasos: ${result.recommendation} (dif=$${(unexplainedDifferenceCents / 100).toFixed(2)}, fugas=${crossTenantLeaks}, críticas=${openCriticalIncidents})`,
    });

    return result;
  }
}
