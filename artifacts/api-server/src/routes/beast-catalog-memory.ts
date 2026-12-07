import { Router } from 'express';
import { CatalogActionBody, CatalogActionResponse, ReloadMemoryCatalogResponse } from '@workspace/api-zod';
import { miniUser, GameError } from '../lib/minigames-service';
import { reloadMemoryCatalogForAdmin, runMemoryCatalogAction } from '../lib/catalog-actions';
import { catalogActionUnavailableMessage } from '../lib/catalog-action-errors';
import { CatalogRpcError } from '../lib/catalog-memory-rpc';

const router = Router();
const active = new Map<string, number>();

router.post('/beast/catalog/action', async (req, res): Promise<void> => {
  let user: string | undefined;
  let rpc: string | undefined;
  let acquired = false;
  const startedAt = Date.now();
  try {
    const body = CatalogActionBody.safeParse(req.body);
    if (!body.success) { res.status(400).json({ error: 'Invalid catalog action.' }); return; }
    rpc = body.data.rpc;
    const authorization = req.get('authorization') ?? '';
    user = await miniUser(authorization);
    if ((active.get(user) ?? 0) >= 3) {
      req.log.warn({ rpc, activeRequests: active.get(user) }, 'Catalog action throttled');
      res.status(429).json({ error: 'Please wait for your current action to finish.' }); return;
    }
    active.set(user, (active.get(user) ?? 0) + 1);
    acquired = true;
    const data = await runMemoryCatalogAction(user, authorization, body.data.rpc, body.data.args);
    if (rpc === 'bf_care_claim_levels') {
      const event = (data as { event?: { kind?: unknown; level_rewards?: unknown; levels_claimed?: unknown } }).event;
      req.log.info({
        elapsedMs: Date.now() - startedAt,
        ...(typeof event?.kind === 'string' ? { eventKind: event.kind } : {}),
        ...(typeof event?.levels_claimed === 'number' ? { levelsClaimed: event.levels_claimed } : {}),
        ...(Array.isArray(event?.level_rewards) ? { rewardCount: event.level_rewards.length } : {}),
      }, 'Care level claim completed');
    }
    res.set('Cache-Control', 'no-store').json(CatalogActionResponse.parse({ data }));
  } catch (error) {
    const status = error instanceof GameError ? error.status :
      error instanceof CatalogRpcError && error.code === 'P0001' ? 400 : 503;
    const code = error instanceof GameError && error.status === 401 ? 'AUTH_REQUIRED' :
      error instanceof GameError && error.diagnostic?.rpc === 'auth.user' ? 'AUTH_UNAVAILABLE' :
      error instanceof CatalogRpcError ? error.code : 'CATALOG_UNAVAILABLE';
    const message = error instanceof GameError || (error instanceof CatalogRpcError && error.code === 'P0001')
      ? error.message
      : catalogActionUnavailableMessage(rpc, code);
    const upstreamStatus = error instanceof GameError && error.diagnostic?.rpc === 'auth.user'
      ? error.diagnostic.code
      : undefined;
    req.log.warn({
      code,
      status,
      ...(rpc ? { rpc } : {}),
      ...(status >= 500 && error instanceof Error ? { diagnostic: error.message } : {}),
      ...(error instanceof CatalogRpcError && error.code === '42702' && error.detail
        ? { sqlContext: error.detail }
        : {}),
      ...(upstreamStatus ? { upstreamStatus } : {}),
    }, 'Catalog action failed');
    res.status(status).json({ error: message, code });
  } finally {
    if (acquired && user && active.has(user)) {
      const count = active.get(user)! - 1;
      if (count <= 0) active.delete(user); else active.set(user, count);
    }
  }
});

router.post('/beast/catalog/reload', async (req, res): Promise<void> => {
  try {
    const authorization = req.get('authorization') ?? '';
    await miniUser(authorization);
    const result = await reloadMemoryCatalogForAdmin(authorization);
    res.set('Cache-Control', 'no-store').json(ReloadMemoryCatalogResponse.parse(result));
  } catch (error) {
    const forbidden = error instanceof CatalogRpcError && error.code === 'P0001';
    res.status(forbidden ? 403 : error instanceof GameError ? error.status : 503)
      .json({ error: forbidden ? 'Administrator access required.' : 'Catalog reload is temporarily unavailable.' });
  }
});
export default router;
