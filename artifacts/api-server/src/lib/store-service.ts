import { getWhopClient } from './whopClient';
import { GameError, miniRpc } from './minigames-service';
import { logger } from './logger';
import { retrieveStoreVariant, validStoreVariant } from './whop-variants';
import { BUNDLE_BASE_CENTS, FIXED_OFFERS, storeBonus, storePriceCents } from './store-pricing';

export type StoreOrder = { id: string; user_id: string; sku: string; quantity: number; price_cents: number; plan_id: string; checkout_id: string | null; checkout_url: string | null; status: string; result: Record<string, unknown> | null; claimed?: boolean };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function validStoreId(value: unknown): value is string { return typeof value === 'string' && UUID.test(value); }
export function storeRpc<T>(action: string, data: object = {}) { return miniRpc<T>('bf_store_server', { p_action: action, p_data: data }); }
export function fusionArtRetryRpc<T>(action: string, data: object = {}) {
  return miniRpc<T>('bf_fusion_art_retry_server', { p_action: action, p_data: data });
}
export async function fusionArtRetryBalance(uid: string) {
  const result = await fusionArtRetryRpc<{ credits: number }>('balance', { user_id: uid });
  return result.credits;
}
function settings() {
  const company = process.env.WHOP_COMPANY_ID, product = process.env.WHOP_STORE_PRODUCT_ID;
  const origin = process.env.BEAST_STORE_RETURN_ORIGIN;
  if (!company || !product || !origin || !process.env.WHOP_STORE_PLANS) throw new GameError('Store checkout is not configured.', 503);
  const plans = JSON.parse(process.env.WHOP_STORE_PLANS) as Record<string, string[]>;
  if (process.env.WHOP_DEVOTIONAL_PACK_PLAN_ID) {
    plans['devotional-pack-30'] = [process.env.WHOP_DEVOTIONAL_PACK_PLAN_ID];
  }
  if (process.env.WHOP_CUSTOM_TROPHY_PLAN_ID) {
    plans['custom-trophy-voucher'] = [process.env.WHOP_CUSTOM_TROPHY_PLAN_ID];
  }
  return { company, product, origin, plans };
}
function paidSpinnerEnabled(config: ReturnType<typeof settings>) {
  return process.env.BEAST_PAID_SPINNER_ENABLED === 'true' &&
    Array.from({ length: 10 }, (_, i) => Boolean(config.plans['daily-spin-paid']?.[i])).every(Boolean);
}
function supporterPackEnabled() {
  return process.env.BEAST_SUPPORTER_PACK_ENABLED === 'true';
}
function mythicFusionEnabled(config: ReturnType<typeof settings>) {
  return process.env.BEAST_MYTHIC_FUSION_ENABLED === 'true' &&
    Boolean(config.plans['mythic-fusion']?.[0]);
}
function whopStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const value = error as { status?: unknown; statusCode?: unknown; response?: { status?: unknown }; message?: unknown };
  const status = Number(value.status ?? value.statusCode ?? value.response?.status);
  if (Number.isInteger(status) && status > 0) return status;
  return typeof value.message === 'string' && /(?:\b429\b|rate limit)/i.test(value.message) ? 429 : null;
}
async function retrieveVariantWithRetry(client: Awaited<ReturnType<typeof getWhopClient>>, id: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await retrieveStoreVariant(client, id);
    } catch (error) {
      if (whopStatus(error) !== 429 || attempt >= 2) throw error;
      const delay = 500 * (2 ** attempt) + Math.floor(Math.random() * 250);
      logger.warn({ attempt: attempt + 1, delay }, 'Whop rate-limited variant lookup; retrying');
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}
// Server-owned offer mapping. Whop is queried for the actual price and plan state.
export async function livePlan(sku: string, quantity: number) {
  const config = settings();
  if (sku === 'daily-spin-paid' && !paidSpinnerEnabled(config)) throw new GameError('Paid Daily Spinner checkout is not enabled.', 503);
  if (sku === 'supporter-30' && !supporterPackEnabled()) throw new GameError('Supporter Pack checkout is not enabled.', 503);
  if (sku === 'mythic-fusion' && !mythicFusionEnabled(config)) throw new GameError('Mythic Fusion checkout is not enabled.', 503);
  const price_cents = storePriceCents(sku, quantity);
  if (price_cents == null) throw new GameError('Choose a valid item and quantity.');
  const id = config.plans[sku]?.[quantity - 1];
  if (!id) throw new GameError('This item is not available.', 503);
  const client = await getWhopClient();
  const plan = await retrieveVariantWithRetry(client, id);
  if (!validStoreVariant(plan, { id, company: config.company, product: config.product, price_cents })) throw new GameError('This offer changed. Checkout is paused until it is reviewed.', 503);
  return { ...config, client, plan, price_cents };
}
let catalogCache: { until: number; value: Awaited<ReturnType<typeof freshCatalog>> } | null = null;
async function freshCatalog() {
  const config = settings();
  const randomizedEnabled = paidSpinnerEnabled(config);
  const supporterEnabled = supporterPackEnabled();
  const fusionRewardEnabled = (supporterEnabled && Boolean(config.plans['supporter-30']?.[0])) ||
    mythicFusionEnabled(config);
  const undiscoveredFusionAvailable = fusionRewardEnabled
    ? await miniRpc<boolean>('bf_triple_mythic_fusion_available').catch(() => false)
    : false;
  const supporterFusionAvailable = supporterEnabled && Boolean(config.plans['supporter-30']?.[0]) &&
    undiscoveredFusionAvailable;
  const mythicFusionAvailable = mythicFusionEnabled(config) && undiscoveredFusionAvailable;
  const offers: { sku: string; quantity: number; price_cents: number; usd: number; bonus_percent: number; bonus_quantity: number }[] = [];
  const configured = [
    ...Object.keys(BUNDLE_BASE_CENTS).flatMap((sku) => Array.from({ length: 10 }, (_, i) => ({ sku, quantity: i + 1 }))),
    ...Object.keys(FIXED_OFFERS).map((sku) => ({ sku, quantity: 1 })),
  ].filter(({ sku, quantity }) => !!config.plans[sku]?.[quantity - 1] &&
    (sku !== 'daily-spin-paid' || randomizedEnabled) &&
    (sku !== 'supporter-30' || supporterFusionAvailable) &&
    (sku !== 'mythic-fusion' || mythicFusionAvailable));
  // Keep the first catalog load inside Whop's request limits while still validating every price.
  for (let offset = 0; offset < configured.length; offset += 6) {
    await Promise.all(configured.slice(offset, offset + 6).map(async ({ sku, quantity }) => {
      try {
        const live = await livePlan(sku, quantity);
        const bonus = storeBonus(sku, quantity);
        offers.push({ sku, quantity, price_cents: live.price_cents, usd: live.price_cents / 100, ...bonus });
      } catch (error) {
        if (error instanceof GameError && error.message === 'This offer changed. Checkout is paused until it is reviewed.') {
          logger.warn({ sku, quantity }, 'Store variant price does not match the current published offer; hiding this quantity');
          return;
        }
        throw error;
      }
    }));
  }
  offers.sort((a, b) => a.sku.localeCompare(b.sku) || a.quantity - b.quantity);
  return {
    connected: true, offers, renewal: 'one_time', randomized_enabled: randomizedEnabled,
    minimum_age: 13, country_eligibility: 'Whop-supported countries only; local laws and Whop restrictions apply',
  };
}
export async function catalog() {
  if (catalogCache && catalogCache.until > Date.now()) return catalogCache.value;
  const value = await freshCatalog(); catalogCache = { until: Date.now() + 10 * 60_000, value }; return value;
}
export async function checkout(uid: string, body: Record<string, unknown>) {
  const sku = String(body.sku || ''), quantity = Number(body.quantity);
  if (!validStoreId(body.request_id)) throw new GameError('A valid purchase request ID is required.');
  if (body.buyer_eligibility_confirmed !== true) throw new GameError('Confirm the age and country eligibility statement before checkout.');
  const config = await livePlan(sku, quantity);
  const order = await storeRpc<StoreOrder>('create', { user_id: uid, request_id: body.request_id, sku, quantity, price_cents: config.price_cents, plan_id: config.plan.id, buyer_eligibility_confirmed: true });
  if (!order.claimed) {
    if (order.checkout_url && order.status === 'pending') return { order_id: order.id, purchase_url: order.checkout_url };
    throw new GameError(order.status === 'fulfilled' ? 'This purchase has already been delivered.' : 'This checkout is still being created. Check your purchase history before retrying.', 409);
  }
  try {
    const session = await config.client.checkoutConfigurations.create({
      plan_id: config.plan.id,
      redirect_url: `${config.origin.replace(/\/$/, '')}/store?order=${order.id}`,
      metadata: { beast_order_id: order.id, beast_user_id: uid, beast_sku: sku, beast_quantity: quantity },
    }, { idempotencyKey: order.id });
    if (!session.purchase_url || !session.id) throw new Error('No hosted checkout returned');
    const url = new URL(session.purchase_url);
    if (url.protocol !== 'https:' || !(url.hostname === 'whop.com' || url.hostname.endsWith('.whop.com'))) throw new Error('Invalid checkout host');
    await storeRpc('attach', { id: order.id, checkout_id: session.id, checkout_url: url.toString() });
    return { order_id: order.id, purchase_url: url.toString() };
  } catch {
    await storeRpc('error', { id: order.id });
    throw new GameError('Whop could not create checkout. No items were granted. Please try again later.', 503);
  }
}
export async function reconcile(order: StoreOrder) {
  if (order.status === 'fulfilled') {
    if (order.sku === 'supporter-30') {
       const reward = await miniRpc<{ fusion_card?: Record<string, unknown>; avatar_cosmetic?: Record<string, unknown>; username_effect?: Record<string, unknown> }>(
        'bf_supporter_grant_whop', { p_uid: order.user_id, p_order_id: order.id });
      return {
        status: order.status,
         result: {
           ...(order.result || {}),
           ...(reward.fusion_card ? { supporter_fusion: reward.fusion_card } : {}),
           ...(reward.avatar_cosmetic ? { supporter_avatar_cosmetic: reward.avatar_cosmetic } : {}),
           ...(reward.username_effect ? { supporter_username_effect: reward.username_effect } : {}),
         },
      };
    }
    if (order.sku === 'mythic-fusion') {
      const reward = await miniRpc<{ fusion_card?: Record<string, unknown> }>(
        'bf_paid_mythic_fusion_grant', { p_uid: order.user_id, p_order_id: order.id });
      return {
        status: order.status,
        result: {
          ...(order.result || {}),
          ...(reward.fusion_card ? { mythic_fusion: reward.fusion_card } : {}),
        },
      };
    }
    return { status: order.status, result: order.result };
  }
  if (order.status !== 'pending' || !order.checkout_id) return { status: order.status };
  await storeRpc('touch', { id: order.id });
  const { company, product } = settings(), client = await getWhopClient();
  const payments = await client.payments.list({ company_id: company, checkout_configuration_ids: [order.checkout_id] });
  const payment = payments.data.find(p => p.status === 'paid' && p.substatus === 'succeeded' &&
    p.company?.id === company && p.checkout_configuration_id === order.checkout_id && p.plan?.id === order.plan_id &&
    p.product?.id === product && p.currency === 'usd' && Math.round(Number(p.subtotal) * 100) === order.price_cents &&
    p.refunded_amount === 0 && p.metadata?.beast_order_id === order.id && p.metadata?.beast_user_id === order.user_id);
  if (!payment) return { status: 'pending', message: 'Whop has not confirmed a matching successful payment yet. No rewards have been granted.' };
  const result = await storeRpc<Record<string, unknown>>('fulfill', { id: order.id, checkout_id: order.checkout_id, payment_id: payment.id, buyer_id: payment.user?.id || null });
  if (order.sku === 'supporter-30') {
     const reward = await miniRpc<{ fusion_card?: Record<string, unknown>; avatar_cosmetic?: Record<string, unknown>; username_effect?: Record<string, unknown> }>(
      'bf_supporter_grant_whop', { p_uid: order.user_id, p_order_id: order.id });
    return {
      status: 'fulfilled',
      result: {
        ...result,
        ...(reward.fusion_card ? { supporter_fusion: reward.fusion_card } : {}),
        ...(reward.avatar_cosmetic ? { supporter_avatar_cosmetic: reward.avatar_cosmetic } : {}),
        ...(reward.username_effect ? { supporter_username_effect: reward.username_effect } : {}),
      },
    };
  }
  if (order.sku === 'mythic-fusion') {
    const reward = await miniRpc<{ fusion_card?: Record<string, unknown> }>(
      'bf_paid_mythic_fusion_grant', { p_uid: order.user_id, p_order_id: order.id });
    return {
      status: 'fulfilled',
      result: {
        ...result,
        ...(reward.fusion_card ? { mythic_fusion: reward.fusion_card } : {}),
      },
    };
  }
  return { status: 'fulfilled', result };
}
let running = false;
export async function reconcilePending() {
  if (running || !process.env.WHOP_STORE_PLANS) return;
  running = true;
  try {
    const orders = await storeRpc<StoreOrder[]>('pending');
    for (const order of orders) { try { await reconcile(order); } catch { logger.warn({ orderId: order.id }, 'Store payment check will retry'); } }
  } catch { logger.warn('Store reconciliation is temporarily unavailable'); }
  finally { running = false; }
}
export function startStoreWorker() {
  const timer = setInterval(() => { void reconcilePending(); }, 60_000); timer.unref();
  return () => clearInterval(timer);
}
