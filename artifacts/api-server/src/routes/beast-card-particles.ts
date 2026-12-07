import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { Router } from "express";
import {
  RequestCardParticleUploadUrlBody,
  RequestCardParticleUploadUrlResponse,
} from "@workspace/api-zod";
import { GameError, miniRpc, miniUser } from "../lib/minigames-service";
import { PublicObjectStorage } from "../lib/objectStorage";

const router = Router();
const storage = new PublicObjectStorage();
const requestsByUser = new Map<string, number[]>();
const MAX_APNG_BYTES = 8 * 1024 * 1024;

function allowedUpload(uid: string) {
  const now = Date.now();
  const recent = (requestsByUser.get(uid) ?? []).filter((timestamp) => timestamp > now - 60_000);
  if (recent.length >= 8) {
    requestsByUser.set(uid, recent);
    return false;
  }
  recent.push(now);
  requestsByUser.set(uid, recent);
  if (requestsByUser.size > 2_000) {
    for (const [user, times] of requestsByUser) {
      if (!times.some((timestamp) => timestamp > now - 60_000)) requestsByUser.delete(user);
    }
  }
  return true;
}

router.post("/beast/admin/card-particle-assets/upload-url", async (req, res) => {
  try {
    const authorization = req.get("authorization") || "";
    const uid = await miniUser(authorization);
    if (!(await miniRpc<boolean>("bf_is_admin", {}, authorization))) {
      res.status(403).json({ error: "Administrator access required." });
      return;
    }
    const parsed = RequestCardParticleUploadUrlBody.safeParse(req.body);
    if (!parsed.success || !/\.apng$/i.test(parsed.data.filename) || parsed.data.size > MAX_APNG_BYTES) {
      res.status(400).json({ error: "Choose an APNG file smaller than 8 MB." });
      return;
    }
    if (!allowedUpload(uid)) {
      res.status(429).json({ error: "Too many uploads. Try again in a minute." });
      return;
    }
    const imagePath = `card-particle-effects/${uid}/${randomUUID()}.apng`;
    const uploadUrl = await storage.createParticleUploadUrl(imagePath);
    res.json(RequestCardParticleUploadUrlResponse.parse({
      upload_url: uploadUrl,
      image_path: imagePath,
      content_type: "image/apng",
    }));
  } catch (error) {
    if (error instanceof GameError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    req.log.error({ err: error }, "Card particle upload URL request failed");
    res.status(503).json({ error: "Card particle storage is unavailable." });
  }
});

router.get("/storage/public-objects", async (req, res) => {
  const imagePath = req.query.path;
  if (typeof imagePath !== "string" || !/^card-particle-effects\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.apng$/.test(imagePath)) {
    res.status(404).json({ error: "File not found." });
    return;
  }
  try {
    const file = await storage.findParticleAsset(imagePath);
    if (!file) {
      res.status(404).json({ error: "File not found." });
      return;
    }
    const response = await storage.responseFor(file);
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (!response.body) {
      res.end();
      return;
    }
    Readable.fromWeb(response.body as ReadableStream<Uint8Array>).pipe(res);
  } catch (error) {
    req.log.error({ err: error }, "Public card particle asset request failed");
    res.status(503).json({ error: "Card particle asset is unavailable." });
  }
});

export default router;
