import { createHash } from "node:crypto";
import { Router } from "express";
import {
  FetchPixabayArtImageBody,
  SearchPixabayArtBody,
  SearchPixabayArtResponse,
} from "@workspace/api-zod";
import { GameError, miniRpc, miniUser } from "../lib/minigames-service";
import { pixabayProviderFailure } from "../lib/pixabay-provider";

const router = Router();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const globalPixabayRequests: number[] = [];
const userPixabayRequests = new Map<string, number[]>();
const inFlightSearches = new Map<string, Promise<unknown>>();

type PixabayHit = {
  id?: number;
  type?: string;
  tags?: string;
  pageURL?: string;
  previewURL?: string;
  webformatURL?: string;
  largeImageURL?: string;
  user?: string;
};
type PixabayApiResponse = { total?: number; totalHits?: number; hits?: PixabayHit[] };
type CachedSearch = { response: unknown; cached_at: string };

function apiConfig() {
  const url = process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const pixabayKey = process.env.PIXABAY_API_KEY?.trim();
  if (!url || !serviceKey || !pixabayKey) throw new GameError("Pixabay search is not configured yet.", 503);
  return { url: url.replace(/\/+$/, ""), serviceKey, pixabayKey };
}

async function requireAdmin(authorization: string): Promise<string> {
  const uid = await miniUser(authorization);
  if (!(await miniRpc<boolean>("bf_is_admin", {}, authorization))) {
    throw new GameError("Administrator access required.", 403);
  }
  return uid;
}

function consumePixabayRequest(uid: string): boolean {
  const now = Date.now();
  while (globalPixabayRequests.length && globalPixabayRequests[0] < now - 60_000) globalPixabayRequests.shift();
  const userRequests = (userPixabayRequests.get(uid) ?? []).filter((time) => time >= now - 60_000);
  if (globalPixabayRequests.length >= 70 || userRequests.length >= 25) {
    userPixabayRequests.set(uid, userRequests);
    return false;
  }
  globalPixabayRequests.push(now);
  userRequests.push(now);
  userPixabayRequests.set(uid, userRequests);
  if (userPixabayRequests.size > 1000) {
    for (const [id, times] of userPixabayRequests) {
      if (!times.some((time) => time >= now - 60_000)) userPixabayRequests.delete(id);
    }
  }
  return true;
}

function safePixabayDownloadUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if (
      url.protocol === "https:" &&
      url.hostname === "pixabay.com" &&
      !url.username &&
      !url.password &&
      (url.port === "" || url.port === "443") &&
      url.pathname.startsWith("/get/")
    ) return url;
  } catch {
    // Invalid or malformed provider URL.
  }
  return null;
}

function safePixabayPreviewUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "cdn.pixabay.com" && url.pathname.startsWith("/photo/")
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function safePixabayPageUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "pixabay.com" &&
      (url.pathname.startsWith("/photos/") || url.pathname.startsWith("/en/"))
      ? url.href
      : null;
  } catch {
    return null;
  }
}

async function loadCachedSearch(cacheKey: string, page: number): Promise<unknown | null> {
  const { url, serviceKey } = apiConfig();
  const endpoint = new URL(`${url}/rest/v1/bf_pixabay_art_search_cache`);
  endpoint.searchParams.set("cache_key", `eq.${cacheKey}`);
  endpoint.searchParams.set("page", `eq.${page}`);
  endpoint.searchParams.set("select", "response,cached_at");
  endpoint.searchParams.set("limit", "1");
  const response = await fetch(endpoint, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new GameError("Pixabay search cache is temporarily unavailable.", 503);
  const rows = await response.json() as CachedSearch[];
  const row = rows[0];
  if (!row || Date.now() - Date.parse(row.cached_at) >= CACHE_TTL_MS) return null;
  return row.response;
}

async function saveCachedSearch(cacheKey: string, page: number, response: unknown): Promise<void> {
  const { url, serviceKey } = apiConfig();
  const endpoint = new URL(`${url}/rest/v1/bf_pixabay_art_search_cache`);
  endpoint.searchParams.set("on_conflict", "cache_key,page");
  const result = await fetch(endpoint, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({ cache_key: cacheKey, page, response, cached_at: new Date().toISOString() }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!result.ok) throw new GameError("Pixabay search results could not be cached. Please try again shortly.", 503);
}

function makeSearchResponse(api: PixabayApiResponse, page: number) {
  const hits = Array.isArray(api.hits) ? api.hits : [];
  const candidates = hits.flatMap((hit) => {
    if (hit.type !== "photo") return [];
    const pageUrl = safePixabayPageUrl(hit.pageURL);
    const previewUrl = safePixabayPreviewUrl(hit.previewURL);
    const imageUrl = safePixabayDownloadUrl(hit.largeImageURL ?? "") ?? safePixabayDownloadUrl(hit.webformatURL ?? "");
    if (!pageUrl || !previewUrl || !imageUrl) return [];
    const tags = (hit.tags || "").replace(/\s+/g, " ").trim();
    return [{
      source_provider: "pixabay" as const,
      file_title: (tags || `Pixabay photo ${hit.id ?? ""}`).slice(0, 300),
      artist: typeof hit.user === "string" && hit.user.trim() ? hit.user.trim().slice(0, 1000) : null,
      license_name: "Pixabay Content License" as const,
      license_url: "https://pixabay.com/service/terms/",
      source_page_url: pageUrl,
      source_image_url: imageUrl.href,
      preview_url: previewUrl,
      download_url: imageUrl.href,
      attribution_required: false,
    }];
  }).slice(0, 10);
  const totalHits = Math.max(0, Math.min(500, Number.isFinite(api.totalHits) ? Math.floor(api.totalHits!) : 0));
  return SearchPixabayArtResponse.parse({
    candidates,
    page,
    page_count: Math.max(1, Math.ceil(totalHits / 10)),
    total: Math.max(0, Number.isFinite(api.total) ? Math.floor(api.total!) : totalHits),
    total_hits: totalHits,
  });
}

router.post("/beast/admin/art-import/pixabay/search", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  try {
    const input = SearchPixabayArtBody.parse(req.body);
    const authorization = req.get("authorization") || "";
    const uid = await requireAdmin(authorization);
    const query = input.query.trim().replace(/\s+/g, " ");
    const cacheKey = createHash("sha256")
      .update(JSON.stringify({ query: query.toLowerCase(), category: "animals", image_type: "photo", safe: true, per_page: 10 }))
      .digest("hex");
    const cached = await loadCachedSearch(cacheKey, input.page);
    if (cached) {
      res.json(SearchPixabayArtResponse.parse(cached));
      return;
    }
    const requestKey = `${cacheKey}:${input.page}`;
    const runningSearch = inFlightSearches.get(requestKey);
    if (runningSearch) {
      res.json(SearchPixabayArtResponse.parse(await runningSearch));
      return;
    }
    if (!consumePixabayRequest(uid)) {
      res.status(429).json({ error: "Pixabay search is being used too quickly. Wait a minute and try again." });
      return;
    }

    const pending = (async () => {
      const { pixabayKey } = apiConfig();
      const providerUrl = new URL("https://pixabay.com/api/");
      providerUrl.searchParams.set("key", pixabayKey);
      providerUrl.searchParams.set("q", query);
      providerUrl.searchParams.set("category", "animals");
      providerUrl.searchParams.set("image_type", "photo");
      providerUrl.searchParams.set("safesearch", "true");
      providerUrl.searchParams.set("per_page", "10");
      providerUrl.searchParams.set("page", String(input.page));
      providerUrl.searchParams.set("order", "popular");
      let providerResponse: Response;
      try {
        providerResponse = await fetch(providerUrl, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(12_000),
        });
      } catch {
        req.log.warn("Pixabay art search request failed");
        throw new GameError("Pixabay search is temporarily unavailable. Try again shortly.", 503);
      }
      if (!providerResponse.ok) {
        const failure = pixabayProviderFailure(providerResponse.status, await providerResponse.text());
        req.log.warn({ status: providerResponse.status, providerFailure: failure.code }, "Pixabay art search returned an error");
        throw new GameError(failure.message, failure.status);
      }
      const apiResult = await providerResponse.json() as PixabayApiResponse;
      const result = makeSearchResponse(apiResult, input.page);
      await saveCachedSearch(cacheKey, input.page, result);
      return result;
    })();
    inFlightSearches.set(requestKey, pending);
    try {
      res.json(SearchPixabayArtResponse.parse(await pending));
    } finally {
      if (inFlightSearches.get(requestKey) === pending) inFlightSearches.delete(requestKey);
    }
  } catch (cause) {
    if (cause instanceof GameError) {
      res.status(cause.status).json({ error: cause.message });
      return;
    }
    if (cause instanceof Error && cause.name === "ZodError") {
      res.status(400).json({ error: "Enter a valid Pixabay search and result page." });
      return;
    }
    req.log.warn("Pixabay art search could not be completed");
    res.status(503).json({ error: "Pixabay search is temporarily unavailable. Try again shortly." });
  }
});

router.post("/beast/admin/art-import/pixabay/image", async (req, res): Promise<void> => {
  res.set("Cache-Control", "private, no-store");
  try {
    FetchPixabayArtImageBody.parse(req.body);
    await requireAdmin(req.get("authorization") || "");
    const imageUrl = safePixabayDownloadUrl(req.body.url);
    if (!imageUrl) {
      res.status(400).json({ error: "Choose a valid Pixabay photo first." });
      return;
    }

    let currentUrl = imageUrl;
    let imageResponse: Response | null = null;
    for (let redirectCount = 0; redirectCount <= 3; redirectCount += 1) {
      imageResponse = await fetch(currentUrl, {
        redirect: "manual",
        headers: { Accept: "image/avif,image/webp,image/png,image/jpeg" },
        signal: AbortSignal.timeout(15_000),
      });
      if (imageResponse.status < 300 || imageResponse.status > 399) break;
      const location = imageResponse.headers.get("location");
      if (!location || redirectCount === 3) {
        res.status(502).json({ error: "Pixabay photo could not be fetched. Choose another image." });
        return;
      }
      const nextUrl = safePixabayDownloadUrl(new URL(location, currentUrl).href) ??
        (() => {
          const next = new URL(location, currentUrl);
          return next.protocol === "https:" && next.hostname === "cdn.pixabay.com" &&
            next.pathname.startsWith("/photo/") ? next : null;
        })();
      if (!nextUrl) {
        res.status(502).json({ error: "Pixabay returned an invalid photo location." });
        return;
      }
      currentUrl = nextUrl;
    }
    if (!imageResponse?.ok || !imageResponse.body) {
      res.status(502).json({ error: "Pixabay photo could not be fetched. Choose another image." });
      return;
    }
    const contentType = (imageResponse.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!["image/jpeg", "image/png", "image/webp"].includes(contentType)) {
      res.status(415).json({ error: "This is not a still PNG, JPEG, or WebP image." });
      return;
    }
    const declaredLength = Number(imageResponse.headers.get("content-length") || 0);
    if (declaredLength > MAX_IMAGE_BYTES) {
      res.status(413).json({ error: "This image is too large to crop safely." });
      return;
    }
    const reader = imageResponse.body.getReader();
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_IMAGE_BYTES) {
        await reader.cancel();
        res.status(413).json({ error: "This image is too large to crop safely." });
        return;
      }
      chunks.push(Buffer.from(value));
    }
    res.set("Content-Type", contentType);
    res.set("Cache-Control", "private, max-age=86400");
    res.send(Buffer.concat(chunks, totalBytes));
  } catch (cause) {
    if (cause instanceof GameError) {
      res.status(cause.status).json({ error: cause.message });
      return;
    }
    if (cause instanceof Error && cause.name === "ZodError") {
      res.status(400).json({ error: "Choose a valid Pixabay photo first." });
      return;
    }
    req.log.warn("Pixabay photo could not be prepared for cropping");
    res.status(502).json({ error: "Pixabay photo could not be fetched. Choose another image." });
  }
});

export default router;
