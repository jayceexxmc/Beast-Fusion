import { createHash } from "node:crypto";
import sharp from "sharp";
import { GameError } from "./minigames-service";
import { logger } from "./logger";

const CARD_ART_BUCKET = "card-art";
const CLOUDFLARE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
const CLOUDFLARE_REFERENCE_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
const FUSION_ARTWORK_TIMEOUT_MS = 120_000;
const MAX_REFERENCE_IMAGE_BYTES = 10 * 1024 * 1024;
const FUSION_ART_PROMPT_VERSION = "prompt-v3";

export type FusionArtReference = { animalName: string; bytes: Buffer };

function safeIngredientName(name: string): string {
  return name
    .replace(/[^\p{L}\p{N} '’.-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function isTimeoutError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "name" in error
    && (error as { name?: unknown }).name === "TimeoutError");
}

function operationSignal(deadline: AbortSignal, timeoutMs: number): AbortSignal {
  return AbortSignal.any([deadline, AbortSignal.timeout(timeoutMs)]);
}

export function fusionArtCacheKey(animals: string[], references: FusionArtReference[] = []): string {
  const ingredientKey = animals
    .map((animal) => animal.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""))
    .sort()
    .join("+");
  const referenceSuffix = references.length
    ? `+refs-${createHash("sha256").update(references.map((reference) => {
      const imageHash = createHash("sha256").update(reference.bytes).digest("hex");
      return `${safeIngredientName(reference.animalName).toLowerCase()}:${imageHash}`;
    }).join("|")).digest("hex").slice(0, 24)}`
    : "";
  return `${ingredientKey}+${FUSION_ART_PROMPT_VERSION}${referenceSuffix}`;
}

export async function prepareFusionReferenceImage(image: Buffer): Promise<Buffer> {
  if (!image.length || image.length > MAX_REFERENCE_IMAGE_BYTES) {
    throw new GameError("An ingredient image is too large to use as an artwork reference.", 413);
  }
  try {
    return await sharp(image, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize(511, 511, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#f3f0e6" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
  } catch (error) {
    logger.warn({ error: String(error) }, "Fusion ingredient reference image could not be resized");
    throw new GameError("An ingredient image could not be prepared for artwork generation.", 422);
  }
}

function storageConfig(): { base: string; key: string } {
  const base = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new GameError("Supabase storage is not configured on this server.", 503);
  return { base, key };
}

function encodeObjectPath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function cachedObjectExists(base: string, key: string, path: string, signal: AbortSignal): Promise<boolean> {
  const response = await fetch(`${base}/storage/v1/object/${CARD_ART_BUCKET}/${encodeObjectPath(path)}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Range: "bytes=0-0" },
    signal,
  });
  try { await response.arrayBuffer(); }
  catch (error) {
    if (signal.aborted) throw error;
  }
  return response.status === 200 || response.status === 206;
}

async function readCardArt(base: string, key: string, path: string, signal: AbortSignal): Promise<Buffer> {
  const response = await fetch(`${base}/storage/v1/object/${CARD_ART_BUCKET}/${encodeObjectPath(path)}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal,
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    logger.warn({ status: response.status, detail: detail.slice(0, 200) }, "Cached fusion art could not be read");
    throw new GameError("Could not prepare the cached fusion artwork.", 502);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function uploadToCardArt(base: string, key: string, path: string, bytes: Buffer, signal: AbortSignal): Promise<void> {
  const response = await fetch(`${base}/storage/v1/object/${CARD_ART_BUCKET}/${encodeObjectPath(path)}`, {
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
    const detail = await response.text().catch(() => "");
    logger.warn({ status: response.status, detail: detail.slice(0, 200) }, "Fusion art storage upload failed");
    throw new GameError("Failed to store the generated fusion art.", 502);
  }
}

export function buildFusionPrompt(animals: string[], references: FusionArtReference[] = []): string {
  const names = animals.map(safeIngredientName);
  if (names.length < 2 || names.length > 3 || names.some((name) => !name)) {
    throw new GameError("Choose two or three valid fusion ingredients.", 400);
  }
  const [a, b, c] = names;
  const referenceDirection = references.length
    ? `REFERENCE IMAGES: ${references.map((reference, index) => `input image ${index} is shared card art of ${safeIngredientName(reference.animalName)}`).join("; ")}.`
    : "";
  const prompt = names.length === 2
    ? `A single new species, realistic wildlife photograph. BODY PLAN: build, silhouette and limbs of a ${a} - one head, one body. RULE: both animals instantly recognizable. Keep ${a}'s shape; give it ${b}'s most recognizable traits - head features (ears, snout, horns), coat texture and pattern, signature feature (crest, trunk, shell, tail) - blended, no seams. Golden-hour side light, natural habitat, blurred foliage, three-quarter view, dynamic pose, shallow depth of field, fine feather and skin detail.`
    : `A single newly discovered animal species, realistic wildlife photograph. BODY PLAN: one animal with the body, size and pose of a ${a} - one head, one body, the natural number of limbs for a ${a}. TRAITS: head and coat from ${a}; choose one clearly visible body region from ${b} and use its most recognizable texture and colors there, grading gradually into ${a}'s covering, no seams; choose one distinctive anatomical region from ${c} and add its most recognizable feature, growing naturally from a plausible attachment point. Make all three ingredients recognizable. All traits blend where they meet - one anatomically coherent, real evolved species.`;
  return [
    prompt,
    referenceDirection,
    "Show exactly one fused animal as the only animal subject: one head, one body, one continuous silhouette. Do not show separate ingredient animals, a group, collage, split image, panels, or extra animals in the background.",
  ].filter(Boolean).join(" ");
}

async function generateFusionArt(
  animals: string[],
  signal: AbortSignal,
  references: FusionArtReference[] = [],
): Promise<Buffer> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !apiToken) {
    throw new GameError("Cloudflare AI artwork is not configured on the server.", 503);
  }
  const prompt = buildFusionPrompt(animals, references);
  const model = references.length ? CLOUDFLARE_REFERENCE_MODEL : CLOUDFLARE_MODEL;
  const body = references.length
    ? (() => {
      const form = new FormData();
      form.set("prompt", prompt);
      references.forEach((reference, index) => {
        const imageBuffer = new ArrayBuffer(reference.bytes.length);
        new Uint8Array(imageBuffer).set(reference.bytes);
        form.append(`input_image_${index}`, new Blob([imageBuffer], { type: "image/jpeg" }), `ingredient-${index + 1}.jpg`);
      });
      return form;
    })()
    : JSON.stringify({ prompt, steps: 4 });
  let response: Response;
  try {
    response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiToken}`,
        ...(references.length ? {} : { "Content-Type": "application/json" }),
      },
      body,
      signal,
    });
  } catch (error) {
    if (isTimeoutError(error)) {
      logger.warn({ timeoutMs: FUSION_ARTWORK_TIMEOUT_MS }, "Cloudflare fusion art request timed out");
      throw new GameError("Cloudflare artwork generation timed out after about 2 minutes.", 504);
    }
    logger.warn({ error: String(error) }, "Cloudflare fusion art request failed");
    throw new GameError("Fusion art generation is temporarily unavailable.", 502);
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    logger.warn({ status: response.status, detail: detail.slice(0, 200) }, "Cloudflare fusion art request rejected");
    if (response.status === 429 || response.status >= 500) {
      throw new GameError("Cloudflare AI is busy right now. Please retry your saved fusion request shortly.", 503);
    }
    throw new GameError("Fusion art generation failed.", 502);
  }
  const data = await response.json() as { result?: { image?: string } };
  const base64 = data.result?.image;
  if (typeof base64 !== "string" || base64.length === 0) {
    logger.warn("Cloudflare fusion art response returned no image");
    throw new GameError("Fusion art generation failed: no image was returned.", 502);
  }
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length === 0) throw new GameError("Fusion art generation failed: the image was empty.", 502);
  return bytes;
}

/**
 * Reuses the Fusion Lab's ingredient cache, then stores an owner-scoped copy.
 * The founder-art worker publishes generated fusion images as shared catalog art.
 */
export async function createFusionArtwork(
  animals: string[],
  destinationPath: string,
  forceGenerate = false,
  references: FusionArtReference[] = [],
): Promise<{ cached: boolean }> {
  const { base, key } = storageConfig();
  if (animals.length < 2 || animals.length > 3 || animals.some((animal) => !animal.trim())) {
    throw new GameError("Choose two or three valid fusion ingredients.", 400);
  }
  const safeAnimals = animals.map(safeIngredientName);
  if (safeAnimals.some((animal) => !animal)) {
    throw new GameError("Each ingredient needs a valid name.", 400);
  }
  const cacheKey = fusionArtCacheKey(safeAnimals, references);
  if (!cacheKey || cacheKey.split("+").some((part) => !part)) {
    throw new GameError("Each ingredient needs a valid name.", 400);
  }
  const cachePath = `fusions/${cacheKey}`;
  const deadline = AbortSignal.timeout(FUSION_ARTWORK_TIMEOUT_MS);

  try {
    const cached = forceGenerate
      ? false
      : await cachedObjectExists(base, key, cachePath, operationSignal(deadline, 15_000));
    const bytes = cached
      ? await readCardArt(base, key, cachePath, operationSignal(deadline, 30_000))
      : await generateFusionArt(safeAnimals, operationSignal(deadline, FUSION_ARTWORK_TIMEOUT_MS), references);
    if (!cached && !forceGenerate) await uploadToCardArt(base, key, cachePath, bytes, operationSignal(deadline, 60_000));
    await uploadToCardArt(base, key, destinationPath, bytes, operationSignal(deadline, 60_000));
    return { cached };
  } catch (error) {
    if (isTimeoutError(error)) {
      logger.warn({ timeoutMs: FUSION_ARTWORK_TIMEOUT_MS }, "Fusion artwork processing timed out");
      throw new GameError("Fusion artwork request timed out.", 504);
    }
    throw error;
  }
}
