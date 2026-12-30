import { BadRequestException, HttpException, Inject, Injectable } from '@nestjs/common';
import {
  CAMPAIGN_CHANNEL_LABELS,
  EMAIL_CAMPAIGN_LABELS,
  EMAIL_SEGMENT_LABELS,
  FLOW_TEST_LABELS,
  FLOW_TRIGGER_LABELS,
  STORE_CUISINES,
  STORE_DAY_LABELS,
  TASK_REPEAT_LABELS,
  formatMxn,
  renderCampaign,
  subcategoriesOf,
  type CampaignChannel,
  type CatalogProduct,
  type CouponInput,
  type DeliveryZoneConfig,
  type DemoPromotion,
  type EmailSegment,
  type FlowStep,
  type FlowTest,
  type FlowTriggerKind,
  type FlowWaitUnit,
  type InventoryInputUnit,
  type StoreListingSettings,
  type StoreWeekHours,
  type TaskRepeat,
} from '@mesa-norte/contracts';
import { AiWhatsappService } from '../ai/ai-whatsapp.service';
import { StoreDirectoryService } from '../commerce/store-directory.service';
import { AutomationsService } from '../crm/automations.service';
import { publicPages } from '../crm/campaign-links';
import { CrmService } from '../crm/crm.service';
import { EmailCampaignsService } from '../crm/email-campaigns.service';
import { FlowsService } from '../crm/flows.service';
import { MessageCampaignsService } from '../crm/message-campaigns.service';
import { TasksService } from '../crm/tasks.service';
import { ExpensesService } from '../finance/expenses.service';
import { expenseCategories } from '../finance/operation-entries';
import { InventoryService } from '../inventory/inventory.service';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { assertAction, assertAdmin, assertSees, type CopilotContext } from './copilot-context';
import { ActionInput, pick, plain } from './copilot-input';

export interface PreparedAction {
  title: string;
  lines: string[];
  /** Hace el cambio y cuenta cómo quedó */
  run: (ctx: CopilotContext) => string;
}

interface Action {
  /** Campos que recibe, para la IA */
  fields: string;
  allow: (ctx: CopilotContext) => void;
  prepare: (ctx: CopilotContext, input: ActionInput) => PreparedAction;
}

const SEGMENTS = Object.keys(EMAIL_SEGMENT_LABELS) as EmailSegment[];
const UNITS: InventoryInputUnit[] = ['kg', 'g', 'L', 'ml', 'pza'];
const DAY_NAMES = STORE_DAY_LABELS.map((d) => plain(d));
const quoted = (text: string) => `«${text}»`;
const yesNo = (value: boolean) => (value ? 'Sí' : 'No');
const dayIndex = (name: string): number => {
  const index = DAY_NAMES.indexOf(plain(name));
  if (index < 0) throw new BadRequestException(`«${name}» no es un día de la semana.`);
  return index;
};
const reasonOf = (error: unknown): string =>
  error instanceof HttpException ? error.message : 'ocurrió un problema';

/** Todo lo que el copiloto puede cambiar. Usa los mismos servicios que las pantallas de Restia */
@Injectable()
export class CopilotActionsService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
    @Inject(MessageCampaignsService) private readonly campaigns: MessageCampaignsService,
    @Inject(EmailCampaignsService) private readonly emails: EmailCampaignsService,
    @Inject(FlowsService) private readonly flows: FlowsService,
    @Inject(TasksService) private readonly tasks: TasksService,
    @Inject(CrmService) private readonly crm: CrmService,
    @Inject(AutomationsService) private readonly automations: AutomationsService,
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
    @Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(StoreDirectoryService) private readonly directory: StoreDirectoryService,
    @Inject(AiWhatsappService) private readonly assistant: AiWhatsappService,
  ) {}

  readonly kinds = [
    'producto_crear',
    'producto_editar',
    'categoria_crear',
    'promocion_crear',
    'promocion_quitar',
    'cupon_crear',
    'cupon_quitar',
    'campana_crear',
    'campana_cancelar',
    'automatizacion_crear',
    'automatizacion_encender',
    'tarea_crear',
    'cliente_guardar',
    'reserva_crear',
    'gasto_crear',
    'ingrediente_crear',
    'proveedor_crear',
    'zona_guardar',
    'tienda_ajustar',
    'asistente_ajustar',
  ] as const;

  /** Descripción de cada acción para la IA */
  guide(): string {
    return this.kinds.map((kind) => `- ${kind}: ${this.actions[kind].fields}`).join('\n');
  }

  /** Revisa los datos y dice en palabras claras qué se va a hacer. No cambia nada */
  prepare(ctx: CopilotContext, kind: string, json: string): PreparedAction {
    const action = Object.hasOwn(this.actions, kind)
      ? this.actions[kind as keyof typeof this.actions]
      : undefined;
    if (!action) throw new BadRequestException(`«${kind}» no es una acción disponible.`);
    action.allow(ctx);
    const prepared = action.prepare(ctx, ActionInput.parse(json));
    return {
      ...prepared,
      run: (now) => {
        // Pudo perder el permiso entre la propuesta y la confirmación
        action.allow(now);
        return prepared.run(now);
      },
    };
  }

  private marketing(ctx: CopilotContext): void {
    assertSees(ctx, 'marketing');
    this.saas.assertModuleEntitled(ctx.organizationId, ctx.branchId, 'crm');
  }

  private finance(ctx: CopilotContext): void {
    assertAdmin(ctx);
    this.saas.assertModuleEntitled(ctx.organizationId, ctx.branchId, 'finanzas');
  }

  private catalog(ctx: CopilotContext) {
    return this.store.getBranchCatalog(ctx.organizationId, ctx.branchId);
  }

  private floor(ctx: CopilotContext) {
    return this.store.getRawDatabase().floorsByBranch[ctx.branchId];
  }

  /** Categoría, subcategoría y área de cocina, por nombre */
  private place(ctx: CopilotContext, d: ActionInput, current?: CatalogProduct) {
    const { categories, prepAreas } = this.catalog(ctx);
    const category = d.has('categoria')
      ? pick(categories, d.text('categoria'), (c) => c.name, 'la categoría')
      : undefined;
    const area = d.has('area')
      ? pick(prepAreas, d.text('area'), (a) => a.name, 'el área de cocina')
      : undefined;
    const categoryId = category?.id ?? current?.categoryId;
    const wanted = d.optional('subcategoria', 60);
    const known = categories.find((c) => c.id === categoryId)?.subcategories ?? [];
    const subcategory = wanted && (known.find((s) => plain(s) === plain(wanted)) ?? wanted);
    return { category, area, subcategory };
  }

  private saveProduct(ctx: CopilotContext, input: Partial<CatalogProduct>): CatalogProduct {
    const saved = this.store.upsertProduct(ctx.organizationId, input, ctx.actor);
    if (!saved.ok || !saved.product) {
      throw new BadRequestException(saved.error ?? 'No se pudo guardar el producto.');
    }
    return saved.product;
  }

  private schedule(d: ActionInput) {
    const startDate = d.date('desde');
    const endDate = d.date('hasta');
    if (startDate && endDate && startDate > endDate) {
      throw new BadRequestException('Las fechas están al revés.');
    }
    return { startDate, endDate };
  }

  private discount(d: ActionInput): { percent?: number; fixedCents?: number } {
    const percent = d.number('porcentaje', 1, 100);
    const fixedCents = d.cents('descuentoEnPesos');
    if (percent && fixedCents) throw new BadRequestException('Usa porcentaje o pesos, no los dos.');
    return percent ? { percent: Math.round(percent) } : fixedCents ? { fixedCents } : {};
  }

  private period(startDate?: string, endDate?: string): string[] {
    if (!startDate && !endDate) return [];
    return [`Vigencia: ${startDate ? `del ${startDate}` : 'desde hoy'}${endDate ? ` al ${endDate}` : ''}`];
  }

  private when(ctx: CopilotContext, d: ActionInput): string {
    const when = d.text('envio', 16);
    if (when === 'borrador' || when === 'ahora') return when;
    if (!/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(when)) {
      throw new BadRequestException('«envio» debe ser borrador, ahora o una fecha AAAA-MM-DDTHH:MM.');
    }
    if (when <= `${ctx.today}T${ctx.time}`) {
      throw new BadRequestException(`Ese momento ya pasó: son las ${ctx.time} del ${ctx.today}.`);
    }
    return when;
  }

  private sentNote(name: string, when: string): string {
    if (when === 'borrador') return `Se guardó ${quoted(name)} como borrador.`;
    return when === 'ahora'
      ? `${quoted(name)} se está enviando.`
      : `${quoted(name)} quedó programada para el ${when.replace('T', ' a las ')}.`;
  }

  // ---------- Pasos de una automatización ----------

  private steps(ctx: CopilotContext, list: ActionInput[], depth = 0): { steps: FlowStep[]; lines: string[] } {
    if (depth > 3) throw new BadRequestException('Hay demasiadas condiciones una dentro de otra.');
    const steps: FlowStep[] = [];
    const lines: string[] = [];
    const indent = '   '.repeat(depth);
    for (const s of list) {
      const kind = s.oneOf('tipo', ['esperar', 'whatsapp', 'correo', 'etiqueta', 'tarea', 'condicion']);
      const id = '';
      const say = (text: string) => lines.push(`${indent}${lines.length + 1}. ${text}`);
      switch (kind) {
        case 'esperar': {
          const unit = s.oneOf<FlowWaitUnit>('unidad', ['minutos', 'horas', 'dias']) ?? 'dias';
          const amount = s.whole('cantidad', 1, 10_000);
          if (!amount) throw new BadRequestException('Falta cuánto esperar.');
          steps.push({ id, kind, amount, unit });
          say(`Esperar ${amount} ${unit === 'dias' ? 'días' : unit}`);
          break;
        }
        case 'whatsapp': {
          const text = s.text('texto', 900);
          const templateName = s.optional('plantilla', 512) ?? '';
          steps.push({ id, kind, text, templateName, templateLanguage: 'es_MX' });
          say(`WhatsApp: ${quoted(text)}`);
          break;
        }
        case 'correo': {
          const subject = s.text('asunto', 150);
          const body = s.text('texto', 5000);
          const content = {
            subject,
            preheader: '',
            title: s.optional('titulo', 150) ?? subject,
            body,
            imageId: null,
            buttonText: '',
            buttonUrl: '',
          };
          steps.push({ id, kind, content });
          say(`Correo ${quoted(subject)}: ${body}`);
          break;
        }
        case 'etiqueta': {
          const tag = s.text('etiqueta', 30);
          const action = s.oneOf('accion', ['agregar', 'quitar'] as const) ?? 'agregar';
          steps.push({ id, kind, tag, action });
          say(`${action === 'agregar' ? 'Poner' : 'Quitar'} la etiqueta ${quoted(tag)}`);
          break;
        }
        case 'tarea': {
          const title = s.text('titulo', 100);
          const person = s.has('responsable')
            ? pick(this.tasks.people(ctx.organizationId, ctx.branchId), s.text('responsable'), (p) => p.name, 'la persona')
            : null;
          steps.push({
            id,
            kind,
            title,
            notes: s.optional('notas', 500) ?? '',
            urgent: s.flag('urgente') ?? false,
            dueHours: s.whole('horas', 1, 720) ?? 24,
            assigneeId: person?.id ?? '',
          });
          say(`Crear la tarea ${quoted(title)}${person ? ` para ${person.name}` : ''}`);
          break;
        }
        case 'condicion': {
          const test = s.oneOf('prueba', Object.keys(FLOW_TEST_LABELS) as FlowTest[]);
          if (!test) throw new BadRequestException('Falta la prueba de la condición.');
          const tag = test === 'etiqueta' ? s.text('etiqueta', 30) : '';
          const cents = test === 'gasto' ? (s.cents('monto') ?? 0) : 0;
          const yes = this.steps(ctx, s.children('si'), depth + 1);
          const no = this.steps(ctx, s.children('no'), depth + 1);
          steps.push({ id, kind, test, tag, cents, yes: yes.steps, no: no.steps });
          say(
            `Si: ${FLOW_TEST_LABELS[test]}${tag ? ` ${quoted(tag)}` : ''}${cents ? ` ${formatMxn(cents)}` : ''}`,
          );
          lines.push(...yes.lines, `${indent}   Si no:`, ...(no.lines.length ? no.lines : [`${indent}   nada más`]));
          break;
        }
        default:
          throw new BadRequestException('A un paso le falta «tipo».');
      }
    }
    return { steps, lines };
  }

  // ---------- Acciones ----------

  private readonly actions: Record<(typeof this.kinds)[number], Action> = {
    producto_crear: {
      fields:
        'nombre, precio, categoria (existente), subcategoria?, descripcion?, costo?, area?, tamanos? [{nombre, precio}], incluye? [{producto, cantidad}] solo para un combo, visibleEnLinea? (true)',
      allow: assertAdmin,
      prepare: (ctx, d) => {
        const name = d.text('nombre', 80);
        const price = d.cents('precio');
        if (!price) throw new BadRequestException('Falta el precio de venta. Pregúntalo.');
        d.text('categoria');
        const { category, area, subcategory } = this.place(ctx, d);
        const { products } = this.catalog(ctx);
        if (products.some((p) => plain(p.name) === plain(name))) {
          throw new BadRequestException(`Ya existe el producto «${name}». Usa producto_editar.`);
        }
        const cost = d.cents('costo');
        const sizes = d.children('tamanos').map((s, i) => {
          const cents = s.cents('precio');
          if (cents === undefined) throw new BadRequestException('Falta el precio de un tamaño.');
          return { id: `var-${Date.now().toString(36)}-${i}`, name: s.text('nombre', 40), priceDeltaCents: cents - price };
        });
        const comboLines = d.children('incluye').map((l) => ({
          product: pick(products, l.text('producto'), (p) => p.name, 'el producto'),
          quantity: l.whole('cantidad', 1, 99) ?? 1,
        }));
        const description = d.optional('descripcion', 500) ?? '';
        const visible = d.flag('visibleEnLinea') ?? true;
        return {
          title: `Crear ${comboLines.length ? 'el combo' : 'el producto'} ${quoted(name)}`,
          lines: [
            `Precio: ${formatMxn(price)}`,
            `Categoría: ${category!.name}${subcategory ? ` · ${subcategory}` : ''}`,
            ...(cost === undefined ? [] : [`Costo: ${formatMxn(cost)}`]),
            ...sizes.map((s) => `${s.name}: ${formatMxn(price + s.priceDeltaCents)}`),
            ...comboLines.map((l) => `Incluye ${l.quantity} × ${l.product.name}`),
            ...(description ? [`Descripción: ${description}`] : []),
            ...(area ? [`Se prepara en: ${area.name}`] : []),
            ...(visible ? [] : ['No se verá en la tienda en línea']),
          ],
          run: (now) => {
            if (this.catalog(now).products.some((p) => plain(p.name) === plain(name))) {
              throw new BadRequestException(`Ya existe el producto «${name}».`);
            }
            this.saveProduct(now, {
              name,
              basePriceCents: price,
              categoryId: category!.id,
              subcategory: subcategory ?? null,
              description,
              ...(cost === undefined ? {} : { costMode: 'manual', costCents: cost }),
              prepAreaId: area?.id ?? null,
              variants: sizes,
              onlineVisibility: visible ? 'by_category' : 'hidden',
              ...(comboLines.length
                ? {
                    isCombo: true,
                    comboLines: comboLines.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
                  }
                : {}),
            });
            return `Se creó ${quoted(name)}. Puedes ponerle foto en Productos.`;
          },
        };
      },
    },

    producto_editar: {
      fields:
        'producto (nombre actual) y solo lo que cambia: nombre?, precio?, categoria?, subcategoria?, descripcion?, costo?, area?, disponible? (false = agotado), visibleEnLinea?',
      allow: assertAdmin,
      prepare: (ctx, d) => {
        const product = pick(this.catalog(ctx).products, d.text('producto'), (p) => p.name, 'el producto');
        const { category, area, subcategory } = this.place(ctx, d, product);
        const name = d.optional('nombre', 80);
        const price = d.cents('precio');
        const cost = d.cents('costo');
        const description = d.optional('descripcion', 500);
        const available = d.flag('disponible');
        const visible = d.flag('visibleEnLinea');
        if (price === 0) throw new BadRequestException('El precio debe ser mayor a cero.');
        const change: Partial<CatalogProduct> = {
          ...(name ? { name } : {}),
          ...(price ? { basePriceCents: price } : {}),
          ...(category ? { categoryId: category.id } : {}),
          ...(subcategory ? { subcategory } : {}),
          ...(description ? { description } : {}),
          ...(cost === undefined ? {} : { costMode: 'manual' as const, costCents: cost }),
          ...(area ? { prepAreaId: area.id } : {}),
          ...(available === undefined ? {} : { available }),
          ...(visible === undefined
            ? {}
            : { onlineVisibility: visible ? ('by_category' as const) : ('hidden' as const) }),
        };
        const lines = [
          ...(name ? [`Nombre: ${name}`] : []),
          ...(price ? [`Precio: de ${formatMxn(product.basePriceCents)} a ${formatMxn(price)}`] : []),
          ...(category ? [`Categoría: ${category.name}`] : []),
          ...(subcategory ? [`Subcategoría: ${subcategory}`] : []),
          ...(description ? [`Descripción: ${description}`] : []),
          ...(cost === undefined
            ? []
            : [
                `Costo: ${formatMxn(cost)}${product.costMode === 'auto_recipe' ? ' (deja de calcularse con su receta)' : ''}`,
              ]),
          ...(area ? [`Se prepara en: ${area.name}`] : []),
          ...(available === undefined ? [] : [available ? 'Disponible para vender' : 'Agotado: no se podrá vender']),
          ...(visible === undefined ? [] : [visible ? 'Visible en línea' : 'Oculto en línea']),
        ];
        if (lines.length === 0) throw new BadRequestException('Falta qué cambiar del producto.');
        return {
          title: `Cambiar el producto ${quoted(product.name)}`,
          lines,
          run: (now) => {
            if (!this.catalog(now).products.some((p) => p.id === product.id)) {
              throw new BadRequestException(`«${product.name}» ya no existe.`);
            }
            this.saveProduct(now, { ...change, id: product.id });
            return `Se actualizó ${quoted(name ?? product.name)}.`;
          },
        };
      },
    },

    categoria_crear: {
      fields: 'nombre, subcategorias? [texto]',
      allow: assertAdmin,
      prepare: (_ctx, d) => {
        const name = d.text('nombre', 60);
        const subcategories = d.list('subcategorias', 30);
        return {
          title: `Crear la categoría ${quoted(name)}`,
          lines: subcategories.length ? [`Subcategorías: ${subcategories.join(', ')}`] : [],
          run: (now) => {
            const saved = this.store.createCategory(
              now.organizationId,
              name,
              now.actor,
              subcategories.map((s) => ({ name: s })),
            );
            if (!saved.ok) throw new BadRequestException(saved.error);
            return `Se creó la categoría ${quoted(name)}.`;
          },
        };
      },
    },

    promocion_crear: {
      fields:
        'nombre, descripcion?, y uno de: porcentaje | descuentoEnPesos | lleva y paga (3 y 2 = 3x2) | regalo {producto, porCada? (1)} que sale gratis al comprar lo que participa; dias? ["lunes"], desde?, hasta?, automatica? (false), enTiendaEnLinea? (false), y dónde aplica: categorias? y subcategorias? [texto], o productos? [texto]; sin nada, todo el menú',
      allow: (ctx) => assertAction(ctx, 'descuentos.aplicar'),
      prepare: (ctx, d) => {
        const label = d.text('nombre', 60);
        const buyQty = d.whole('lleva', 2, 20);
        const payQty = d.whole('paga', 1, 19);
        const discount = this.discount(d);
        const byQuantity = buyQty !== undefined || payQty !== undefined;
        if (byQuantity && !(buyQty && payQty && payQty < buyQty)) {
          throw new BadRequestException('«paga» debe ser menor que «lleva».');
        }
        const { products, categories } = this.catalog(ctx);
        const giftDraft = d.child('regalo');
        const giftProduct =
          giftDraft && pick(products, giftDraft.text('producto'), (p) => p.name, 'el producto de regalo');
        const giftQty = giftDraft?.whole('porCada', 1, 50) ?? 1;
        const kinds = [byQuantity, Object.keys(discount).length > 0, Boolean(giftProduct)];
        if (kinds.filter(Boolean).length !== 1) {
          throw new BadRequestException(
            'Indica un solo tipo de promoción: porcentaje, pesos, lleva/paga o regalo.',
          );
        }
        const inCategories = d
          .list('categorias', 30)
          .map((name) => pick(categories, name, (c) => c.name, 'la categoría'));
        const inProducts = d
          .list('productos', 50)
          .map((name) => pick(products, name, (p) => p.name, 'el producto'));
        if ((this.floor(ctx)?.promotions ?? []).some((p) => plain(p.label) === plain(label))) {
          throw new BadRequestException(`Ya existe la promoción «${label}».`);
        }
        const days = d.list('dias', 7).map(dayIndex);
        const { startDate, endDate } = this.schedule(d);
        const subcategories = d.list('subcategorias', 30);
        const known = categories.flatMap((c) => subcategoriesOf(c, products));
        const unknown = subcategories.find((s) => !known.some((k) => plain(k) === plain(s)));
        if (unknown) throw new BadRequestException(`No encuentro la subcategoría «${unknown}».`);
        if (inProducts.length > 0 && inCategories.length + subcategories.length > 0) {
          throw new BadRequestException('Elige categorías o productos, no ambos.');
        }
        const where = [
          ...inCategories.map((c) => c.name),
          ...subcategories,
          ...inProducts.map((p) => p.name),
        ].join(', ');
        const deal = giftProduct
          ? `En la compra de ${giftQty > 1 ? `${giftQty} de ` : ''}${where || 'cualquier producto'}, gratis ${giftProduct.name}.`
          : byQuantity
          ? `Lleva ${buyQty} y paga ${payQty} (el más barato gratis en cada grupo).`
          : discount.percent
            ? `${discount.percent}% de descuento.`
            : `${formatMxn(discount.fixedCents!)} de descuento.`;
        const autoApply = d.flag('automatica') ?? false;
        const onlineStore = d.flag('enTiendaEnLinea') ?? false;
        const promotion: DemoPromotion = {
          id: `promo-${Date.now().toString(36)}`,
          label,
          description: d.optional('descripcion', 160) ?? deal,
          ...(giftProduct
            ? { gift: { productId: giftProduct.id, buyQty: giftQty } }
            : byQuantity
              ? { buyQty, payQty }
              : discount),
          scheduleMode: days.length ? 'weekly' : startDate || endDate ? 'dates' : 'always',
          ...(days.length ? { daysOfWeek: days, repeatWeekly: true } : {}),
          startDate,
          endDate,
          autoApply,
          requiresManager: false,
          onlineStore,
          applicableCategories: inCategories.map((c) => c.id),
          applicableSubcategories: subcategories,
          applicableProductIds: inProducts.map((p) => p.id),
        };
        return {
          title: `Crear la promoción ${quoted(label)}`,
          lines: [
            deal,
            days.length
              ? `Días: ${days.map((i) => STORE_DAY_LABELS[i]).join(', ')}, cada semana`
              : 'Todos los días',
            ...this.period(startDate, endDate),
            ...(where && !giftProduct ? [`Solo en: ${where}`] : []),
            `Se aplica sola en caja: ${yesNo(autoApply)}`,
            `En la tienda en línea: ${yesNo(onlineStore)}`,
          ],
          run: (now) => {
            const current = this.floor(now)?.promotions ?? [];
            if (current.some((p) => plain(p.label) === plain(label))) {
              throw new BadRequestException(`Ya existe la promoción «${label}».`);
            }
            this.store.saveBenefits(
              now.organizationId,
              now.branchId,
              { promotions: [promotion, ...current] },
              now.actor,
            );
            return `Se creó la promoción ${quoted(label)}.`;
          },
        };
      },
    },

    promocion_quitar: {
      fields: 'nombre',
      allow: (ctx) => assertAction(ctx, 'descuentos.aplicar'),
      prepare: (ctx, d) => {
        const promo = pick(this.floor(ctx)?.promotions ?? [], d.text('nombre'), (p) => p.label, 'la promoción');
        return {
          title: `Quitar la promoción ${quoted(promo.label)}`,
          lines: ['Deja de aplicarse en caja y en línea. Las ventas pasadas no cambian.'],
          run: (now) => {
            const promotions = (this.floor(now)?.promotions ?? []).filter((p) => p.id !== promo.id);
            this.store.saveBenefits(now.organizationId, now.branchId, { promotions }, now.actor);
            return `Se quitó la promoción ${quoted(promo.label)}.`;
          },
        };
      },
    },

    cupon_crear: {
      fields:
        'codigo, nombre?, y uno de: porcentaje | descuentoEnPesos | productosGratis [nombres]; compraMinima?, tope?, desde?, hasta?, unaVezPorCliente? (false), soloCumpleanos? (false)',
      allow: (ctx) => assertAction(ctx, 'descuentos.aplicar'),
      prepare: (ctx, d) => {
        const code = d.text('codigo', 30).toUpperCase().replace(/\s+/g, '');
        if ((this.floor(ctx)?.coupons ?? []).some((c) => c.code === code)) {
          throw new BadRequestException(`Ya existe el cupón ${code}.`);
        }
        const discount = this.discount(d);
        const free = d
          .list('productosGratis', 20)
          .map((name) => pick(this.catalog(ctx).products, name, (p) => p.name, 'el producto'));
        if (free.length > 0 === Object.keys(discount).length > 0) {
          throw new BadRequestException('Indica un solo beneficio: porcentaje, pesos o producto gratis.');
        }
        const { startDate, endDate } = this.schedule(d);
        const min = d.cents('compraMinima');
        const max = d.cents('tope');
        const once = d.flag('unaVezPorCliente') ?? false;
        const birthday = d.flag('soloCumpleanos') ?? false;
        const coupon: CouponInput = {
          code,
          label: d.optional('nombre', 60),
          ...discount,
          ...(free.length ? { freeItem: 'product' as const, freeProductIds: free.map((p) => p.id) } : {}),
          minPurchaseCents: min,
          maxDiscountCents: max,
          startDate,
          endDate,
          oncePerCustomer: once,
          birthdayOnly: birthday,
        };
        return {
          title: `Crear el cupón ${code}`,
          lines: [
            free.length
              ? `Gratis: ${free.map((p) => p.name).join(' o ')}`
              : `Descuento: ${discount.percent ? `${discount.percent}%` : formatMxn(discount.fixedCents!)}`,
            ...(min ? [`Compra mínima: ${formatMxn(min)}`] : []),
            ...(max ? [`Descuento máximo: ${formatMxn(max)}`] : []),
            ...this.period(startDate, endDate),
            ...(once ? ['Una vez por cliente'] : []),
            ...(birthday ? ['Solo en el cumpleaños del cliente registrado'] : []),
          ],
          run: (now) => {
            const current = this.floor(now)?.coupons ?? [];
            if (current.some((c) => c.code === code)) {
              throw new BadRequestException(`Ya existe el cupón ${code}.`);
            }
            this.store.saveBenefits(
              now.organizationId,
              now.branchId,
              { coupons: [coupon, ...current] },
              now.actor,
            );
            return `Se creó el cupón ${code}.`;
          },
        };
      },
    },

    cupon_quitar: {
      fields: 'codigo',
      allow: (ctx) => assertAction(ctx, 'descuentos.aplicar'),
      prepare: (ctx, d) => {
        const coupon = pick(this.floor(ctx)?.coupons ?? [], d.text('codigo'), (c) => c.code, 'el cupón');
        return {
          title: `Quitar el cupón ${coupon.code}`,
          lines: ['Los clientes ya no podrán usarlo.'],
          run: (now) => {
            const coupons = (this.floor(now)?.coupons ?? []).filter((c) => c.code !== coupon.code);
            this.store.saveBenefits(now.organizationId, now.branchId, { coupons }, now.actor);
            return `Se quitó el cupón ${coupon.code}.`;
          },
        };
      },
    },

    campana_crear: {
      fields: `canal (whatsapp, instagram, messenger, correo), nombre, texto (puede llevar {nombre} y {negocio}, y {enlace} si hay pagina y no es correo; mensajes hasta 900 letras), grupo? (${SEGMENTS.join(', ')}; en instagram y messenger no aplica), etiqueta?, pagina? (path exacto de «paginas»), plantilla? (nombre de la plantilla de Meta), solo correo: asunto, titulo?, botonTexto?; envio (borrador, ahora o AAAA-MM-DDTHH:MM)`,
      allow: (ctx) => this.marketing(ctx),
      prepare: (ctx, d) => {
        const channel = d.oneOf('canal', ['whatsapp', 'instagram', 'messenger', 'correo'] as const);
        if (!channel) throw new BadRequestException('Falta por dónde se envía.');
        return channel === 'correo' ? this.emailCampaign(ctx, d) : this.messageCampaign(ctx, d, channel);
      },
    },

    campana_cancelar: {
      fields: 'nombre (de una campaña o correo programado o que se está enviando)',
      allow: (ctx) => this.marketing(ctx),
      prepare: (ctx, d) => {
        const { organizationId, branchId } = ctx;
        const isOwner = ctx.session.role === 'owner';
        const all = [
          ...this.campaigns
            .state(organizationId, branchId, isOwner)
            .campaigns.map((c) => ({ ...c, service: this.campaigns })),
          ...this.emails
            .state(organizationId, branchId, isOwner)
            .campaigns.map((c) => ({ ...c, service: this.emails })),
        ].filter((c) => c.status === 'programada' || c.status === 'enviando');
        const found = pick(all, d.text('nombre'), (c) => c.name, 'la campaña programada o en envío');
        const action = found.status === 'programada' ? 'cancelar' : 'detener';
        return {
          title: `${action === 'cancelar' ? 'Cancelar' : 'Detener'} el envío de ${quoted(found.name)}`,
          lines: [
            `Estado: ${EMAIL_CAMPAIGN_LABELS[found.status]}`,
            action === 'cancelar' ? 'Queda guardada como borrador.' : 'Los mensajes que ya salieron no se pueden retirar.',
          ],
          run: (now) => {
            found.service.change(now.organizationId, now.branchId, found.id, action, now.actor);
            return `Se ${action === 'cancelar' ? 'canceló' : 'detuvo'} ${quoted(found.name)}.`;
          },
        };
      },
    },

    automatizacion_crear: {
      fields:
        'nombre, inicio (cliente_nuevo, compra, etiqueta, formulario, reserva_creada, reserva_cancelada, cumpleanos, sin_volver), compraMinima?, etiqueta?, formulario? (título), dias? (7 a 180, para sin_volver), unaVezPorCliente? (false), encender (true o false), pasos [{tipo: "esperar", cantidad, unidad: minutos|horas|dias} | {tipo: "whatsapp", texto con {nombre} y {negocio}, plantilla?} | {tipo: "correo", asunto, titulo?, texto} | {tipo: "etiqueta", etiqueta, accion: agregar|quitar} | {tipo: "tarea", titulo, notas?, responsable?, horas?, urgente?} | {tipo: "condicion", prueba: compro|respondio|etiqueta|gasto, etiqueta?, monto?, si: [pasos], no: [pasos]}]',
      allow: (ctx) => this.marketing(ctx),
      prepare: (ctx, d) => {
        const name = d.text('nombre', 60);
        const kind = d.oneOf('inicio', Object.keys(FLOW_TRIGGER_LABELS) as FlowTriggerKind[]);
        if (!kind) throw new BadRequestException('Falta con qué empieza la automatización.');
        const state = this.flows.state(ctx.organizationId, ctx.branchId);
        if (state.flows.some((f) => plain(f.name) === plain(name))) {
          throw new BadRequestException(`Ya existe la automatización «${name}».`);
        }
        const form =
          kind === 'formulario' ? pick(state.forms, d.text('formulario'), (f) => f.title, 'el formulario') : null;
        const tag = kind === 'etiqueta' ? d.text('etiqueta', 30) : '';
        const minCents = kind === 'compra' ? (d.cents('compraMinima') ?? 0) : 0;
        const days = kind === 'sin_volver' ? (d.whole('dias', 7, 180) ?? 30) : 30;
        const once = d.flag('unaVezPorCliente') ?? false;
        const enable = d.flag('encender') ?? false;
        const { steps, lines } = this.steps(ctx, d.children('pasos'));
        if (steps.length === 0) throw new BadRequestException('Faltan los pasos.');
        const start = [
          FLOW_TRIGGER_LABELS[kind],
          ...(tag ? [quoted(tag)] : []),
          ...(form ? [quoted(form.title)] : []),
          ...(minCents ? [`de ${formatMxn(minCents)} o más`] : []),
          ...(kind === 'sin_volver' ? [`(${days} días)`] : []),
        ].join(' ');
        return {
          title: `Crear la automatización ${quoted(name)}${enable ? ' y encenderla' : ''}`,
          lines: [
            `Empieza cuando: ${start}`,
            ...lines,
            ...(once ? ['Cada cliente entra una sola vez'] : []),
            ...(enable ? [] : ['Se guarda apagada']),
          ],
          run: (now) => {
            const { flow } = this.flows.save(
              now.organizationId,
              now.branchId,
              null,
              { name, once, trigger: { kind, minCents, tag, formId: form?.id ?? '', days }, steps },
              now.actor,
            );
            if (!enable) return `Se creó ${quoted(name)}, apagada.`;
            try {
              this.flows.setEnabled(now.organizationId, now.branchId, flow.id, true, now.actor);
              return `Se creó y se encendió ${quoted(name)}.`;
            } catch (error) {
              return `Se creó ${quoted(name)}, pero sigue apagada: ${reasonOf(error)}`;
            }
          },
        };
      },
    },

    automatizacion_encender: {
      fields: 'nombre, encendida (true o false)',
      allow: (ctx) => this.marketing(ctx),
      prepare: (ctx, d) => {
        const { flows } = this.flows.state(ctx.organizationId, ctx.branchId);
        const flow = pick(flows, d.text('nombre'), (f) => f.name, 'la automatización');
        const on = d.flag('encendida');
        if (on === undefined) throw new BadRequestException('Falta si se enciende o se apaga.');
        return {
          title: `${on ? 'Encender' : 'Apagar'} la automatización ${quoted(flow.name)}`,
          lines: on ? [] : ['Las personas que están dentro ya no reciben los pasos que faltan.'],
          run: (now) => {
            this.flows.setEnabled(now.organizationId, now.branchId, flow.id, on, now.actor);
            return `${quoted(flow.name)} quedó ${on ? 'encendida' : 'apagada'}.`;
          },
        };
      },
    },

    tarea_crear: {
      fields:
        'titulo, notas?, responsable? (nombre; vacío = cualquiera), fecha? (hoy), hora?, urgente?, repetir? (nunca, diaria, semanal, mensual)',
      allow: assertAdmin,
      prepare: (ctx, d) => {
        const title = d.text('titulo', 120);
        const person = d.has('responsable')
          ? pick(this.tasks.people(ctx.organizationId, ctx.branchId), d.text('responsable'), (p) => p.name, 'la persona')
          : null;
        const dueDate = d.date('fecha') ?? ctx.today;
        const dueTime = d.time('hora') ?? '';
        const repeat = d.oneOf('repetir', Object.keys(TASK_REPEAT_LABELS) as TaskRepeat[]) ?? 'nunca';
        const urgent = d.flag('urgente') ?? false;
        const notes = d.optional('notas', 1000) ?? '';
        return {
          title: `Crear la tarea ${quoted(title)}`,
          lines: [
            `Responsable: ${person?.name ?? 'cualquiera del equipo'}`,
            `Para: ${dueDate}${dueTime ? ` a las ${dueTime}` : ''}`,
            ...(repeat === 'nunca' ? [] : [TASK_REPEAT_LABELS[repeat]]),
            ...(urgent ? ['Urgente'] : []),
            ...(notes ? [`Notas: ${notes}`] : []),
          ],
          run: (now) => {
            this.tasks.save(now.session, now.branchId, null, {
              title,
              notes,
              urgent,
              dueDate,
              dueTime,
              repeat,
              assigneeId: person?.id ?? '',
            });
            return `Se creó la tarea ${quoted(title)}.`;
          },
        };
      },
    },

    cliente_guardar: {
      fields:
        'cliente? (nombre o teléfono de uno ya registrado, para cambiarlo), nombre, telefono?, correo?, cumpleanos? (MM-DD), etiquetas? [texto] (se agregan), preferencias?, aceptaPromociones? (true solo si te dicen que el cliente dio su permiso)',
      allow: (ctx) => assertSees(ctx, 'clientes'),
      prepare: (ctx, d) => {
        const customers = this.store.getRawDatabase().customersByOrg[ctx.organizationId] ?? [];
        const wanted = d.optional('cliente');
        const digits = wanted?.replace(/\D/g, '') ?? '';
        const existing = wanted
          ? ((digits.length >= 10
              ? customers.find((c) => c.phone.replace(/\D/g, '').endsWith(digits.slice(-10)))
              : undefined) ?? pick(customers, wanted, (c) => c.name, 'el cliente'))
          : undefined;
        const name = d.optional('nombre', 80) ?? existing?.name;
        if (!name) throw new BadRequestException('Falta el nombre del cliente.');
        const phone = d.optional('telefono', 20);
        const email = d.optional('correo', 120);
        const birthday = d.optional('cumpleanos', 5);
        const preferences = d.optional('preferencias', 300);
        const tags = d.list('etiquetas', 10);
        const consent = d.flag('aceptaPromociones');
        return {
          title: `${existing ? 'Cambiar los datos de' : 'Registrar a'} ${quoted(existing?.name ?? name)}`,
          lines: [
            ...(existing && name !== existing.name ? [`Nombre: ${name}`] : []),
            ...(phone ? [`Teléfono: ${phone}`] : []),
            ...(email ? [`Correo: ${email}`] : []),
            ...(birthday ? [`Cumpleaños (mes-día): ${birthday}`] : []),
            ...(tags.length ? [`Etiquetas: ${tags.join(', ')}`] : []),
            ...(preferences ? [`Preferencias: ${preferences}`] : []),
            ...(consent === undefined
              ? []
              : [consent ? 'El cliente dio permiso para recibir promociones' : 'No recibirá promociones']),
          ],
          run: (now) => {
            this.crm.upsertCustomer(
              now.organizationId,
              {
                id: existing?.id,
                name,
                phone,
                email,
                ...(birthday ? { birthday } : {}),
                preferences,
                ...(tags.length ? { tags: [...(existing?.tags ?? []), ...tags] } : {}),
                ...(consent === undefined ? {} : { consentWhatsapp: consent, consentEmail: consent }),
              },
              now.actor,
            );
            return `Se guardó ${quoted(name)} en Clientes.`;
          },
        };
      },
    },

    reserva_crear: {
      fields: 'nombre, telefono?, fecha, hora, personas, notas?',
      allow: (ctx) => assertSees(ctx, 'clientes', 'pedidos'),
      prepare: (ctx, d) => {
        const customerName = d.text('nombre', 80);
        const dateLocal = d.date('fecha');
        const timeLocal = d.time('hora');
        const partySize = d.whole('personas', 1, 200);
        if (!dateLocal || !timeLocal || !partySize) {
          throw new BadRequestException('Faltan la fecha, la hora o las personas. Pregúntalas.');
        }
        if (`${dateLocal}T${timeLocal}` <= `${ctx.today}T${ctx.time}`) {
          throw new BadRequestException('Ese día y hora ya pasaron.');
        }
        const customerPhone = d.optional('telefono', 20);
        const notes = d.optional('notas', 300);
        return {
          title: `Reservar para ${quoted(customerName)}`,
          lines: [
            `${dateLocal} a las ${timeLocal}, ${partySize} ${partySize === 1 ? 'persona' : 'personas'}`,
            ...(customerPhone ? [`Teléfono: ${customerPhone}`] : []),
            ...(notes ? [`Notas: ${notes}`] : []),
          ],
          run: (now) => {
            const { reservation } = this.crm.createReservation(
              now.organizationId,
              now.branchId,
              { customerName, customerPhone, dateLocal, timeLocal, partySize, notes },
              now.actor,
            );
            void this.automations.reservationCreated(reservation);
            return `Quedó la reserva de ${customerName} para el ${dateLocal} a las ${timeLocal}${
              reservation.tableNumber ? `, mesa ${reservation.tableNumber}` : ''
            }.`;
          },
        };
      },
    },

    gasto_crear: {
      fields: 'descripcion, monto, categoria (existente), fecha? (hoy), vence?, proveedor? (existente). Queda pendiente de pago',
      allow: (ctx) => this.finance(ctx),
      prepare: (ctx, d) => {
        const db = this.store.getRawDatabase();
        const description = d.text('descripcion', 160);
        const amountCents = d.cents('monto');
        if (!amountCents) throw new BadRequestException('Falta el monto.');
        const category = pick(
          expenseCategories(db, ctx.organizationId).filter((c) => c.active),
          d.text('categoria'),
          (c) => c.name,
          'la categoría de gasto',
        );
        const supplier = d.has('proveedor')
          ? pick(db.suppliersByOrg[ctx.organizationId] ?? [], d.text('proveedor'), (s) => s.name, 'el proveedor')
          : null;
        const expenseDate = d.date('fecha') ?? ctx.today;
        const dueDate = d.date('vence') ?? expenseDate;
        return {
          title: `Registrar el gasto ${quoted(description)}`,
          lines: [
            `Importe: ${formatMxn(amountCents)}`,
            `Categoría: ${category.name}`,
            ...(supplier ? [`Proveedor: ${supplier.name}`] : []),
            `Fecha: ${expenseDate}. Vence: ${dueDate}`,
            'Queda pendiente de pago; se paga en Gastos.',
          ],
          run: (now) => {
            this.expenses.create(
              now.organizationId,
              now.branchId,
              {
                description,
                amountCents,
                categoryId: category.id,
                expenseDate,
                dueDate,
                supplierId: supplier?.id ?? null,
              },
              now.actor,
            );
            return `Se registró el gasto de ${formatMxn(amountCents)}.`;
          },
        };
      },
    },

    ingrediente_crear: {
      fields:
        'nombre, unidad (kg, g, L, ml, pza), existencia (en esa unidad), minimo (en esa unidad), costo (pesos por kg, L o pza), categoria?',
      allow: assertAdmin,
      prepare: (_ctx, d) => {
        const name = d.text('nombre', 80);
        const unit = d.oneOf('unidad', UNITS);
        if (!unit) throw new BadRequestException('Falta la unidad.');
        const quantityInput = d.number('existencia', 0, 1_000_000) ?? 0;
        const minStockInput = d.number('minimo', 0, 1_000_000) ?? 0;
        const cost = d.cents('costo');
        if (cost === undefined) throw new BadRequestException('Falta el costo por kg, L o pza.');
        const category = d.optional('categoria', 60);
        const major = unit === 'g' ? 'kg' : unit === 'ml' ? 'L' : unit;
        return {
          title: `Crear el ingrediente ${quoted(name)}`,
          lines: [
            `Existencia: ${quantityInput} ${unit}. Mínimo: ${minStockInput} ${unit}`,
            `Costo: ${formatMxn(cost)} por ${major}`,
            ...(category ? [`Categoría: ${category}`] : []),
          ],
          run: (now) => {
            this.inventory.upsertIngredient(
              now.organizationId,
              now.branchId,
              { name, unit, quantityInput, minStockInput, avgCostPerMajorUnitCents: cost, category },
              now.actor,
            );
            return `Se creó el ingrediente ${quoted(name)}.`;
          },
        };
      },
    },

    proveedor_crear: {
      fields: 'nombre, categoria?, telefono?, correo?, rfc?, direccion?',
      allow: assertAdmin,
      prepare: (ctx, d) => {
        const name = d.text('nombre', 80);
        const suppliers = this.store.getRawDatabase().suppliersByOrg[ctx.organizationId] ?? [];
        if (suppliers.some((s) => plain(s.name) === plain(name))) {
          throw new BadRequestException(`Ya existe el proveedor «${name}».`);
        }
        const input = {
          name,
          category: d.optional('categoria', 60),
          phone: d.optional('telefono', 20),
          email: d.optional('correo', 120),
          rfc: d.optional('rfc', 13),
          address: d.optional('direccion', 200),
        };
        return {
          title: `Crear el proveedor ${quoted(name)}`,
          lines: [input.category, input.phone, input.email, input.rfc, input.address].filter(
            (line): line is string => Boolean(line),
          ),
          run: (now) => {
            this.inventory.createSupplier(now.organizationId, input, now.actor);
            return `Se creó el proveedor ${quoted(name)}.`;
          },
        };
      },
    },

    zona_guardar: {
      fields:
        'nombre (si ya existe se cambia), codigosPostales? [5 números] (los de una zona nueva), estado?, ciudad?, envio, pedidoMinimo? (0), minutos? (45). Para todo un municipio no uses esto: guía a App Restia y entregas',
      allow: assertAdmin,
      prepare: (ctx, d) => {
        const name = d.text('nombre', 60);
        const zones = this.directory.overview(ctx.session, ctx.branchId).deliveryZones;
        const old = zones.find((z) => plain(z.name) === plain(name));
        const zips = d.list('codigosPostales', 200);
        if (!old && zips.length === 0) throw new BadRequestException('Faltan los códigos postales.');
        if (zips.some((zip) => !/^\d{5}$/.test(zip))) {
          throw new BadRequestException('Cada código postal lleva 5 números.');
        }
        const taken = zones.find((z) => z !== old && !z.wholeCity && z.zipCodes.some((zip) => zips.includes(zip)));
        if (taken) throw new BadRequestException(`Uno de esos códigos ya está en la zona «${taken.name}».`);
        if (old?.wholeCity && zips.length) {
          throw new BadRequestException(`«${old.name}» ya entrega en todo el municipio. Usa otro nombre de zona.`);
        }
        const fee = d.cents('envio') ?? old?.deliveryFeeCents;
        if (fee === undefined) throw new BadRequestException('Falta cuánto se cobra de envío.');
        const zone: DeliveryZoneConfig = {
          ...(old ?? { id: '', name }),
          state: d.optional('estado', 60) ?? old?.state,
          city: d.optional('ciudad', 80) ?? old?.city,
          zipCodes: zips.length ? zips : (old?.zipCodes ?? []),
          deliveryFeeCents: fee,
          minOrderCents: d.cents('pedidoMinimo') ?? old?.minOrderCents ?? 0,
          etaMinutes: d.whole('minutos', 5, 240) ?? old?.etaMinutes ?? 45,
        };
        return {
          title: `${old ? 'Cambiar' : 'Crear'} la zona de entrega ${quoted(old?.name ?? name)}`,
          lines: [
            zone.wholeCity ? `Todo el municipio de ${zone.city}` : `Códigos postales: ${zone.zipCodes.join(', ')}`,
            `Envío: ${formatMxn(fee)}. Pedido mínimo: ${formatMxn(zone.minOrderCents)}`,
            `Tiempo: ${zone.etaMinutes} minutos`,
          ],
          run: (now) => {
            const current = this.directory.overview(now.session, now.branchId);
            this.directory.save(now.session, now.branchId, {
              ...current,
              deliveryZones: old
                ? current.deliveryZones.map((z) => (z.id === old.id ? zone : z))
                : [...current.deliveryZones, zone],
            });
            return `Se guardó la zona ${quoted(old?.name ?? name)}.`;
          },
        };
      },
    },

    tienda_ajustar: {
      fields: `enPausa?, recogerEnElLocal?, aparecerEnLaApp?, comida? (${STORE_CUISINES.join(', ')}), horario? [{dia: "lunes", abre: "12:00", cierra: "22:00"} o {dia, cerrado: true}] solo con los días que cambian`,
      allow: assertAdmin,
      prepare: (ctx, d) => {
        const current = this.directory.overview(ctx.session, ctx.branchId);
        const change: Partial<StoreListingSettings> = {};
        const lines: string[] = [];
        const paused = d.flag('enPausa');
        if (paused !== undefined) {
          change.paused = paused;
          lines.push(paused ? 'Pausar los pedidos en línea' : 'Volver a recibir pedidos en línea');
        }
        const pickup = d.flag('recogerEnElLocal');
        if (pickup !== undefined) {
          change.pickupEnabled = pickup;
          lines.push(`Recoger en el local: ${yesNo(pickup)}`);
        }
        const listed = d.flag('aparecerEnLaApp');
        if (listed !== undefined) {
          change.listed = listed;
          lines.push(`Aparecer en la app de Restia: ${yesNo(listed)}`);
        }
        const cuisine = d.oneOf('comida', STORE_CUISINES);
        if (cuisine) {
          change.cuisine = cuisine;
          lines.push(`Tipo de comida: ${cuisine}`);
        }
        const days = d.children('horario', 7).map((h) => {
          const index = dayIndex(h.text('dia', 12));
          if (h.flag('cerrado')) return { index, hours: null };
          const open = h.time('abre');
          const close = h.time('cierra');
          if (!open || !close) throw new BadRequestException('Falta a qué hora abre o cierra.');
          return { index, hours: { open, close } };
        });
        if (days.length && !current.hours && days.length < 7) {
          throw new BadRequestException('Todavía no hay horario: pregunta el de los siete días.');
        }
        lines.push(
          ...days.map(
            ({ index, hours }) =>
              `${STORE_DAY_LABELS[index]}: ${hours ? `${hours.open} a ${hours.close}` : 'cerrado'}`,
          ),
        );
        if (lines.length === 0) throw new BadRequestException('Falta qué cambiar de la tienda.');
        return {
          title: 'Cambiar la tienda en línea',
          lines,
          run: (now) => {
            const latest = this.directory.overview(now.session, now.branchId);
            const hours: StoreWeekHours | null = days.length
              ? Array.from({ length: 7 }, (_, i) => {
                  const day = days.find((x) => x.index === i);
                  return day ? day.hours : (latest.hours?.[i] ?? null);
                })
              : latest.hours;
            this.directory.save(now.session, now.branchId, { ...latest, ...change, hours });
            return 'Se guardaron los cambios de la tienda en línea.';
          },
        };
      },
    },

    asistente_ajustar: {
      fields:
        'contestaSolo?, agregarInformacion? (dato nuevo que debe saber el asistente de clientes), horario? (texto), personalidad?',
      allow: (ctx) => {
        assertAdmin(ctx);
        this.saas.assertModuleEntitled(ctx.organizationId, ctx.branchId, 'whatsapp_ia');
      },
      prepare: (ctx, d) => {
        const known = this.assistant.getOrInitConfig(ctx.organizationId, ctx.branchId).knowledge ?? '';
        const autoReply = d.flag('contestaSolo');
        const extra = d.optional('agregarInformacion', 1500);
        const scheduleLabel = d.optional('horario', 300);
        const personality = d.optional('personalidad', 500);
        if (extra && known.length + extra.length + 1 > 4000) {
          throw new BadRequestException('La información del asistente está llena. Acórtala en WhatsApp e IA.');
        }
        const lines = [
          ...(autoReply === undefined ? [] : [`Contesta solo a los clientes: ${yesNo(autoReply)}`]),
          ...(extra ? [`Información nueva: ${extra}`] : []),
          ...(scheduleLabel ? [`Horario: ${scheduleLabel}`] : []),
          ...(personality ? [`Personalidad: ${personality}`] : []),
        ];
        if (lines.length === 0) throw new BadRequestException('Falta qué cambiar del asistente.');
        return {
          title: 'Cambiar el asistente de clientes en WhatsApp',
          lines,
          run: (now) => {
            const latest =
              this.assistant.getOrInitConfig(now.organizationId, now.branchId).knowledge ?? '';
            this.assistant.updateConfig(
              now.organizationId,
              now.branchId,
              {
                autoReply,
                scheduleLabel,
                personality,
                ...(extra ? { knowledge: [latest, extra].filter(Boolean).join('\n') } : {}),
              },
              now.actor,
            );
            return 'Se guardaron los cambios del asistente de clientes.';
          },
        };
      },
    },
  };

  // ---------- Campañas ----------

  private audience(d: ActionInput) {
    const segment = d.oneOf('grupo', SEGMENTS) ?? 'todos';
    const tag = d.optional('etiqueta', 30) ?? '';
    return { segment, tag };
  }

  private page(ctx: CopilotContext, d: ActionInput) {
    if (!d.has('pagina')) return null;
    const wanted = d.text('pagina', 300);
    const pages = publicPages(this.store.getRawDatabase(), ctx.organizationId, ctx.branchId);
    return pages.find((p) => p.path === wanted) ?? pick(pages, wanted, (p) => p.title, 'la página');
  }

  private messageCampaign(ctx: CopilotContext, d: ActionInput, channel: CampaignChannel): PreparedAction {
    const text = d.text('texto', 900);
    const name = d.text('nombre', 80);
    const audience = channel === 'whatsapp' ? this.audience(d) : { segment: 'todos' as const, tag: '' };
    const page = this.page(ctx, d);
    const when = this.when(ctx, d);
    const templateName = d.optional('plantilla', 512) ?? '';
    const state = this.campaigns.state(ctx.organizationId, ctx.branchId, ctx.session.role === 'owner');
    const reach = channel === 'whatsapp' ? state.reach[audience.segment] : state.socialReach[channel];
    const connected = channel === 'whatsapp' ? state.whatsapp.connected : state.connections[channel];
    if (when !== 'borrador' && !connected) {
      throw new BadRequestException(
        `${CAMPAIGN_CHANNEL_LABELS[channel]} no está conectado. Ofrece guardarla como borrador y di dónde se conecta.`,
      );
    }
    if (when === 'ahora' && reach === 0) {
      throw new BadRequestException('Hoy no hay nadie a quien se le pueda enviar en ese grupo.');
    }
    return {
      title: `${when === 'borrador' ? 'Guardar' : when === 'ahora' ? 'Enviar' : 'Programar'} la campaña ${quoted(name)}`,
      lines: [
        `Por ${CAMPAIGN_CHANNEL_LABELS[channel]} a: ${
          channel === 'whatsapp' ? EMAIL_SEGMENT_LABELS[audience.segment].replace('correos', 'WhatsApp') : 'quienes escribieron hace poco'
        }${audience.tag ? `, con la etiqueta ${quoted(audience.tag)}` : ''} (hasta ${reach} hoy)`,
        `Mensaje: ${renderCampaign(text, { nombre: 'Ana', negocio: state.business, enlace: page ? '(enlace)' : '' })}`,
        ...(page ? [`Enlace a: ${page.title}`] : []),
        ...(templateName ? [`Plantilla de Meta: ${templateName}`] : []),
        when === 'borrador'
          ? 'No se envía todavía'
          : when === 'ahora'
            ? `Se envía ahora; respeta el horario de ${state.limits.fromHour}:00 a ${state.limits.toHour}:00`
            : `Se envía el ${when.replace('T', ' a las ')}`,
      ],
      run: (now) => {
        const { campaign } = this.campaigns.save(
          now.organizationId,
          now.branchId,
          null,
          { channel, name, text, path: page?.path ?? '', templateName, audience },
          now.actor,
        );
        if (when === 'borrador') return this.sentNote(name, when);
        try {
          this.campaigns.launch(
            now.organizationId,
            now.branchId,
            campaign.id,
            when === 'ahora' ? null : when,
            now.webOrigin(),
            now.actor,
          );
          return this.sentNote(name, when);
        } catch (error) {
          return `${quoted(name)} quedó como borrador, sin enviarse: ${reasonOf(error)}`;
        }
      },
    };
  }

  private emailCampaign(ctx: CopilotContext, d: ActionInput): PreparedAction {
    const name = d.text('nombre', 80);
    const subject = d.text('asunto', 150);
    const body = d.text('texto', 5000);
    const title = d.optional('titulo', 150) ?? subject;
    const audience = this.audience(d);
    const page = this.page(ctx, d);
    const buttonText = page ? (d.optional('botonTexto', 40) ?? 'Ver más') : '';
    const when = this.when(ctx, d);
    const state = this.emails.state(ctx.organizationId, ctx.branchId, ctx.session.role === 'owner');
    if (when !== 'borrador' && !state.connection) {
      throw new BadRequestException(
        'El correo no está conectado. Ofrece guardarlo como borrador; se conecta en Marketing, Correos masivos.',
      );
    }
    if (when === 'ahora' && state.reach[audience.segment] === 0) {
      throw new BadRequestException('Hoy no hay nadie que acepte correos en ese grupo.');
    }
    return {
      title: `${when === 'borrador' ? 'Guardar' : when === 'ahora' ? 'Enviar' : 'Programar'} el correo ${quoted(name)}`,
      lines: [
        `A: ${EMAIL_SEGMENT_LABELS[audience.segment]}${audience.tag ? `, con la etiqueta ${quoted(audience.tag)}` : ''} (${state.reach[audience.segment]} hoy)`,
        `Asunto: ${subject}`,
        `Título: ${title}`,
        `Texto: ${body}`,
        ...(page ? [`Botón ${quoted(buttonText)} a: ${page.title}`] : []),
        when === 'borrador'
          ? 'No se envía todavía'
          : when === 'ahora'
            ? 'Se envía ahora'
            : `Se envía el ${when.replace('T', ' a las ')}`,
      ],
      run: (now) => {
        const { campaign } = this.emails.save(
          now.organizationId,
          now.branchId,
          null,
          {
            name,
            content: {
              subject,
              title,
              body,
              buttonText,
              buttonUrl: page ? `${now.webOrigin()}${page.path}` : '',
            },
            audience,
          },
          now.actor,
        );
        if (when === 'borrador') return this.sentNote(name, when);
        try {
          this.emails.launch(
            now.organizationId,
            now.branchId,
            campaign.id,
            when === 'ahora' ? null : when,
            { api: now.apiOrigin, web: now.webOrigin() },
            now.actor,
          );
          return this.sentNote(name, when);
        } catch (error) {
          return `${quoted(name)} quedó como borrador, sin enviarse: ${reasonOf(error)}`;
        }
      },
    };
  }
}
