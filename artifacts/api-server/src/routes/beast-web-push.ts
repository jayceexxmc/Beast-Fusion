import { Router } from "express";
import { getWebPushPublicKey } from "../lib/web-push-service";

const router = Router();

router.get("/beast/push/vapid-public-key", (_req, res): void => {
  res.set("Cache-Control", "public, max-age=3600");
  try {
    res.json({ public_key: getWebPushPublicKey() });
  } catch {
    res.set("Cache-Control", "no-store").status(503).json({ error: "Phone notifications are unavailable right now." });
  }
});

export default router;
