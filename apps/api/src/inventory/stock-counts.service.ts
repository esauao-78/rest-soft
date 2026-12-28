import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  convertToBaseUnit,
  tracksStock,
  type InventoryInputUnit,
  type SaveStockCountLine,
  type StockCountRecord,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';
import { InventoryService } from './inventory.service';

interface Actor {
  userId: string;
  fullName: string;
}

const UNITS: readonly InventoryInputUnit[] = ['kg', 'g', 'L', 'ml', 'pza'];
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** Conteo físico: se elige qué contar, se captura con calma y al terminar corrige las existencias */
@Injectable()
export class StockCountsService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
  ) {}

  list(organizationId: string, branchId: string): { counts: StockCountRecord[] } {
    return { counts: this.of(branchId).filter((c) => c.organizationId === organizationId) };
  }

  start(
    organizationId: string,
    branchId: string,
    ingredientIds: unknown,
    actor: Actor,
  ): { count: StockCountRecord } {
    if (this.of(branchId).some((c) => c.status === 'en_curso')) {
      throw new ConflictException('Ya hay un conteo en curso. Termínalo o elimínalo primero.');
    }
    const wanted = new Set(Array.isArray(ingredientIds) ? ingredientIds : []);
    const items = this.ingredients(branchId).filter((i) => wanted.has(i.id) && tracksStock(i));
    if (items.length === 0) {
      throw new BadRequestException('Elige al menos un producto o ingrediente para contar.');
    }
    const count: StockCountRecord = {
      id: `cnt-${crypto.randomUUID()}`,
      organizationId,
      branchId,
      status: 'en_curso',
      createdBy: actor.fullName,
      createdAt: new Date().toISOString(),
      finishedAt: null,
      lines: items.map((i) => ({
        ingredientId: i.id,
        name: i.name,
        category: i.category || 'General',
        baseUnit: i.baseUnit,
        unit: i.baseUnit === 'g' ? 'kg' : i.baseUnit === 'ml' ? 'L' : 'pza',
        stockBase: i.onHandBaseQty,
        countedBase: null,
        update: true,
      })),
    };
    this.all()[branchId] = [count, ...this.of(branchId)];
    this.audit(count, actor, 'started', `Conteo iniciado con ${items.length} artículo(s)`);
    return { count };
  }

  save(
    organizationId: string,
    branchId: string,
    countId: string,
    lines: unknown,
  ): { count: StockCountRecord } {
    const count = this.open(organizationId, branchId, countId);
    const changes = (Array.isArray(lines) ? lines : []) as SaveStockCountLine[];
    // Primero se revisa todo: un dato inválido no deja el conteo a medias
    const ready = changes.map((change) => {
      const line = count.lines.find((l) => l.ingredientId === change?.ingredientId);
      if (!line) throw new NotFoundException('Ese artículo no está en este conteo.');
      if (change.unit !== undefined && !UNITS.includes(change.unit)) {
        throw new BadRequestException('Unidad inválida.');
      }
      const unit = change.unit ?? line.unit;
      let countedBase = line.countedBase;
      if (change.counted === null) countedBase = null;
      else if (change.counted !== undefined) {
        const counted = Number(change.counted);
        if (!Number.isFinite(counted) || counted < 0 || counted > 10_000_000) {
          throw new BadRequestException(`Revisa la cantidad contada de ${line.name}.`);
        }
        countedBase = convertToBaseUnit(counted, unit).baseQty;
      }
      if (convertToBaseUnit(1, unit).baseUnit !== line.baseUnit) {
        throw new BadRequestException(`${line.name} se mide en ${line.baseUnit}.`);
      }
      return { line, change, unit, countedBase };
    });
    for (const { line, change, unit, countedBase } of ready) {
      if (countedBase !== line.countedBase) {
        // Se compara con lo que había al contar: lo que se venda después no altera la diferencia
        const item = this.ingredients(branchId).find((i) => i.id === line.ingredientId);
        if (item) line.stockBase = item.onHandBaseQty;
        line.countedBase = countedBase;
      }
      line.unit = unit;
      if (typeof change.update === 'boolean') line.update = change.update;
    }
    this.store.persistAndAudit();
    return { count };
  }

  finish(
    organizationId: string,
    branchId: string,
    countId: string,
    actor: Actor,
  ): { count: StockCountRecord } {
    const count = this.open(organizationId, branchId, countId);
    if (count.lines.every((l) => l.countedBase === null)) {
      throw new BadRequestException('Captura al menos una cantidad antes de terminar.');
    }
    let adjusted = 0;
    for (const line of count.lines) {
      if (line.countedBase === null || !line.update) continue;
      const delta = round4(line.countedBase - line.stockBase);
      if (delta !== 0 && this.apply(count, line.ingredientId, delta, 'Conteo físico', actor)) {
        line.appliedBase = delta;
        adjusted += 1;
      }
    }
    count.status = 'terminado';
    count.finishedAt = new Date().toISOString();
    this.audit(count, actor, 'finished', `Conteo terminado: ${adjusted} existencia(s) corregida(s)`);
    return { count };
  }

  /** Si ya había corregido existencias, las regresa */
  remove(
    organizationId: string,
    branchId: string,
    countId: string,
    actor: Actor,
  ): { removed: true; restored: number } {
    const count = this.find(organizationId, branchId, countId);
    let restored = 0;
    for (const line of count.lines) {
      if (
        line.appliedBase &&
        this.apply(count, line.ingredientId, -line.appliedBase, 'Conteo eliminado', actor)
      ) {
        restored += 1;
      }
    }
    this.all()[branchId] = this.of(branchId).filter((c) => c !== count);
    this.audit(count, actor, 'removed', `Conteo eliminado: ${restored} existencia(s) restablecida(s)`);
    return { removed: true, restored };
  }

  private apply(
    count: StockCountRecord,
    ingredientId: string,
    delta: number,
    reason: string,
    actor: Actor,
  ): boolean {
    const item = this.ingredients(count.branchId).find((i) => i.id === ingredientId);
    if (!item) return false;
    item.onHandBaseQty = round4(item.onHandBaseQty + delta);
    item.updatedAt = new Date().toISOString();
    this.inventory.pushMovement(count.organizationId, count.branchId, {
      ingredientId: item.id,
      ingredientName: item.name,
      type: 'conteo_ajuste',
      deltaOnHandBase: delta,
      deltaReservedBase: 0,
      unitCostPerMajorCents: item.avgCostPerMajorUnitCents,
      reference: 'CONTEO',
      reason,
      createdBy: actor.fullName,
    });
    return true;
  }

  private all(): Record<string, StockCountRecord[]> {
    return (this.store.getRawDatabase().stockCountsByBranch ??= {});
  }

  private of(branchId: string): StockCountRecord[] {
    return this.all()[branchId] ?? [];
  }

  private ingredients(branchId: string) {
    return this.store.getRawDatabase().ingredientsByBranch[branchId] ?? [];
  }

  private find(organizationId: string, branchId: string, countId: string): StockCountRecord {
    const count = this.of(branchId).find(
      (c) => c.id === countId && c.organizationId === organizationId,
    );
    if (!count) throw new NotFoundException('Este conteo ya no existe. Actualiza la página.');
    return count;
  }

  private open(organizationId: string, branchId: string, countId: string): StockCountRecord {
    const count = this.find(organizationId, branchId, countId);
    if (count.status !== 'en_curso') throw new ConflictException('Este conteo ya se terminó.');
    return count;
  }

  private audit(count: StockCountRecord, actor: Actor, action: string, reason: string) {
    this.store.persistAndAudit({
      organizationId: count.organizationId,
      branchId: count.branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: `inventory.count_${action}`,
      targetType: 'stock_count',
      targetId: count.id,
      reason,
    });
  }
}
