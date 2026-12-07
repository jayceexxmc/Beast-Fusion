import { Router } from "express";
import { GenerateTrophyWarsUpgradeBody, GenerateTrophyWarsUpgradeResponse } from "@workspace/api-zod";
import { GameError, miniRpc, miniUser } from "../lib/minigames-service";
import { createTrophyWarsUpgradeArtwork } from "../lib/trophy-wars-upgrade-art";
import { moderatePlayerText } from "../lib/ai-profanity-moderation";

const router = Router();
const rates = new Map<string, { count: number; until: number }>();
const WINDOW_MS = 10 * 60_000;
const MAX_PER_USER = 3;
const MAX_PER_IP = 12;

function limited(key: string, limit: number) {
  const now = Date.now();
  if (rates.size > 1000) {
    for (const [storedKey, value] of rates) if (value.until < now) rates.delete(storedKey);
  }
  const previous = rates.get(key);
  const current = previous && previous.until > now ? previous : { count: 0, until: now + WINDOW_MS };
  rates.set(key, current);
  return ++current.count > limit;
}

type UpgradeReservation =
  | { status: "pending"; request_id: string; source_name: string; source_image_path: string; name: string; custom_prompt: string }
  | { status: "completed"; result: unknown };

router.post("/beast/trophy-wars/upgrade", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const authorization = req.get("authorization") || "";
  try {
    const userId = await miniUser(authorization);
    if (limited(`user:${userId}`, MAX_PER_USER) || limited(`ip:${req.ip}`, MAX_PER_IP)) {
      res.status(429).json({ error: "Trophy artwork generation is busy. Please try again later." });
      return;
    }
    const parsed = GenerateTrophyWarsUpgradeBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Enter a trophy name and a custom evolution prompt between 8 and 500 characters." });
      return;
    }
    const input = parsed.data;
    const moderation = await moderatePlayerText([
      { kind: "trophy_evolution_name", text: input.name },
      { kind: "trophy_evolution_prompt", text: input.custom_prompt },
    ]);
    if (moderation.some((allowed) => !allowed)) {
      res.status(400).json({ error: "Please remove profanity from the trophy name and evolution prompt." });
      return;
    }
    const reservation = await miniRpc<UpgradeReservation>("bf_trophy_wars_upgrade_begin", {
      p_request_id: input.request_id,
      p_source_trophy_id: input.source_trophy_id,
      p_source_form: input.source_form,
      p_name: input.name,
      p_custom_prompt: input.custom_prompt,
    }, authorization);
    if (reservation.status === "completed") {
      res.json(GenerateTrophyWarsUpgradeResponse.parse(reservation.result));
      return;
    }

    const destinationPath = `custom-trophies/${userId}/trophy-upgrade-${input.request_id}.jpg`;
    await createTrophyWarsUpgradeArtwork({
      sourceName: reservation.source_name,
      sourceImagePath: reservation.source_image_path,
      customPrompt: reservation.custom_prompt,
      destinationPath,
    });
    const result = await miniRpc<unknown>("bf_trophy_wars_upgrade_complete", {
      p_request_id: input.request_id,
      p_image_path: destinationPath,
    }, authorization);
    res.json(GenerateTrophyWarsUpgradeResponse.parse(result));
  } catch (error) {
    if (error instanceof GameError) {
      if (error.status >= 500) req.log.warn({ error: error.message }, "Trophy Wars upgrade request failed");
      res.status(error.status).json({ error: error.message });
      return;
    }
    req.log.error({ error: String(error) }, "Unexpected Trophy Wars upgrade failure");
    res.status(503).json({ error: "Could not finish the trophy evolution. Your original trophy is safe; you can retry." });
  }
});

export default router;
