import { createECDH, createHmac } from "node:crypto";
import webPush, { type PushSubscription } from "web-push";
import { logger } from "./logger";

const CURVE_ORDER = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
const PUSH_SUBJECT = "https://replit.com";
const PUSH_MESSAGE = JSON.stringify({
  title: "Beast Fusion",
  body: "You have a new Inbox message.",
});

type SubscriptionRecord = { endpoint: string; keys: { p256dh: string; auth: string } };
type ClaimedJob = { job_id: string; subscriptions: SubscriptionRecord[] };
type VapidKeys = { publicKey: string; privateKey: string };
let cachedKeys: VapidKeys | null = null;

export function deriveVapidKeys(secret: string): VapidKeys {
  if (!secret) throw new Error("Push notifications require the server session secret.");
  // Domain-separated derivation keeps the VAPID key stable without storing a second private key.
  const digest = createHmac("sha256", secret).update("beast-fusion-web-push-vapid-v1").digest();
  const scalar = (BigInt(`0x${digest.toString("hex")}`) % (CURVE_ORDER - 1n)) + 1n;
  const privateBytes = Buffer.from(scalar.toString(16).padStart(64, "0"), "hex");
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(privateBytes);
  return {
    publicKey: ecdh.getPublicKey(undefined, "uncompressed").toString("base64url"),
    privateKey: privateBytes.toString("base64url"),
  };
}

function vapidKeys(): VapidKeys {
  if (!cachedKeys) {
    cachedKeys = deriveVapidKeys(process.env.SESSION_SECRET ?? "");
    webPush.setVapidDetails(PUSH_SUBJECT, cachedKeys.publicKey, cachedKeys.privateKey);
  }
  return cachedKeys;
}

export function getWebPushPublicKey(): string {
  return vapidKeys().publicKey;
}

async function callPushRpc<T>(name: string, payload: object): Promise<T> {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Push service is not configured.");
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Push queue request failed (${response.status}).`);
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

async function deliverPushJobs() {
  const jobs = await callPushRpc<ClaimedJob[]>("bf_web_push_claim", { p_limit: 20 });
  for (const job of jobs ?? []) {
    const invalidEndpoints: string[] = [];
    let delivered = !(job.subscriptions?.length);
    let transientFailure = false;
    for (const subscription of job.subscriptions ?? []) {
      try {
        await webPush.sendNotification(subscription as PushSubscription, PUSH_MESSAGE, { TTL: 3600, urgency: "normal" });
        delivered = true;
      } catch (error) {
        const statusCode = typeof error === "object" && error !== null && "statusCode" in error
          ? Number((error as { statusCode?: unknown }).statusCode)
          : 0;
        if (statusCode === 404 || statusCode === 410 || statusCode === 401 || statusCode === 403) {
          invalidEndpoints.push(subscription.endpoint);
        } else {
          transientFailure = true;
        }
      }
    }
    await callPushRpc("bf_web_push_finish", {
      p_job_id: job.job_id,
      p_delivered: delivered || !transientFailure,
      p_invalid_endpoints: invalidEndpoints,
    });
  }
}

export function startWebPushWorker() {
  let running = false;
  let stopped = false;
  const run = async () => {
    if (running || stopped) return;
    running = true;
    try {
      vapidKeys();
      await deliverPushJobs();
    } catch (error) {
      const statusCode = typeof error === "object" && error !== null && "statusCode" in error
        ? Number((error as { statusCode?: unknown }).statusCode)
        : undefined;
      logger.warn({ statusCode }, "Inbox push delivery will retry.");
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(() => void run(), 15_000);
  return () => { stopped = true; clearInterval(timer); };
}
