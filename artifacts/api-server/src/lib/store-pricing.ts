export const BUNDLE_BASE_CENTS: Record<string, number> = {
  'coins-20000': 500,
  'custom-voucher': 500,
  'fusion-cells-5': 100,
  'fusion-cells-20': 300,
  'fusion-cells-50': 500,
  'coin-shield-1': 100,
  'coin-shield-3': 200,
  'coin-shield-10': 500,
  'daily-spin-paid': 100,
  'cloudflare-art-retries': 100,
};

export const FIXED_OFFERS: Record<string, { quantity: number; price_cents: number }> = {
  'supporter-30': { quantity: 1, price_cents: 500 },
  'mythic-fusion': { quantity: 1, price_cents: 200 },
  'devotional-pack-30': { quantity: 1, price_cents: 1_000 },
  'custom-trophy-voucher': { quantity: 1, price_cents: 200 },
};

export function storePriceCents(sku: string, quantity: number): number | null {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) return null;
  const fixed = FIXED_OFFERS[sku];
  if (fixed) return quantity === fixed.quantity ? fixed.price_cents : null;
  const base = BUNDLE_BASE_CENTS[sku];
  if (!base) return null;
  return base * quantity;
}

export function storeBonus(sku: string, quantity: number) {
  const percent = sku === 'coins-20000' && quantity > 1
    ? Math.min(25, (quantity - 1) * 5)
    : 0;
  const bonusItems = sku.startsWith('fusion-cells-') || sku.startsWith('coin-shield-')
    ? quantity >= 7 ? 5 : quantity >= 4 ? 3 : quantity >= 2 ? 1 : 0
    : 0;
  return { bonus_percent: percent, bonus_quantity: bonusItems };
}
