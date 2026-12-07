import { Router } from "express";
import { ModeratePlayerTextBody, ModeratePlayerTextResponse } from "@workspace/api-zod";
import { moderatePlayerText } from "../lib/ai-profanity-moderation";
import { GameError, miniUser } from "../lib/minigames-service";

const router = Router();
const limits = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 60_000;
const MAX_PER_IP = 30;
const MAX_PER_USER = 40;

function rateLimited(key: string, limit = MAX_PER_IP): boolean {
  const now = Date.now();
  if (limits.size > 2000) {
    for (const [storedKey, value] of limits) if (value.resetAt <= now) limits.delete(storedKey);
  }
  const previous = limits.get(key);
  const current = previous && previous.resetAt > now ? previous : { count: 0, resetAt: now + WINDOW_MS };
  limits.set(key, current);
  return ++current.count > limit;
}

router.post("/beast/content-moderation", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const ipKey = `ip:${req.ip || req.socket.remoteAddress || "unknown"}`;
  if (rateLimited(ipKey)) {
    res.status(429).json({ error: "Too many text checks. Please wait a moment and try again." });
    return;
  }

  const parsed = ModeratePlayerTextBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter one to six text items, each no longer than 500 characters." });
    return;
  }

  try {
    const needsPlayerSession = parsed.data.items.some((item) => item.kind !== "username");
    if (needsPlayerSession) {
      let userId: string;
      try {
        userId = await miniUser(req.get("authorization") || "");
      } catch (error) {
        if (error instanceof GameError) {
          res.status(401).json({ error: "Sign in before checking this text." });
          return;
        }
        throw error;
      }
      if (rateLimited(`user:${userId}`, MAX_PER_USER)) {
        res.status(429).json({ error: "Too many text checks. Please wait a moment and try again." });
        return;
      }
    }
    const decisions = await moderatePlayerText(parsed.data.items);
    res.json(ModeratePlayerTextResponse.parse({
      results: decisions.map((allowed) => ({ allowed })),
    }));
  } catch (error) {
    req.log.warn(
      { errorType: error instanceof Error ? error.name : "UnknownError" },
      "Multilingual text moderation is unavailable",
    );
    res.status(503).json({ error: "Text moderation is temporarily unavailable. Please try again shortly." });
  }
});

export default router;
