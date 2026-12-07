import { requireDb } from './beast-db';
import type { DailySpinnerReward } from './daily-spinner-db';
export type PaidSpinResult = {
  paid_spin_number: number;
  category: string;
  reward: DailySpinnerReward;
  bonus_mythic?: Extract<DailySpinnerReward, { kind: 'card' }> | null;
};
export type StoreOrder = { id: string; sku: string; quantity: number; price_cents: number; status: string; checkout_url: string | null; created_at: string; result: { coins?: number; bonus_coins?: number; voucher_id?: string; voucher_ids?: string[]; coin_shields?: number; bonus_coin_shields?: number; fusion_cells?: number; bonus_fusion_cells?: number; artwork_retry_credits?: number; daily_spin_rewards?: PaidSpinResult[]; paid_spin_count?: number; devotional_pack_expires_at?: string; devotional_pack_credits_per_day?: number; devotional_pack_total_credits?: number; mythic_fusion_pending?: boolean; mythic_fusion?: { id: string; name: string; element: string; secondary_element: string | null; tertiary_element: string | null; power: number; rarity: string }; supporter_fusion?: { id: string; name: string; element: string; secondary_element: string | null; tertiary_element: string | null; power: number; rarity: string }; supporter_avatar_cosmetic?: { type: string; key: string; name: string; animated: boolean; already_owned: boolean }; supporter_username_effect?: { key: string; name: string; expires_at: string } } | null };
export type StoreState = {
  connected: boolean;
  offers: { sku: string; quantity: number; price_cents: number; usd: number; bonus_percent: number; bonus_quantity: number }[];
  orders: StoreOrder[];
  vouchers: { id: string; status: string; name: string | null; admin_note: string | null }[];
  trophy_vouchers?: CustomTrophyVoucher[];
  coin_shields?: number;
  artwork_retry_credits?: number | null;
  minimum_age?: number;
  country_eligibility?: string;
  randomized_enabled?: boolean;
};
export type CustomTrophyVoucher = { id: string; status: 'available' | 'pending' | 'rejected' | 'approved'; name: string | null; image_path: string | null; is_public: boolean; admin_note: string | null; trophy_id?: string | null };
export type StoreAcknowledgementKind = 'purchase_terms' | 'age_eligibility';
export type StoreAcknowledgements = Record<StoreAcknowledgementKind, boolean>;

function parseStoreAcknowledgements(value: unknown): StoreAcknowledgements {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Saved purchase confirmations could not be read. Please retry.');
  }
  const row = value as Record<string, unknown>;
  return {
    purchase_terms: row.purchase_terms === true,
    age_eligibility: row.age_eligibility === true,
  };
}

async function call<T>(action: string, body?: object): Promise<T> {
  const { data } = await requireDb().auth.getSession();
  if (!data.session) throw new Error('Sign in again to use the store.');
  const response = await fetch(`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/beast/store/${action}`, {
    method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${data.session.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The store is unavailable. Please try again later.');
  return result as T;
}
export const loadStore = () => call<StoreState>('state');
export async function loadStoreAcknowledgements(): Promise<StoreAcknowledgements> {
  const { data, error } = await requireDb().rpc('bf_store_purchase_acknowledgements');
  if (error) throw error;
  return parseStoreAcknowledgements(data);
}
export async function acceptStoreAcknowledgement(kind: StoreAcknowledgementKind): Promise<StoreAcknowledgements> {
  const { data, error } = await requireDb().rpc('bf_store_purchase_acknowledgements', { p_acceptance: kind });
  if (error) throw error;
  return parseStoreAcknowledgements(data);
}
export const startStoreCheckout = (sku: string, quantity: number, request_id: string, buyer_eligibility_confirmed: boolean) =>
  call<{ order_id: string; purchase_url: string }>('checkout', { sku, quantity, request_id, buyer_eligibility_confirmed });
export const verifyStoreOrder = (order_id: string) => call<{ status: string; message?: string }>('verify', { order_id });
