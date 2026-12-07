import { Router } from 'express';
import { GameError, miniRpc, miniUser } from '../lib/minigames-service';
const router = Router();
router.get('/beast/minigame-records', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const user = await miniUser(req.get('authorization') || '');
    const [records, checkers] = await Promise.all([
      miniRpc<Record<string, unknown>>('bf_minigame_records', { p_user: user }),
      miniRpc<{ stats: unknown }>('bf_checkers_state', { p_user: user }),
    ]);
    res.json({ ...records, checkers: checkers.stats });
  } catch (error) {
    if (!(error instanceof GameError)) req.log.warn({ message: error instanceof Error ? error.message : 'Unknown error' }, 'Minigame records unavailable');
    res.status(error instanceof GameError ? error.status : 503).json({ error: error instanceof GameError ? error.message : 'Minigame records are temporarily unavailable. Please retry.' });
  }
});
export default router;
