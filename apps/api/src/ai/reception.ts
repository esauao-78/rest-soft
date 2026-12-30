import {
  evaluateProductSelection,
  formatMxn,
  resolveProductBasePriceCents,
  STORE_DAY_LABELS,
  type CatalogProduct,
  type StoreWeekHours,
  type WhatsAppDraftCartItem,
  type WhatsAppFulfillment,
} from '@mesa-norte/contracts';
import { storePriceChannel } from '../commerce/commerce.service';
import { whatsappPhoto } from '../commerce/product-photo';

/** El mismo precio que muestra la tienda en línea, también a domicilio */
export const CHAT_PRICE_CHANNEL = storePriceChannel('recoleccion');

export interface ReceptionLine {
  productId: string;
  quantity: number;
  note: string;
  variantId: string | null;
  optionIds: string[];
}

export interface ReceptionAnswer {
  items: ReceptionLine[];
  reply: string;
  needsPerson: boolean;
  complaint: boolean;
  /** Para el equipo, no para el cliente */
  caseSummary: string;
  fulfillment: WhatsAppFulfillment | null;
  address: string;
  zipCode: string;
  customerName: string;
  /** Platillos cuya foto se manda después de la respuesta */
  photoProductIds: string[];
  /** Lo que se ve en la imagen que mandó el cliente */
  imageSeen: string;
  paymentProof: boolean;
}

/** Más fotos por respuesta llenarían el chat */
const MAX_PHOTOS = 3;

const text = { type: 'string' };
export const RECEPTION_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          productId: text,
          cantidad: { type: 'integer' },
          varianteId: text,
          extraIds: { type: 'array', items: text },
          nota: text,
        },
        required: ['productId', 'cantidad', 'varianteId', 'extraIds', 'nota'],
        additionalProperties: false,
      },
    },
    entrega: { type: 'string', enum: ['recoger', 'domicilio', 'sin_definir'] },
    direccion: text,
    codigoPostal: text,
    nombre: text,
    respuesta: text,
    necesitaPersona: { type: 'boolean' },
    esQueja: { type: 'boolean' },
    resumenParaEquipo: text,
    fotos: { type: 'array', items: text },
    imagen: { type: 'string', enum: ['sin_imagen', 'platillo', 'comprobante', 'otra'] },
    descripcionImagen: text,
  },
  required: [
    'items',
    'entrega',
    'direccion',
    'codigoPostal',
    'nombre',
    'respuesta',
    'necesitaPersona',
    'esQueja',
    'resumenParaEquipo',
    'fotos',
    'imagen',
    'descripcionImagen',
  ],
  additionalProperties: false,
};

const clean = (value: unknown, max: number) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

/** Valida lo que devolvió el modelo; descarta lo que no cumpla */
export function readReceptionAnswer(data: unknown): ReceptionAnswer {
  const raw = data as Record<string, unknown>;
  const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, 40).flatMap((entry) => {
    const item = entry as Record<string, unknown> | null;
    const quantity = Number(item?.cantidad);
    if (typeof item?.productId !== 'string' || !Number.isInteger(quantity)) return [];
    if (quantity < 1 || quantity > 50) return [];
    return [
      {
        productId: item.productId,
        quantity,
        note: clean(item.nota, 200),
        variantId: clean(item.varianteId, 100) || null,
        optionIds: (Array.isArray(item.extraIds) ? item.extraIds : [])
          .filter((id): id is string => typeof id === 'string')
          .slice(0, 30),
      },
    ];
  });
  return {
    items,
    reply: clean(raw.respuesta, 1500),
    needsPerson: raw.necesitaPersona === true || raw.esQueja === true,
    complaint: raw.esQueja === true,
    caseSummary: clean(raw.resumenParaEquipo, 400),
    fulfillment:
      raw.entrega === 'domicilio'
        ? 'domicilio'
        : raw.entrega === 'recoger'
          ? 'recoleccion'
          : null,
    address: clean(raw.direccion, 300),
    zipCode: clean(raw.codigoPostal, 10).replace(/\D/g, '').slice(0, 5),
    customerName: clean(raw.nombre, 80),
    photoProductIds: [
      ...new Set(
        (Array.isArray(raw.fotos) ? raw.fotos : []).filter(
          (id): id is string => typeof id === 'string',
        ),
      ),
    ].slice(0, MAX_PHOTOS),
    imageSeen: clean(raw.descripcionImagen, 200),
    paymentProof: raw.imagen === 'comprobante',
  };
}

/** Precio del catálogo y lo que falta elegir; la IA nunca pone precios */
export function priceLine(
  product: CatalogProduct,
  branchId: string,
  line: ReceptionLine,
): { item: WhatsAppDraftCartItem; missing: string | null } {
  const variant = product.variants.find((v) => v.id === line.variantId) ?? null;
  const known = new Set(product.modifierGroups.flatMap((g) => g.options.map((o) => o.id)));
  const selectedOptionIds = [...new Set(line.optionIds)].filter((id) => known.has(id));
  const onlyVariant = product.variants.length === 1 ? product.variants[0]! : null;
  const chosen = variant ?? onlyVariant;
  const result = evaluateProductSelection(product, {
    branchId,
    channel: CHAT_PRICE_CHANNEL,
    variantId: chosen?.id ?? null,
    selectedOptionIds,
  });

  let missing: string | null = null;
  if (product.variants.length > 1 && !variant) {
    missing = `¿Cuál quieres de «${product.name}»? ${product.variants.map((v) => v.name).join(', ')}.`;
  } else if (!result.ok) {
    const group = product.modifierGroups.find((g) => {
      const count = g.options.filter((o) => selectedOptionIds.includes(o.id)).length;
      return count < (g.required ? Math.max(1, g.minSelect) : g.minSelect) || count > g.maxSelect;
    });
    const options = (group?.options ?? []).filter((o) => o.available).map((o) => o.name);
    missing = `Para «${product.name}»: ${result.error ?? 'revisa los extras.'}${
      options.length > 0 ? ` Opciones: ${options.join(', ')}.` : ''
    }`;
  }

  return {
    item: {
      productId: product.id,
      name: chosen ? `${product.name} (${chosen.name})` : product.name,
      quantity: line.quantity,
      unitPriceCents:
        result.unitPriceCents ??
        resolveProductBasePriceCents(product, branchId, CHAT_PRICE_CHANNEL),
      note: line.note,
      ...(chosen ? { variantId: chosen.id } : {}),
      ...(selectedOptionIds.length > 0 ? { selectedOptionIds } : {}),
    },
    missing,
  };
}

/** Menú compacto para el modelo, con lo necesario para elegir tamaño y extras */
export function menuForModel(products: CatalogProduct[], branchId: string) {
  return products.map((p) => ({
    productId: p.id,
    nombre: p.name,
    precio: formatMxn(resolveProductBasePriceCents(p, branchId, CHAT_PRICE_CHANNEL)),
    ...(p.description?.trim() ? { descripcion: p.description.trim().slice(0, 160) } : {}),
    ...(p.comboItems?.length ? { incluye: p.comboItems } : {}),
    ...(whatsappPhoto(p) ? { tieneFoto: true } : {}),
    ...(p.variants.length > 0
      ? {
          variantes: p.variants.map((v) => ({
            varianteId: v.id,
            nombre: v.name,
            suma: formatMxn(v.priceDeltaCents),
          })),
        }
      : {}),
    ...(p.modifierGroups.length > 0
      ? {
          extras: p.modifierGroups.map((g) => ({
            grupo: g.name,
            obligatorio: g.required || g.minSelect > 0,
            maximo: g.maxSelect,
            opciones: g.options
              .filter((o) => o.available)
              .map((o) => ({ extraId: o.id, nombre: o.name, suma: formatMxn(o.priceCents) })),
          })),
        }
      : {}),
  }));
}

export function weekHoursText(hours: StoreWeekHours): string {
  return STORE_DAY_LABELS.map((day, index) => {
    const shift = hours[index];
    return `${day}: ${shift ? `${shift.open} a ${shift.close}` : 'cerrado'}`;
  }).join('; ');
}

/** Solo una confirmación clara crea el pedido: ni preguntas ni «todavía no confirmo» */
export function isOrderConfirmation(message: string): boolean {
  const plain = message
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  return (
    plain.length <= 60 &&
    /\b(confirmo|confirmado|confirmar|dale|adelante)\b/.test(plain) &&
    !/[?¿]|\b(no|cancel\w*|antes|pero|agreg\w*|cambi\w*|quit\w*|falta\w*|espera\w*|sin|tambien)\b/.test(plain)
  );
}

/** Respaldo para cuando la conversación pasa a una persona sin que la IA la haya leído */
export function soundsLikeComplaint(message: string): boolean {
  return /\bquej|\breclam|p[eé]simo|p[eé]sima|mal[ao] (servicio|atenci[oó]n)|\bfr[ií][ao]s?\b.*\blleg|\blleg.*\bfr[ií][ao]s?\b|equivocad|incomplet|nunca lleg|no (me )?ha llegado|devu[eé]lv|reembols/i.test(
    message,
  );
}
