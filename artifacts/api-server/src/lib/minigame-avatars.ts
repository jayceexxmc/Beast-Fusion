import { logger } from "./logger";

/** A profile text field must never let someone sign another user's private card art. */
export function isMiniAvatarPath(path: unknown, uid: string | null): path is string {
  if (!uid || typeof path !== "string") return false;
  const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  return new RegExp(`^${uuid}$`, "i").test(uid) &&
    new RegExp(`^${uid}/avatars/${uuid}\\.(png|jpe?g|webp)$`, "i").test(path);
}

const cache = new Map<string, { url: string; until: number }>();
const pending = new Map<string, Promise<string | null>>();
export async function miniAvatarUrl(path: unknown, uid: string | null): Promise<string | null> {
  if (!isMiniAvatarPath(path, uid)) return null;
  const hit = cache.get(path);
  if (hit && hit.until > Date.now()) return hit.url;
  const existing = pending.get(path);
  if (existing) return existing;
  const job = (async () => {
    const base = process.env.VITE_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!base || !key) return null;
    try {
      const r = await fetch(`${base}/storage/v1/object/sign/card-art/${path.split("/").map(encodeURIComponent).join("/")}`, {
        method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ expiresIn: 1800 }), signal: AbortSignal.timeout(4000),
      });
      if (!r.ok) { logger.warn({ status: r.status }, "Minigame profile avatar unavailable"); return null; }
      const body = await r.json() as { signedURL?: string };
      if (!body.signedURL?.startsWith("/object/sign/card-art/")) return null;
      const url = new URL(`/storage/v1${body.signedURL}`, base).href;
      if (cache.size >= 500) cache.delete(cache.keys().next().value!);
      cache.set(path, { url, until: Date.now() + 20 * 60_000 });
      return url;
    } catch { logger.warn("Minigame profile avatar request failed"); return null; }
  })();
  pending.set(path, job);
  try { return await job; } finally { pending.delete(path); }
}
