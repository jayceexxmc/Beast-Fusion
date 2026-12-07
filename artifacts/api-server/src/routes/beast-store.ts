import { Router } from 'express';
import { GameError, miniRpc, miniUser } from '../lib/minigames-service';
import { catalog, checkout, fusionArtRetryBalance, reconcile, reconcilePending, storeRpc, validStoreId, type StoreOrder } from '../lib/store-service';
const router = Router();
const rates = new Map<string, { count: number; until: number }>();
function limited(key: string) {
  const now = Date.now();
  if (rates.size > 1000) for (const [k, v] of rates) if (v.until < now) rates.delete(k);
  if (rates.size >= 2000 && !rates.has(key)) rates.delete(rates.keys().next().value!);
  const old = rates.get(key), value = old && old.until > now ? old : { count: 0, until: now + 60_000 };
  rates.set(key, value);
  return ++value.count > 90;
}
// Untrusted notifications are ONLY wakeups. No webhook fields grant items:
// every reward still requires a matching payment fetched from Whop's API.
router.post('/beast/store/webhook', async (req, res) => {
  if (limited('notifications')) { res.status(429).json({ error: 'Please retry later.' }); return; }
  res.status(202).json({ accepted: true });
  const id = req.body?.data?.checkout_configuration_id;
  try {
    if (typeof id === 'string' && /^ch_[a-zA-Z0-9]+$/.test(id)) {
      const order = await storeRpc<StoreOrder | null>('find_checkout', { checkout_id: id });
      if (order) await reconcile(order);
    } else await reconcilePending();
  } catch { req.log.warn('Whop notification payment check will retry'); }
});
router.all('/beast/store/:action', async (req, res) => {
  try {
    const authorization = req.get('authorization') || '', uid = await miniUser(authorization);
    if (limited(uid)) throw new GameError('Too many store requests. Please wait a minute.', 429);
    const action = req.params.action;
    if (action === 'state' && req.method === 'GET') {
      const [storeState, shop] = await Promise.all([
        miniRpc<object>('bf_store_state', {}, authorization),
        catalog(),
      ]);
      let artworkRetryCredits: number | null = null;
      try { artworkRetryCredits = await fusionArtRetryBalance(uid); }
      catch (error) {
        const unavailableProcedure = error instanceof GameError &&
          error.diagnostic?.rpc === 'bf_fusion_art_retry_server' &&
          ['PGRST202', '42883'].includes(error.diagnostic.code || '');
        if (!unavailableProcedure) throw error;
      }
      res.json({ ...shop, ...storeState, artwork_retry_credits: artworkRetryCredits });
      void reconcilePending();
      return;
    }
    if (action === 'checkout' && req.method === 'POST') { res.json(await checkout(uid, req.body || {})); return; }
    if (action === 'verify' && req.method === 'POST') {
      if (!validStoreId(req.body?.order_id)) throw new GameError('Invalid purchase ID.');
      const order = await storeRpc<StoreOrder>('get', { id: req.body.order_id });
      if (order.user_id !== uid) throw new GameError('Purchase not found.', 404);
      res.json(await reconcile(order)); return;
    }
    res.status(404).json({ error: 'Unknown store action.' });
  } catch (error) {
    if (error instanceof GameError) res.status(error.status).json({ error: error.message });
    else { req.log.warn('Store provider request failed'); res.status(503).json({ error: 'The store is temporarily unavailable. No new rewards were granted.' }); }
  }
});
export default router;
