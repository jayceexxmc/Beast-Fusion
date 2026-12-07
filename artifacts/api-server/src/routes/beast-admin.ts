import { Router } from "express";
import { createHash, timingSafeEqual } from "node:crypto";

const router = Router();
// A per-IP ceiling supplements the persistent, transactional per-account limit.
const attempts = new Map<string, { start: number; count: number }>();
router.post("/beast/admin/unlock", async (req, res) => {
  const now = Date.now();
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  let attempt = attempts.get(ip);
  if (!attempt || now - attempt.start > 120_000) {
    attempt = { start: now, count: 0 };
    if (attempts.size > 10_000) attempts.clear();
    attempts.set(ip, attempt);
  }
  if (++attempt.count > 15) {
    res.status(429).json({ error: "Too many attempts. Wait two minutes and try again." }); return;
  }
  const authorization = req.get("authorization") || "";
  if (!/^Bearer \S+$/i.test(authorization)) { res.status(401).json({ error: "Sign in first." }); return; }
  const password: unknown = req.body?.password;
  if (typeof password !== "string" || password.length === 0 || password.length > 256) {
    res.status(400).json({ error: "Enter the administrator password." }); return;
  }
  const secret = process.env.BEAST_ADMIN_PASSWORD;
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !url || !key) { res.status(503).json({ error: "Administrator unlock is not configured." }); return; }
  try {
    const userResponse = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: key, Authorization: authorization }, signal: AbortSignal.timeout(10_000),
    });
    if (!userResponse.ok) { res.status(401).json({ error: "Sign in again before unlocking administrator access." }); return; }
    const user = await userResponse.json() as { id?: string };
    if (!user.id) { res.status(401).json({ error: "Invalid account." }); return; }
    const call = async (name: string) => {
      const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
        method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_uid: user.id }), signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("Administrator service unavailable");
      return response;
    };
    const allowed = await (await call("bf_admin_login_attempt")).json();
    if (allowed !== true) { res.status(429).json({ error: "Too many attempts. Wait two minutes and try again." }); return; }
    const hash = (value: string) => createHash("sha256").update(value).digest();
    if (!timingSafeEqual(hash(password), hash(secret))) {
      res.status(401).json({ error: "Incorrect administrator password." }); return;
    }
    await call("bf_admin_grant");
    res.json({ admin: true });
  } catch {
    // Never log a password, auth token, provider response body or secret.
    res.status(503).json({ error: "Administrator service unavailable. Try again shortly." });
  }
});
export default router;
