import { cosmeticsState, type CosmeticKind } from './cosmetics-db';
import { catalogMemoryRpc } from './catalog-memory-api';
import { retryTrophyRequest } from './trophy-retry';

export type MedalsGemsShopCurrency = 'medals' | 'gems';

export type MedalsGemsShopOffer = {
  slot: number;
  kind: CosmeticKind;
  key: string;
  name: string;
  symbol: string;
  animated: boolean;
  owned_copies?: number | null;
  medals_price: number;
  gems_price: number;
};

export type MedalsGemsShopState = {
  rotation_start: string;
  next_at: string;
  server_now: string;
  offers: MedalsGemsShopOffer[];
  medals_balance: number;
  gems_balance: number;
};

export type MedalsGemsShopPurchase = {
  request_id: string;
  rotation_start: string;
  slot: number;
  offer: MedalsGemsShopOffer;
  currency: MedalsGemsShopCurrency;
  amount: number;
  item_id: string;
  medals_balance: number;
  gems_balance: number;
  already_applied: boolean;
};

async function memoryRpc<T>(rpc: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await catalogMemoryRpc(rpc, args);
  if (error) throw Object.assign(new Error(error.message), { code: error.code, status: error.status });
  return data as T;
}

export function loadMedalsGemsShopState(): Promise<MedalsGemsShopState> {
  return Promise.all([
    memoryRpc<MedalsGemsShopState>('bf_medals_gems_shop_state'),
    cosmeticsState().catch(() => null),
  ]).then(([shop, cosmetics]) => {
    const ownedCounts = new Map<string, number>();
    for (const item of cosmetics?.items ?? []) {
      const identity = `${item.kind}\u0000${item.key}`;
      ownedCounts.set(identity, (ownedCounts.get(identity) ?? 0) + 1);
    }
    return {
      ...shop,
      offers: shop.offers.map(offer => ({
        ...offer,
        owned_copies: cosmetics
          ? ownedCounts.get(`${offer.kind}\u0000${offer.key}`) ?? 0
          : null,
      })),
    };
  });
}

export function buyMedalsGemsCosmetic(
  requestId: string,
  rotationStart: string,
  slot: number,
  currency: MedalsGemsShopCurrency,
): Promise<MedalsGemsShopPurchase> {
  return retryTrophyRequest(() => memoryRpc<MedalsGemsShopPurchase>('bf_medals_gems_shop_buy', {
    p_request_id: requestId,
    p_rotation_start: rotationStart,
    p_slot: slot,
    p_currency: currency,
  }));
}
