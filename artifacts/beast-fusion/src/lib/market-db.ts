import { requireDb, type ElementType, type Rarity } from './beast-db';

export type MarketRarity = Extract<Rarity, 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythical'>;
export type MarketCard = {
  id: string;
  name: string;
  element: ElementType;
  power: number;
  rarity: MarketRarity;
  species: string;
  art_seed: number;
  shared_image_path: string | null;
};
export type MarketVariantCard = MarketCard & {
  variant_id: string;
  variant_label: string;
  parent_name: string;
  secondary_element?: ElementType | null;
  tertiary_element?: ElementType | null;
  category?: string | null;
};
export type MarketSlot = {
  rarity: MarketRarity;
  price: number;
  card: MarketCard | null;
  purchased: boolean;
  owned_copies: number;
};
export type MarketVariantSlot = {
  price: number;
  card: MarketVariantCard | null;
  purchased: boolean;
  owned_copies: number;
};
export type MarketState = {
  server_time: string;
  period_start: string;
  next_restock_at: string;
  slots: MarketSlot[];
  variant_slot?: MarketVariantSlot;
};
export type MarketPurchaseResult = {
  market: MarketState;
  purchase: { rarity: MarketRarity; price: number; card: MarketCard };
  already_applied: boolean;
};

export async function loadMarketState(): Promise<MarketState> {
  const { data, error } = await requireDb().rpc('bf_market_state');
  if (error) throw error;
  return data as MarketState;
}

export async function buyMarketCard(requestId: string, rarity: MarketRarity): Promise<MarketPurchaseResult> {
  const { data, error } = await requireDb().rpc('bf_market_purchase', {
    p_request: requestId,
    p_rarity: rarity,
  });
  if (error) throw error;
  return data as MarketPurchaseResult;
}

export async function buyMarketVariant(requestId: string): Promise<{
  market: MarketState;
  purchase: { price: number; variant: MarketVariantCard };
  already_applied: boolean;
}> {
  const { data, error } = await requireDb().rpc('bf_market_purchase_variant', {
    p_request: requestId,
  });
  if (error) throw error;
  return data as {
    market: MarketState;
    purchase: { price: number; variant: MarketVariantCard };
    already_applied: boolean;
  };
}
