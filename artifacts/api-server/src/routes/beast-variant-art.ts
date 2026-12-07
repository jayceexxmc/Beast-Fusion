import { GenerateAnimalVariantArtBody, GenerateAnimalVariantArtResponse } from "@workspace/api-zod";
import { Router } from "express";
import sharp from "sharp";
import { GameError, miniRpc, miniUser } from "../lib/minigames-service";

const router = Router();
const requestsByAdmin = new Map<string, number[]>();
const MAX_REFERENCE_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_PROMPT_LENGTH = 900;
const CATALOG_ART_BUCKET = "catalog-art";

type AnimalRow = { name?: unknown };
type SharedDefaultsRow = { name?: unknown; image_path?: unknown };
type CloudflareErrorPayload = {
  errors?: { code?: unknown; message?: unknown }[];
  messages?: { code?: unknown; message?: unknown }[];
};

function retryTimeFromHeader(value: string | null, now = Date.now()): Date | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return new Date(now + seconds * 1000);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function cloudflareFailureMessage(
  status: number,
  payload: unknown,
  retryAt: Date | null,
): string {
  const body = payload && typeof payload === "object" ? payload as CloudflareErrorPayload : {};
  const providerErrors = [...(body.errors ?? []), ...(body.messages ?? [])]
    .filter((entry) => entry && typeof entry === "object");
  const details = providerErrors
    .map((entry) => {
      const message = typeof entry.message === "string" ? entry.message.trim() : "";
      const code = typeof entry.code === "number" || typeof entry.code === "string" ? String(entry.code) : "";
      return message ? `${message}${code ? ` (Cloudflare code ${code})` : ""}` : "";
    })
    .filter(Boolean)
    .join("; ")
    .slice(0, 600);
  const diagnostic = details ? ` Cloudflare says: ${details}` : "";

  const providerMessage = providerErrors.map((entry) => typeof entry.message === "string" ? entry.message : "").join(" ");
  const dailyFreeAllocationUsed = /daily free allocation.{0,80}(?:used up|exhausted)|(?:used up|exhausted).{0,80}daily free allocation/i
    .test(providerMessage);
  if (dailyFreeAllocationUsed) {
    return `Cloudflare reports that its daily free AI allocation has been used up.${diagnostic} ${
      retryAt
        ? `Cloudflare's retry information indicates it may be available again at ${retryAt.toISOString()} (UTC).`
        : "Cloudflare describes this as a daily allocation but did not provide an exact reset time or timezone."
    }`;
  }

  const indicatesQuota = /quota|(?:monthly|account|usage|free|billing) limit|(?:credits?|neurons?) (?:exhausted|depleted|limit)|exceeded.{0,40}(?:quota|limit)/i
    .test(providerMessage);
  if (indicatesQuota) {
    return `Cloudflare reports that its AI usage limit has been reached.${diagnostic} ${
      retryAt
        ? `Cloudflare's retry information indicates it may be available again at ${retryAt.toISOString()} (UTC).`
        : "Cloudflare did not provide a reset time, so we cannot determine when its allowance will replenish from this error."
    }`;
  }

  if (status === 429) {
    return `Cloudflare is throttling AI requests (HTTP 429).${diagnostic} ${
      retryAt
        ? `Try again at ${retryAt.toISOString()} (UTC).`
        : "Cloudflare did not provide a retry time."
    }`;
  }
  return `Cloudflare AI is temporarily unavailable (HTTP ${status}).${diagnostic} Please retry shortly.`;
}

function takeGenerationSlot(uid: string): boolean {
  const now = Date.now();
  const recent = (requestsByAdmin.get(uid) ?? []).filter((timestamp) => timestamp > now - 60_000);
  if (recent.length >= 4) {
    requestsByAdmin.set(uid, recent);
    return false;
  }
  recent.push(now);
  requestsByAdmin.set(uid, recent);
  if (requestsByAdmin.size > 500) {
    for (const [key, timestamps] of requestsByAdmin) {
      if (!timestamps.some((timestamp) => timestamp > now - 60_000)) requestsByAdmin.delete(key);
    }
  }
  return true;
}

function storageConfig(): { base: string; key: string } {
  const base = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new GameError("Supabase catalog art is not configured on the server.", 503);
  return { base, key };
}

function encodeObjectPath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

function safeCatalogPath(path: string): string {
  const value = path.startsWith("shared:") ? path.slice("shared:".length) : path;
  if (!value || value.startsWith("/") || value.includes("..") || value.includes("\\")
    || value.includes("?") || value.includes("#") || /^https?:/i.test(value)) {
    throw new GameError("This animal's published catalog image cannot be used as a reference.", 422);
  }
  return value;
}

async function loadAnimalReference(identity: string): Promise<{ name: string; image: Buffer }> {
  const { base, key } = storageConfig();
  const animalId = identity.slice("animal:".length);
  const headers = { apikey: key, Authorization: `Bearer ${key}` };

  const animalQuery = new URLSearchParams({ select: "name", id: `eq.${animalId}`, limit: "1" });
  const animalResponse = await fetch(`${base}/rest/v1/bf_animal_catalog?${animalQuery}`, {
    headers,
    signal: AbortSignal.timeout(10_000),
  });
  if (!animalResponse.ok) throw new GameError("Could not load this animal from the catalog. Please retry.", 503);
  const animals = await animalResponse.json() as AnimalRow[];
  const catalogName = typeof animals[0]?.name === "string" ? animals[0].name.trim() : "";
  if (!catalogName) throw new GameError("This animal is no longer in the catalog.", 404);

  const sharedQuery = new URLSearchParams({
    select: "name,image_path",
    identity: `eq.${identity}`,
    limit: "1",
  });
  const sharedResponse = await fetch(`${base}/rest/v1/bf_shared_defaults?${sharedQuery}`, {
    headers,
    signal: AbortSignal.timeout(10_000),
  });
  if (!sharedResponse.ok) throw new GameError("Could not load this animal's published artwork. Please retry.", 503);
  const sharedRows = await sharedResponse.json() as SharedDefaultsRow[];
  const shared = sharedRows[0];
  const imagePath = typeof shared?.image_path === "string" ? safeCatalogPath(shared.image_path) : "";
  if (!imagePath) {
    throw new GameError("Add published shared artwork to this animal before generating a variant.", 400);
  }

  const imageResponse = await fetch(
    `${base}/storage/v1/object/${CATALOG_ART_BUCKET}/${encodeObjectPath(imagePath)}`,
    { headers, signal: AbortSignal.timeout(12_000) },
  );
  if (!imageResponse.ok) throw new GameError("The animal's published artwork could not be loaded. Please retry.", 503);
  const contentLength = Number(imageResponse.headers.get("content-length") || 0);
  if (contentLength > MAX_REFERENCE_IMAGE_BYTES) {
    throw new GameError("The animal's catalog image is too large to use as a reference.", 413);
  }
  const source = Buffer.from(await imageResponse.arrayBuffer());
  if (!source.length || source.length > MAX_REFERENCE_IMAGE_BYTES) {
    throw new GameError("The animal's catalog image is too large or empty.", 413);
  }

  let image: Buffer;
  try {
    image = await sharp(source, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize(511, 511, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#f3f0e6" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new GameError("The animal's catalog image could not be prepared as a reference.", 422);
  }

  const sharedName = typeof shared?.name === "string" ? shared.name.trim() : "";
  return { name: sharedName || catalogName, image };
}

router.post("/beast/admin/variant-art/generate", async (req, res): Promise<void> => {
  try {
    const authorization = req.get("authorization") || "";
    const uid = await miniUser(authorization);
    if (!(await miniRpc<boolean>("bf_is_admin", {}, authorization))) {
      throw new GameError("Administrator access required.", 403);
    }

    const parsed = GenerateAnimalVariantArtBody.safeParse(req.body);
    if (!parsed.success) throw new GameError("Choose an animal and enter an art-style prompt.", 400);
    const { parent_identity: parentIdentity, prompt: rawPrompt } = parsed.data;
    const direction = rawPrompt.trim().slice(0, MAX_PROMPT_LENGTH);
    if (!direction) throw new GameError("Enter an art-style prompt.", 400);
    if (!takeGenerationSlot(uid)) {
      throw new GameError("Variant art generation is limited to four requests per minute.", 429);
    }

    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const apiToken = process.env.CLOUDFLARE_API_TOKEN;
    if (!accountId || !apiToken) throw new GameError("Cloudflare AI artwork is not configured on the server.", 503);

    const reference = await loadAnimalReference(parentIdentity);
    const prompt = [
      `Create one original square card illustration of ${reference.name}.`,
      `REFERENCE IMAGE: input image 0 is the published catalog artwork of ${reference.name}. Use it to preserve the correct species and recognizable animal features, while creating new artwork rather than copying the original image.`,
      `Keep the animal recognizable and anatomically coherent. Art direction: ${direction}.`,
      "Show the full animal clearly as the sole subject, with a suitable environment and strong readable silhouette.",
      "No text, lettering, logos, borders, watermarks, collages, split panels, or extra animals.",
    ].join(" ");
    const form = new FormData();
    form.set("prompt", prompt);
    const imageBuffer = new ArrayBuffer(reference.image.length);
    new Uint8Array(imageBuffer).set(reference.image);
    form.append("input_image_0", new Blob([imageBuffer], { type: "image/jpeg" }), "animal-catalog-reference.jpg");

    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/black-forest-labs/flux-2-klein-4b`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${apiToken}` },
        body: form,
        signal: AbortSignal.timeout(120_000),
      },
    );
    if (!response.ok) {
      const responseText = await response.text();
      let errorPayload: unknown = null;
      try { errorPayload = JSON.parse(responseText); } catch { /* Cloudflare may return a non-JSON gateway error. */ }
      const retryAt = retryTimeFromHeader(response.headers.get("retry-after"));
      const errorMessage = cloudflareFailureMessage(response.status, errorPayload, retryAt);
      req.log.warn({ status: response.status, message: errorMessage }, "Cloudflare variant artwork request was rejected");
      throw new GameError(errorMessage, response.status === 429 || response.status >= 500 ? 503 : 502);
    }
    const data = await response.json() as { result?: { image?: string } };
    if (typeof data.result?.image !== "string" || !data.result.image) {
      throw new GameError("Cloudflare did not return an image. Please retry.", 502);
    }
    const source = Buffer.from(data.result.image, "base64");
    if (!source.length || source.length > 12 * 1024 * 1024) {
      throw new GameError("The generated artwork could not be processed.", 502);
    }
    const image = await sharp(source, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize(768, 768, { fit: "cover", position: "attention" })
      .webp({ quality: 84, effort: 4 })
      .toBuffer();
    if (image.length > 8 * 1024 * 1024) throw new GameError("The generated artwork is too large to save.", 502);
    res.json(GenerateAnimalVariantArtResponse.parse({
      content_type: "image/webp",
      image_base64: image.toString("base64"),
    }));
  } catch (error) {
    if (error instanceof GameError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    req.log.warn({ error: String(error) }, "Variant artwork generation failed");
    res.status(502).json({ error: "Variant artwork generation failed. Please retry." });
  }
});

export default router;
