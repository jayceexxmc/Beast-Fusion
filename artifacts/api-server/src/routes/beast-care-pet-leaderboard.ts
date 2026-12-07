import { Router } from 'express';
import { GetCarePetLeaderboardResponse } from '@workspace/api-zod';
import { miniRpc } from '../lib/minigames-service';

const router = Router();

router.get('/beast/care-pet-leaderboard', async (req, res): Promise<void> => {
  res.set('Cache-Control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=300');
  try {
    const payload = await miniRpc<unknown>('bf_care_pet_leaderboard_get');
    res.json(GetCarePetLeaderboardResponse.parse(payload));
  } catch (error) {
    req.log.warn(
      { message: error instanceof Error ? error.message : 'Unknown error' },
      'Care Den global leaderboard request failed',
    );
    res.status(503).json({ error: 'The Care Den leaderboard is temporarily unavailable.' });
  }
});

export default router;
