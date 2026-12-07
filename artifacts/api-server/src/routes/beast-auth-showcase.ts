import { Router } from 'express';
import { GetAuthShowcaseResponse } from '@workspace/api-zod';
import { loadAuthShowcase } from '../lib/auth-showcase';

const router = Router();

router.get('/beast/auth-showcase', async (req, res) => {
  try {
    const showcase = GetAuthShowcaseResponse.parse(await loadAuthShowcase());
    res.set('Cache-Control', 'public, max-age=120').json(showcase);
  } catch {
    req.log.warn('Public catalog showcase is temporarily unavailable');
    res.set('Cache-Control', 'no-store').status(503).json({ error: 'Card showcase is temporarily unavailable. You can still sign in.' });
  }
});

export default router;
