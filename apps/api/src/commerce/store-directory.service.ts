import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  DEFAULT_STORE_DESIGN,
  DEFAULT_STORE_LISTING,
  MEXICO_STATES,
  STORE_CUISINES,
  STORE_DAY_LABELS,
  findDeliveryZone,
  storeOpenState,
  type CatalogProduct,
  type DeliveryZoneConfig,
  type RestaurantCard,
  type SessionContext,
  type StorefrontConfig,
  type StoreListingOverview,
  type StoreListingSettings,
  type StoreWeekHours,
} from '@mesa-norte/contracts';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { onlineProducts, storeCatalogStatus } from './online-products';

const MAX_ZONES = 30;
const MAX_ZIPS = 200;
/** El municipio con más códigos postales del país no llega a esta cantidad */
const MAX_CITY_ZIPS = 2000;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Sin acentos ni mayúsculas, para buscar como escribe la gente */
const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** Restaurantes que aparecen en la app de Restia y cómo entrega cada uno */
@Injectable()
export class StoreDirectoryService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saas: SaasBillingService,
  ) {}

  private config(session: SessionContext, branchId: string): StorefrontConfig {
    const config = this.store.getRawDatabase().storefrontByBranch[branchId];
    if (!config || config.organizationId !== session.organization.id) {
      throw new NotFoundException('Esta sucursal no tiene tienda en línea.');
    }
    return config;
  }

  overview(session: SessionContext, branchId: string): StoreListingOverview {
    const config = this.config(session, branchId);
    return {
      ...DEFAULT_STORE_LISTING,
      ...config.listing,
      pickupEnabled: config.pickupEnabled,
      deliveryZones: config.deliveryZones,
      slug: config.slug,
      brandTitle: config.brandTitle,
      catalog: storeCatalogStatus(
        this.store.getRawDatabase(),
        session.organization.id,
        branchId,
      ),
    };
  }

  save(
    session: SessionContext,
    branchId: string,
    input: Partial<StoreListingSettings>,
  ): StoreListingOverview {
    const config = this.config(session, branchId);
    const cuisine = STORE_CUISINES.find((c) => c === input.cuisine);
    if (!cuisine) throw new BadRequestException('Elige el tipo de comida.');
    const hours = this.readHours(input.hours);
    const deliveryZones = this.readZones(input.deliveryZones);
    const pickupEnabled = input.pickupEnabled === true;
    const listed = input.listed === true;
    if (listed) {
      if (!hours) {
        throw new BadRequestException('Captura tu horario para aparecer en la app de Restia.');
      }
      if (!pickupEnabled && deliveryZones.length === 0) {
        throw new BadRequestException(
          'Activa «Recoger en el local» o agrega una zona de entrega para aparecer en la app.',
        );
      }
    }
    config.listing = { listed, cuisine, paused: input.paused === true, hours };
    config.pickupEnabled = pickupEnabled;
    config.deliveryZones = deliveryZones;
    config.updatedAt = new Date().toISOString();
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'store_listing.updated',
      targetType: 'storefront',
      targetId: branchId,
      reason: `App de Restia: ${listed ? 'visible' : 'no visible'} · ${deliveryZones.length} zonas de entrega${config.listing.paused ? ' · pedidos en pausa' : ''}`,
    });
    return this.overview(session, branchId);
  }

  private readHours(value: unknown): StoreWeekHours | null {
    if (value === null || value === undefined) return null;
    if (!Array.isArray(value) || value.length !== 7) {
      throw new BadRequestException('Horario no válido.');
    }
    const hours = value.map((day, index) => {
      if (day === null) return null;
      const { open, close } = (day ?? {}) as { open?: string; close?: string };
      if (!TIME.test(open ?? '') || !TIME.test(close ?? '')) {
        throw new BadRequestException(`Revisa el horario del ${STORE_DAY_LABELS[index]!.toLowerCase()}.`);
      }
      return { open: open!, close: close! };
    });
    if (hours.every((day) => day === null)) {
      throw new BadRequestException('Marca al menos un día abierto.');
    }
    return hours;
  }

  private readZones(value: unknown): DeliveryZoneConfig[] {
    if (!Array.isArray(value) || value.length > MAX_ZONES) {
      throw new BadRequestException(`Puedes tener hasta ${MAX_ZONES} zonas de entrega.`);
    }
    // Una zona con códigos propios puede estar dentro de la del municipio, con otro envío
    const taken = { city: new Set<string>(), own: new Set<string>() };
    return value.map((raw: Partial<DeliveryZoneConfig> | null) => {
      const name = text(raw?.name, 60);
      if (!name) throw new BadRequestException('Escribe el nombre de cada zona de entrega.');
      const wholeCity = raw?.wholeCity === true;
      const used = wholeCity ? taken.city : taken.own;
      const zipCodes = [
        ...new Set((Array.isArray(raw?.zipCodes) ? raw.zipCodes : []).map((z) => String(z).trim())),
      ];
      if (zipCodes.length === 0 || zipCodes.length > (wholeCity ? MAX_CITY_ZIPS : MAX_ZIPS)) {
        throw new BadRequestException(`Escribe los códigos postales de «${name}».`);
      }
      for (const zip of zipCodes) {
        if (!/^\d{5}$/.test(zip)) {
          throw new BadRequestException(`El código postal «${zip.slice(0, 10)}» debe tener 5 números.`);
        }
        if (used.has(zip)) {
          throw new BadRequestException(`El código postal ${zip} está en dos zonas.`);
        }
        used.add(zip);
      }
      const state = MEXICO_STATES.find((s) => s.name === raw?.state)?.name;
      const city = text(raw?.city, 80);
      if (wholeCity && !(state && city)) {
        throw new BadRequestException(`Elige el estado y la ciudad de «${name}».`);
      }
      const zipPrefixes = [
        ...new Set(Array.isArray(raw?.zipPrefixes) ? raw.zipPrefixes.map(String) : []),
      ].filter((prefix) => /^\d{3}$/.test(prefix));
      const minOrderCents = raw?.minOrderCents;
      const deliveryFeeCents = raw?.deliveryFeeCents;
      const etaMinutes = raw?.etaMinutes;
      const money = (cents: unknown): cents is number =>
        Number.isInteger(cents) && (cents as number) >= 0 && (cents as number) <= 1_000_000;
      if (!money(minOrderCents) || !money(deliveryFeeCents)) {
        throw new BadRequestException(`Revisa el envío y el pedido mínimo de «${name}».`);
      }
      if (!Number.isInteger(etaMinutes) || etaMinutes! < 5 || etaMinutes! > 240) {
        throw new BadRequestException(`El tiempo de entrega de «${name}» va de 5 a 240 minutos.`);
      }
      return {
        id: text(raw?.id, 60) || `zone-${crypto.randomUUID()}`,
        name,
        ...(state ? { state } : {}),
        ...(state && city ? { city } : {}),
        zipCodes,
        ...(wholeCity ? { wholeCity, zipPrefixes: zipPrefixes.slice(0, 200) } : {}),
        minOrderCents,
        deliveryFeeCents,
        etaMinutes: etaMinutes!,
      };
    });
  }

  /** Solo datos que el restaurante eligió publicar */
  search(query: { q?: unknown; cp?: unknown }, now = new Date()): RestaurantCard[] {
    const db = this.store.getRawDatabase();
    const words = plain(text(query.q, 60)).split(' ').filter(Boolean);
    const zip = text(query.cp, 5);
    const cards: RestaurantCard[] = [];
    for (const config of Object.values(db.storefrontByBranch)) {
      const { listing } = config;
      if (!listing?.listed || this.saas.isBlocked(config.organizationId)) continue;
      const branch = db.branches.find((b) => b.id === config.branchId);
      if (!branch) continue;
      const products = onlineProducts(db, config.organizationId, config.branchId);

      const has = (value: string) => {
        const target = plain(value);
        return words.every((w) => target.includes(w));
      };
      const matches = words.length ? products.filter((p) => has(p.name)).map((p) => p.name) : [];
      if (words.length && !matches.length && !has(`${config.brandTitle} ${listing.cuisine}`)) continue;

      const zone = findDeliveryZone(config.deliveryZones, zip);
      const { design } = config;
      cards.push({
        slug: config.slug,
        name: config.brandTitle,
        city: branch.city,
        cuisine: listing.cuisine,
        tagline: design?.tagline ?? '',
        logoId: design?.logoId ?? null,
        heroId: design?.heroId ?? null,
        color: design?.primary ?? DEFAULT_STORE_DESIGN.primary,
        // Quedarse sin productos no lo quita de la app: se ve, pero no recibe pedidos
        state: products.length
          ? storeOpenState(listing, branch.timezone, now)
          : { open: false, message: 'Sin productos disponibles por ahora' },
        pickup: config.pickupEnabled,
        delivers: config.deliveryZones.length > 0,
        delivery: zone
          ? {
              feeCents: zone.deliveryFeeCents,
              minOrderCents: zone.minOrderCents,
              etaMinutes: zone.etaMinutes,
            }
          : null,
        matches: matches.slice(0, 3),
      });
    }
    const rank = (c: RestaurantCard) => (c.state.open ? 0 : 2) + (zip && !c.delivery ? 1 : 0);
    return cards.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'es'));
  }
}
