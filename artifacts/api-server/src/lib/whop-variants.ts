import type Whop from '@whop/sdk';

export type StoreVariant = {
  id: string;
  account?: { id: string } | null;
  company?: { id: string } | null;
  product: { id: string } | null;
  plan_type: string;
  currency: string;
  initial_price: number;
  visibility: string;
};

/** Whop's successor resource retains plan_ IDs, including IDs on existing orders. */
export function retrieveStoreVariant(client: Pick<Whop, 'get'>, id: string) {
  if (!/^plan_[a-zA-Z0-9]+$/.test(id)) throw new Error('Invalid Whop variant ID.');
  // Use the authenticated SDK transport without upgrading unrelated payment schemas.
  return client.get<StoreVariant>(`/variants/${encodeURIComponent(id)}`, {
    headers: { 'Api-Version-Date': '2026-10-15-1' },
  });
}

export function validStoreVariant(value: unknown, expected: { id: string; company: string; product: string; price_cents: number }): value is StoreVariant {
  if (!value || typeof value !== 'object') return false;
  const variant = value as Partial<StoreVariant>;
  const accountId = variant.account?.id, companyId = variant.company?.id;
  const ownerMatches = accountId === expected.company || companyId === expected.company;
  const ownerConflicts = !!accountId && !!companyId && accountId !== companyId;
  return variant.id === expected.id && ownerMatches && !ownerConflicts &&
    variant.product?.id === expected.product && variant.plan_type === 'one_time' &&
    variant.currency === 'usd' && typeof variant.initial_price === 'number' &&
    Number.isFinite(variant.initial_price) && Math.round(variant.initial_price * 100) === expected.price_cents &&
    ['visible', 'hidden', 'quick_link'].includes(variant.visibility ?? '');
}
