import { requireDb, type CardRecord } from './beast-db';
import { FAKIMAL_ODDS_NUMERATOR } from './fakimal-odds';
import { catalogMemoryRpc } from './catalog-memory-api';

export const FAKIMAL_ROGUELITE_PACK_RP_REQUIRED = 500;

export type FakimalCurrency = 'coins' | 'medals' | 'gems' | 'rp';
export type FakimalPayment = FakimalCurrency | 'free';
export type FakimalPackReward =
  | { kind: 'fakimal' }
  | { kind: 'animal' }
  | { kind: 'variant'; variant: { id: string; label: string; parent_name: string | null; image_path: string | null } }
  | { kind: 'xp_cosmetic'; account_xp: 500; cosmetic: { id: string; key: string; kind: string; name: string; symbol: string } };
export type FakimalPurchase = {
  request_id: string;
  currency: FakimalPayment;
  cost: number;
  denominator: number;
  numerator: 1 | 7;
  next_denominator: number;
  jackpot: boolean;
  card: CardRecord | null;
  reward?: FakimalPackReward | null;
  created_at: string;
};
export type FakimalShopState = {
  denominator: number;
  numerator: 7;
  regular_available: number;
  unowned_regular_available: number;
  unique_available: number;
  balances: Record<FakimalCurrency, number>;
  prices: Record<FakimalCurrency, number>;
  daily_free: { available: boolean; ready_at: string | null };
  roguelite_progress: {
    total_rp_earned: number;
    rp_toward_pack: number;
    packs_ready: number;
  };
  last_purchase: FakimalPurchase | null;
};

function validState(value: unknown): value is FakimalShopState {
  const s = value as FakimalShopState | null;
  return !!s && s.numerator === FAKIMAL_ODDS_NUMERATOR
    && Number.isInteger(s.denominator) && s.denominator >= FAKIMAL_ODDS_NUMERATOR && s.denominator <= 7777
    && Number.isInteger(s.regular_available) && Number.isInteger(s.unique_available)
    && Number.isInteger(s.unowned_regular_available) && s.unowned_regular_available >= 0
    && typeof s.daily_free?.available === 'boolean'
    && (s.daily_free.ready_at === null || (typeof s.daily_free.ready_at === 'string' && Number.isFinite(Date.parse(s.daily_free.ready_at))))
    && Number.isInteger(s.roguelite_progress?.total_rp_earned)
    && Number.isInteger(s.roguelite_progress?.rp_toward_pack)
    && s.roguelite_progress.rp_toward_pack >= 0 && s.roguelite_progress.rp_toward_pack < FAKIMAL_ROGUELITE_PACK_RP_REQUIRED
    && Number.isInteger(s.roguelite_progress?.packs_ready) && s.roguelite_progress.packs_ready >= 0
    && ['coins', 'medals', 'gems', 'rp'].every(key => {
      const currency = key as FakimalCurrency;
      return Number.isFinite(s.balances?.[currency]) && Number.isFinite(s.prices?.[currency]);
    });
}

function validPurchase(value: unknown): value is FakimalPurchase {
  const purchase = value as FakimalPurchase | null;
  if (!purchase || !purchase.request_id || ![1, 7].includes(purchase.numerator)) return false;
  const kind = purchase.reward?.kind ?? 'fakimal';
  if (kind === 'fakimal') return Boolean(purchase.card?.id);
  if (kind === 'animal') return Boolean(purchase.card?.id && purchase.card.category === 'Animal');
  if (kind === 'variant') return Boolean(purchase.reward && 'variant' in purchase.reward && purchase.reward.variant?.id);
  if (kind === 'xp_cosmetic') return Boolean(purchase.reward && 'cosmetic' in purchase.reward
    && purchase.reward.account_xp === 500 && purchase.reward.cosmetic?.id);
  return false;
}

export async function loadFakimalShop(): Promise<FakimalShopState> {
  const { data, error } = await requireDb().rpc('bf_fakimal_shop_state')
    .abortSignal(AbortSignal.timeout(15_000));
  if (error) throw error;
  if (!validState(data)) throw new Error('Fakimal pack details could not be loaded. Please try again.');
  return data;
}
export async function buyFakimalPack(requestId: string, currency: FakimalPayment): Promise<{ state: FakimalShopState; purchase: FakimalPurchase }> {
  const { data: rawData, error } = await catalogMemoryRpc('bf_buy_fakimal_pack', {
    p_request: requestId, p_currency: currency, p_numerator: FAKIMAL_ODDS_NUMERATOR,
  });
  if (error) {
    // Explicit rejections roll back the canonical database purchase. A
    // transport error keeps the original request so its receipt can be recovered.
    const purchaseRejected = ['P0001', '22023', '22P02', '23503', '23514', '23505', '57014', '42501'].includes(error.code);
    throw Object.assign(new Error(error.message), { code: error.code, status: error.status, purchaseRejected });
  }
  const data = rawData as { state: FakimalShopState; purchase: FakimalPurchase } | null;
  if (!validState(data?.state) || !validPurchase(data?.purchase) || data.purchase.request_id !== requestId
    || data.purchase.currency !== currency) {
    throw new Error('The purchase result could not be confirmed. Retry the same purchase to recover your saved reward.');
  }
  return data;
}
