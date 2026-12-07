import sharp from "sharp";
import { GameError } from "./minigames-service";
import { logger } from "./logger";

const BUCKET = "catalog-art";
const MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
const TIMEOUT_MS = 120_000;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

function storageConfig() {
  const base = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new GameError("Supabase storage is not configured on this server.", 503);
  return { base, key };
}

function encodeObjectPath(path: string) {
  return path.split("/").map(encodeURIComponent).join("/");
}

function safeTrophyName(name: string) {
  return name.replace(/[^\p{L}\p{N} '’.-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

export function buildTrophyWarsUpgradePrompt(sourceName: string, customPrompt: string) {
  const safeName = safeTrophyName(sourceName);
  const direction = customPrompt.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!safeName || direction.length < 8 || direction.length > 500) {
    throw new GameError("Add a short, clear direction for the trophy evolution.", 400);
  }
  return [
    "Create one evolved collectible fantasy trophy based on the provided reference image.",
    `The original trophy is ${safeName}; preserve its recognizable subject and overall silhouette while making the new trophy feel like a distinct, higher-level evolution.`,
    `PLAYER'S CUSTOM ART DIRECTION: ${direction}`,
    "Show exactly one complete trophy, centered and fully visible, with clean edges and no text, lettering, watermark, collage, split view, or extra objects.",
  ].join(" ");
}

async function objectExists(base: string, key: string, path: string, signal: AbortSignal) {
  const response = await fetch(`${base}/storage/v1/object/${BUCKET}/${encodeObjectPath(path)}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Range: "bytes=0-0" },
    signal,
  });
  await response.arrayBuffer().catch(() => undefined);
  return response.status === 200 || response.status === 206;
}

async function readReference(base: string, key: string, path: string, signal: AbortSignal) {
  if (!/^(?:catalog|custom-trophies)\/[A-Za-z0-9._/-]+\.(?:png|jpe?g|webp|gif)$/i.test(path)
    || path.includes("..") || path.includes("\\") || path.includes("?") || path.includes("#")) {
    throw new GameError("The source trophy image path is invalid.", 422);
  }
  const response = await fetch(`${base}/storage/v1/object/${BUCKET}/${encodeObjectPath(path)}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal,
  });
  if (!response.ok) {
    logger.warn({ status: response.status }, "Trophy upgrade reference image could not be read");
    throw new GameError("Could not load the trophy artwork for the evolution.", 502);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) {
    throw new GameError("The source trophy artwork is too large to evolve.", 413);
  }
  try {
    return await sharp(bytes, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize(511, 511, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#f3f0e6" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
  } catch (error) {
    logger.warn({ error: String(error) }, "Trophy upgrade reference image could not be resized");
    throw new GameError("The source trophy artwork could not be prepared.", 422);
  }
}

async function uploadImage(base: string, key: string, path: string, bytes: Buffer, signal: AbortSignal) {
  const response = await fetch(`${base}/storage/v1/object/${BUCKET}/${encodeObjectPath(path)}`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "image/jpeg",
      "Cache-Control": "max-age=31536000",
      "x-upsert": "true",
    },
    body: bytes,
    signal,
  });
  if (!response.ok) {
    logger.warn({ status: response.status, detail: (await response.text().catch(() => "")).slice(0, 180) },
      "Trophy upgrade art storage upload failed");
    throw new GameError("Failed to store the generated trophy artwork.", 502);
  }
}

export async function createTrophyWarsUpgradeArtwork(input: {
  sourceName: string;
  sourceImagePath: string;
  customPrompt: string;
  destinationPath: string;
}): Promise<void> {
  const { base, key } = storageConfig();
  if (!/^custom-trophies\/[0-9a-f-]{36}\/trophy-upgrade-[0-9a-f-]{36}\.jpg$/i.test(input.destinationPath)) {
    throw new GameError("The destination trophy path is invalid.", 400);
  }
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !apiToken) throw new GameError("Cloudflare AI artwork is not configured on the server.", 503);

  const signal = AbortSignal.timeout(TIMEOUT_MS);
  if (await objectExists(base, key, input.destinationPath, signal)) return;
  const reference = await readReference(base, key, input.sourceImagePath, signal);
  const form = new FormData();
  form.set("prompt", buildTrophyWarsUpgradePrompt(input.sourceName, input.customPrompt));
  const imageBuffer = new ArrayBuffer(reference.length);
  new Uint8Array(imageBuffer).set(reference);
  form.append("input_image_0", new Blob([imageBuffer], { type: "image/jpeg" }), "source-trophy.jpg");

  let response: Response;
  try {
    response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${MODEL}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiToken}` },
      body: form,
      signal,
    });
  } catch (error) {
    logger.warn({ error: String(error) }, "Trophy upgrade artwork generation request failed");
    throw new GameError("Trophy artwork generation is temporarily unavailable. Your trophy is still safe; retry this evolution.", 502);
  }
  if (!response.ok) {
    logger.warn({ status: response.status, detail: (await response.text().catch(() => "")).slice(0, 180) },
      "Cloudflare trophy upgrade artwork request failed");
    throw new GameError("Trophy artwork generation failed. Your trophy is still safe; retry this evolution.", 502);
  }
  const data = await response.json() as { result?: { image?: string } };
  const image = data.result?.image;
  if (typeof image !== "string" || !image.length || image.length > 40_000_000) {
    throw new GameError("Cloudflare did not return usable trophy artwork.", 502);
  }
  const generated = Buffer.from(image, "base64");
  if (!generated.length || generated.length > MAX_IMAGE_BYTES) {
    throw new GameError("Cloudflare returned an invalid trophy image.", 502);
  }
  let jpeg: Buffer;
  try {
    jpeg = await sharp(generated, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize(1024, 1024, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#f3f0e6" })
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer();
  } catch (error) {
    logger.warn({ error: String(error) }, "Generated trophy artwork could not be converted");
    throw new GameError("Cloudflare returned an unreadable trophy image.", 502);
  }
  await uploadImage(base, key, input.destinationPath, jpeg, signal);
}
