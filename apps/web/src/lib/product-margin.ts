export interface ProductMargin {
  marginCents: number;
  /** Qué parte del precio es ganancia */
  marginPercent: number | null;
  /** Cuánto se le sube al costo */
  markupPercent: number | null;
}

export function productMargin(priceCents: number, costCents: number | null): ProductMargin | null {
  if (costCents === null) return null;
  const marginCents = priceCents - costCents;
  const percent = (of: number) => (of > 0 ? Math.round((marginCents / of) * 1000) / 10 : null);
  return { marginCents, marginPercent: percent(priceCents), markupPercent: percent(costCents) };
}
