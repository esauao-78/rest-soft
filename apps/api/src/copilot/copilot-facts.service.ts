import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import {
  CAMPAIGN_CHANNEL_LABELS,
  EMAIL_CAMPAIGN_LABELS,
  EMAIL_SEGMENT_LABELS,
  FLOW_TRIGGER_LABELS,
  STORE_DAY_LABELS,
  formatMxn,
  isPromotionActiveOnDate,
  lastPurchaseOf,
  memberRoleLabel,
} from '@mesa-norte/contracts';
import { AiWhatsappService } from '../ai/ai-whatsapp.service';
import { OwnerReportService } from '../ai/owner-report.service';
import { StoreDirectoryService } from '../commerce/store-directory.service';
import { CostingService } from '../costing/costing.service';
import { publicPages } from '../crm/campaign-links';
import { CustomerInsightsService } from '../crm/customer-insights.service';
import { EmailCampaignsService } from '../crm/email-campaigns.service';
import { FlowsService } from '../crm/flows.service';
import { MessageCampaignsService } from '../crm/message-campaigns.service';
import { TasksService } from '../crm/tasks.service';
import { expenseCategories } from '../finance/operation-entries';
import { InventoryService } from '../inventory/inventory.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { assertAdmin, assertSees, isAdmin, type CopilotContext } from './copilot-context';
import { plain } from './copilot-input';

export const COPILOT_QUERIES = {
  negocio:
    'ventas por día, semana y mes, lo más vendido, flujo de caja, cuentas por pagar, faltantes, diferencias de caja y reservas',
  rentabilidad:
    'precio, costo de ingredientes, ganancia por pieza, margen y ganancia total de 30 días por producto, y productos sin costo',
  catalogo: 'categorías, subcategorías, productos con precio y disponibilidad, áreas de cocina',
  clientes: 'cuántos hay por grupo, los que más compran y búsqueda por nombre o teléfono',
  marketing:
    'canales conectados, a cuántos se puede escribir, etiquetas, páginas, campañas, correos, automatizaciones, promociones y cupones',
  configuracion:
    'tienda en línea, horario, zonas de entrega, asistente de WhatsApp de clientes y equipo',
  inventario: 'ingredientes con existencia, mínimo y costo, y proveedores',
  tareas: 'tareas pendientes y personas a quienes asignarlas',
  gastos: 'categorías de gasto y gastos recientes',
} as const;

export type CopilotQuery = keyof typeof COPILOT_QUERIES;
export const COPILOT_QUERY_KEYS = Object.keys(COPILOT_QUERIES) as CopilotQuery[];

const pesos = (cents: number | null | undefined) =>
  typeof cents === 'number' ? formatMxn(cents) : null;

/** Lo que el copiloto puede consultar. Todo sale calculado del sistema: la IA solo lo explica */
@Injectable()
export class CopilotFactsService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(OwnerReportService) private readonly report: OwnerReportService,
    @Inject(CostingService) private readonly costing: CostingService,
    @Inject(CustomerInsightsService) private readonly insights: CustomerInsightsService,
    @Inject(MessageCampaignsService) private readonly campaigns: MessageCampaignsService,
    @Inject(EmailCampaignsService) private readonly emails: EmailCampaignsService,
    @Inject(FlowsService) private readonly flows: FlowsService,
    @Inject(TasksService) private readonly tasks: TasksService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(StoreDirectoryService) private readonly directory: StoreDirectoryService,
    @Inject(AiWhatsappService) private readonly assistant: AiWhatsappService,
  ) {}

  /** Nunca lanza: si falta permiso o algo falla, la IA recibe el motivo para explicarlo */
  read(ctx: CopilotContext, query: CopilotQuery, search: string): unknown {
    try {
      return this[query](ctx, search);
    } catch (error) {
      return {
        sinDatos:
          error instanceof ForbiddenException
            ? error.message
            : 'No se pudo consultar esta información en este momento.',
      };
    }
  }

  private negocio(ctx: CopilotContext) {
    assertSees(ctx, 'finanzas');
    return {
      ...this.report.facts(ctx.organizationId, ctx.branchId),
      clientesEsperandoRespuesta: this.waiting(ctx),
    };
  }

  /** Clientes de WhatsApp que esperan a una persona */
  private waiting(ctx: CopilotContext) {
    return (this.store.getRawDatabase().whatsappConversationsByBranch[ctx.branchId] ?? [])
      .filter(
        (c) =>
          c.organizationId === ctx.organizationId &&
          c.botPaused &&
          c.messages.filter((m) => m.sender !== 'bot').at(-1)?.sender === 'customer',
      )
      .slice(0, 15)
      .map((c) => ({
        cliente: c.customerName,
        motivo: c.humanOwnerName ?? '',
        desde: c.pausedAt ?? c.updatedAt,
      }));
  }

  private rentabilidad(ctx: CopilotContext, search: string) {
    assertSees(ctx, 'finanzas', 'inventario');
    const { days, rows, withoutCost } = this.costing.profitability(ctx.organizationId, ctx.branchId);
    const show = (r: (typeof rows)[number]) => ({
      producto: r.name,
      categoria: r.category,
      precio: pesos(r.priceCents),
      costoIngredientes: pesos(r.costCents),
      gananciaPorPieza: pesos(r.profitCents),
      margen: `${r.marginPercent} %`,
      piezasVendidas: r.units,
      gananciaTotal: pesos(r.totalProfitCents),
    });
    const by = (score: (r: (typeof rows)[number]) => number) =>
      [...rows].sort((a, b) => score(b) - score(a));
    const sold = rows.filter((r) => r.units > 0);
    const wanted = plain(search);
    return {
      nota: `Precio menos ingredientes; no descuenta IVA, promociones, renta, sueldos ni luz. Ventas de los últimos ${days} días.`,
      ...(wanted
        ? { buscados: rows.filter((r) => plain(r.name).includes(wanted)).slice(0, 20).map(show) }
        : {}),
      dejaronMasEnTotal: by((r) => r.totalProfitCents).filter((r) => r.units > 0).slice(0, 10).map(show),
      dejanMasPorPieza: by((r) => r.profitCents).slice(0, 10).map(show),
      mejorMargen: by((r) => r.marginPercent).slice(0, 10).map(show),
      vendidosConMenorMargen: sold
        .sort((a, b) => a.marginPercent - b.marginPercent)
        .slice(0, 10)
        .map(show),
      sinCostoCapturado: { total: withoutCost.length, productos: withoutCost.slice(0, 40) },
    };
  }

  private catalogo(ctx: CopilotContext, search: string) {
    assertSees(ctx, 'productos', 'inventario', 'mesas', 'pedidos');
    const { categories, products, prepAreas } = this.store.getBranchCatalog(
      ctx.organizationId,
      ctx.branchId,
    );
    const wanted = plain(search);
    const named = (id: string) => categories.find((c) => c.id === id)?.name ?? 'Sin categoría';
    const matches = wanted
      ? products.filter((p) =>
          plain(`${p.name} ${named(p.categoryId)} ${p.subcategory ?? ''}`).includes(wanted),
        )
      : products;
    return {
      categorias: categories.map((c) => ({ nombre: c.name, subcategorias: c.subcategories ?? [] })),
      areasDeCocina: prepAreas.map((a) => a.name),
      total: matches.length,
      productos: matches.slice(0, 120).map((p) => ({
        nombre: p.name,
        categoria: named(p.categoryId),
        ...(p.subcategory ? { subcategoria: p.subcategory } : {}),
        precio: pesos(p.basePriceCents),
        disponible: p.available,
        ...(p.onlineVisibility === 'hidden' ? { ocultoEnLinea: true } : {}),
        ...(p.isCombo ? { combo: p.comboItems } : {}),
        ...(p.variants.length ? { variantes: p.variants.map((v) => v.name) } : {}),
        descripcion: p.description.slice(0, 160),
      })),
    };
  }

  private clientes(ctx: CopilotContext, search: string) {
    assertSees(ctx, 'clientes', 'marketing');
    const customers = this.store.getRawDatabase().customersByOrg[ctx.organizationId] ?? [];
    const insights = this.insights.insights(ctx.organizationId, [ctx.branchId]);
    const matches = this.insights.matcher(ctx.organizationId, ctx.today);
    const wanted = plain(search);
    const digits = search.replace(/\D/g, '');
    const show = (c: (typeof customers)[number]) => ({
      nombre: c.name,
      telefono: c.phone,
      pedidos: insights[c.id]?.orders ?? 0,
      gastado: pesos(insights[c.id]?.spentCents ?? 0),
      ultimaCompra: lastPurchaseOf(c, insights[c.id])?.slice(0, 10) ?? null,
      favoritos: insights[c.id]?.favorites.slice(0, 3) ?? [],
      puntos: c.pointsBalance,
      etiquetas: c.tags ?? [],
      aceptaPromociones: { whatsapp: c.consentWhatsapp, correo: c.consentEmail },
    });
    return {
      total: customers.length,
      nuevos30Dias: customers.filter((c) => matches(c, 'nuevos')).length,
      frecuentes: customers.filter((c) => matches(c, 'frecuentes')).length,
      sinVolver30Dias: customers.filter((c) => matches(c, 'sin_volver')).length,
      cumplenEsteMes: customers.filter((c) => matches(c, 'cumpleanos')).length,
      ...(wanted
        ? {
            buscados: customers
              .filter(
                (c) =>
                  plain(c.name).includes(wanted) ||
                  (digits.length >= 4 && c.phone.replace(/\D/g, '').includes(digits)),
              )
              .slice(0, 20)
              .map(show),
          }
        : {
            masCompran: [...customers]
              .sort((a, b) => (insights[b.id]?.spentCents ?? 0) - (insights[a.id]?.spentCents ?? 0))
              .slice(0, 15)
              .map(show),
          }),
    };
  }

  private marketing(ctx: CopilotContext) {
    assertSees(ctx, 'marketing');
    const { organizationId, branchId } = ctx;
    const isOwner = ctx.session.role === 'owner';
    const state = this.campaigns.state(organizationId, branchId, isOwner);
    const email = this.emails.state(organizationId, branchId, isOwner);
    const flows = this.flows.state(organizationId, branchId);
    const floor = this.store.getRawDatabase().floorsByBranch[branchId];
    const reach = (counts: Record<string, number>) =>
      Object.fromEntries(
        Object.entries(EMAIL_SEGMENT_LABELS).map(([key]) => [key, counts[key] ?? 0]),
      );
    const catalog = this.store.getBranchCatalog(ctx.organizationId, ctx.branchId);
    const categoryName = new Map(catalog.categories.map((c) => [c.id, c.name]));
    const productName = new Map(catalog.products.map((p) => [p.id, p.name]));
    return {
      canales: {
        whatsapp: {
          conectado: state.whatsapp.connected,
          incluidoEnElPlan: state.whatsapp.included,
          usaMeta: state.whatsapp.usesMeta,
          nota: state.whatsapp.usesMeta
            ? 'Con Meta, quien no escribió en 24 horas solo recibe una plantilla ya aprobada por Meta.'
            : 'Con el celular vinculado salen hasta 50 mensajes al día.',
        },
        instagram: { conectado: state.connections.instagram, sePuedeEscribirA: state.socialReach.instagram },
        messenger: { conectado: state.connections.messenger, sePuedeEscribirA: state.socialReach.messenger },
        correo: { conectado: email.connection !== null },
      },
      aceptanWhatsapp: reach(state.reach),
      aceptanCorreo: reach(email.reach),
      horarioDeEnvio: `${state.limits.fromHour}:00 a ${state.limits.toHour}:00`,
      etiquetas: state.tags,
      paginas: state.pages,
      campanas: [
        ...state.campaigns.map((c) => ({
          nombre: c.name,
          canal: CAMPAIGN_CHANNEL_LABELS[c.channel],
          estado: EMAIL_CAMPAIGN_LABELS[c.status],
          programadaPara: c.scheduledFor,
          enviados: c.stats.sent,
        })),
        ...email.campaigns.map((c) => ({
          nombre: c.name,
          canal: 'Correo',
          estado: EMAIL_CAMPAIGN_LABELS[c.status],
          programadaPara: c.scheduledFor,
          enviados: c.stats.sent,
        })),
      ].slice(0, 40),
      automatizaciones: flows.flows.map((f) => ({
        nombre: f.name,
        encendida: f.enabled,
        empieza: FLOW_TRIGGER_LABELS[f.trigger.kind],
        pasos: f.steps.length,
        personasDentro: f.active,
      })),
      formularios: flows.forms.map((f) => f.title),
      promociones: (floor?.promotions ?? []).map((p) => ({
        nombre: p.label,
        descripcion: p.description,
        soloEn: [
          ...(p.applicableCategories ?? []).map((id) => categoryName.get(id)),
          ...(p.applicableSubcategories ?? []),
          ...(p.applicableProductIds ?? []).map((id) => productName.get(id)),
        ].filter(Boolean),
        descuento: p.gift
          ? `Gratis ${p.gift.name ?? productName.get(p.gift.productId) ?? 'un producto'} por cada ${p.gift.buyQty}`
          : p.percent
          ? `${p.percent} %`
          : p.fixedCents
            ? pesos(p.fixedCents)
            : p.buyQty
              ? `${p.buyQty}x${p.payQty}`
              : null,
        aplicaHoy: isPromotionActiveOnDate(p, new Date(`${ctx.today}T12:00:00`)),
        enTiendaEnLinea: p.onlineStore === true,
      })),
      cupones: (floor?.coupons ?? []).map((c) => ({
        codigo: c.code,
        nombre: c.label,
        vence: c.endDate ?? null,
      })),
    };
  }

  private configuracion(ctx: CopilotContext) {
    assertAdmin(ctx);
    const { organizationId, branchId } = ctx;
    const db = this.store.getRawDatabase();
    const cfg = this.assistant.getOrInitConfig(organizationId, branchId);
    let tienda: unknown = 'La tienda en línea todavía no está creada.';
    if (db.storefrontByBranch[branchId]) {
      const listing = this.directory.overview(ctx.session, branchId);
      tienda = {
        nombre: listing.brandTitle,
        apareceEnLaAppDeRestia: listing.listed,
        pedidosEnPausa: listing.paused,
        recogerEnElLocal: listing.pickupEnabled,
        horario: listing.hours
          ? listing.hours.map((h, i) => ({
              dia: STORE_DAY_LABELS[i],
              horario: h ? `${h.open} a ${h.close}` : 'Cerrado',
            }))
          : 'Sin horario: recibe pedidos a cualquier hora',
        zonasDeEntrega: listing.deliveryZones.map((z) => ({
          nombre: z.name,
          ciudad: [z.city, z.state].filter(Boolean).join(', '),
          codigosPostales: z.wholeCity ? 'Todo el municipio' : z.zipCodes.slice(0, 40),
          envio: pesos(z.deliveryFeeCents),
          pedidoMinimo: pesos(z.minOrderCents),
          minutos: z.etaMinutes,
        })),
        paginas: publicPages(db, organizationId, branchId),
      };
    }
    return {
      tienda,
      asistenteDeClientes: {
        contestaSolo: cfg.autoReply === true,
        horario: cfg.scheduleLabel,
        personalidad: cfg.personality,
        informacionQueSabe: cfg.knowledge ?? '',
        contestaNotasDeVoz: cfg.voiceReplies === true,
      },
      equipo: db.memberships
        .filter((m) => m.organizationId === organizationId && m.status === 'active')
        .map((m) => ({ nombre: m.fullName, puesto: memberRoleLabel(m) })),
      sucursales: ctx.session.allowedBranches.map((b) => b.name),
    };
  }

  private inventario(ctx: CopilotContext, search: string) {
    assertSees(ctx, 'inventario');
    const state = this.inventory.getBranchInventoryState(ctx.organizationId, ctx.branchId);
    const wanted = plain(search);
    const list = state.ingredients.filter((i) => !wanted || plain(i.name).includes(wanted));
    return {
      total: list.length,
      ingredientes: list.slice(0, 150).map((i) => ({
        nombre: i.name,
        categoria: i.category ?? 'General',
        existencia: `${i.onHandBaseQty} ${i.baseUnit}`,
        minimo: `${i.minStockBaseQty} ${i.baseUnit}`,
        costo: `${pesos(i.avgCostPerMajorUnitCents)} por ${i.baseUnit === 'g' ? 'kg' : i.baseUnit === 'ml' ? 'L' : 'pza'}`,
      })),
      bajoMinimo: state.lowStockAlerts.map((a) => a.name),
      proveedores: state.suppliers.map((s) => ({ nombre: s.name, categoria: s.category })),
    };
  }

  private tareas(ctx: CopilotContext) {
    const state = this.tasks.list(ctx.session, ctx.branchId);
    return {
      pendientes: state.tasks
        .filter((t) => t.status === 'pendiente')
        .slice(0, 50)
        .map((t) => ({
          titulo: t.title,
          responsable: t.assigneeName || 'Cualquiera',
          vence: `${t.dueDate} ${t.dueTime}`.trim(),
          urgente: t.urgent,
        })),
      ...(isAdmin(ctx) ? { personas: state.people.map((p) => p.name) } : {}),
    };
  }

  private gastos(ctx: CopilotContext) {
    assertSees(ctx, 'finanzas');
    const db = this.store.getRawDatabase();
    return {
      categorias: expenseCategories(db, ctx.organizationId)
        .filter((c) => c.active)
        .map((c) => c.name),
      recientes: (db.expensesByBranch[ctx.branchId] ?? [])
        .filter((e) => e.organizationId === ctx.organizationId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 30)
        .map((e) => ({
          descripcion: e.description,
          importe: pesos(e.amountCents),
          estado: e.status,
          vence: e.dueDate,
        })),
    };
  }
}
