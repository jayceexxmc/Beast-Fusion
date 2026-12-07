import { miniRpc, GameError } from "./minigames-service";
import { logger } from "./logger";

export type FusionFounderArtJob = {
  identity: string;
  card_id: string;
  owner_id: string;
  source_image_path: string;
  attempt: number;
};

export type FusionFounderArtWorkerDependencies = {
  claim: () => Promise<FusionFounderArtJob[]>;
  publish: (job: FusionFounderArtJob) => Promise<void>;
  retry: (job: FusionFounderArtJob) => Promise<void>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDENTITY = /^fusion:[0-9a-f]{64}$/;
const UUID_PATH = (id: string) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
let missingRpcRetryAt = 0;

export function isGeneratedFusionImagePath(job: Pick<FusionFounderArtJob, "card_id" | "owner_id" | "source_image_path">): boolean {
  const { card_id, owner_id, source_image_path } = job;
  if (!UUID.test(card_id) || !UUID.test(owner_id)) return false;
  return source_image_path === `${owner_id}/reward-fusions/${card_id}.jpg`
    || new RegExp(`^${UUID_PATH(owner_id)}/fusions/(?:generated/)?${UUID.source.slice(1, -1)}[.]jpg$`, "i").test(source_image_path);
}

export function publicFusionFounderArtPath(identity: string): string {
  if (!IDENTITY.test(identity)) throw new Error("Invalid fusion discovery identity");
  return `fusion-founders/${identity.slice("fusion:".length)}.jpg`;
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

async function copyGeneratedArtToCatalog(job: FusionFounderArtJob): Promise<string> {
  const { base, key } = storageConfig();
  if (!isGeneratedFusionImagePath(job)) throw new Error("Invalid generated fusion artwork job");
  const publicPath = publicFusionFounderArtPath(job.identity);
  const source = await fetch(`${base}/storage/v1/object/card-art/${encodeObjectPath(job.source_image_path)}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!source.ok) {
    const detail = await source.text().catch(() => "");
    logger.warn({ status: source.status, detail: detail.slice(0, 200) }, "Generated fusion art could not be read for sharing");
    throw new GameError("Generated fusion art could not be read for sharing.", 502);
  }

  const upload = await fetch(`${base}/storage/v1/object/catalog-art/${encodeObjectPath(publicPath)}`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "image/jpeg",
      "Cache-Control": "max-age=31536000",
      "x-upsert": "true",
    },
    body: Buffer.from(await source.arrayBuffer()),
    signal: AbortSignal.timeout(120_000),
  });
  if (!upload.ok) {
    const detail = await upload.text().catch(() => "");
    logger.warn({ status: upload.status, detail: detail.slice(0, 200) }, "Shared fusion art upload failed");
    throw new GameError("Generated fusion art could not be published.", 502);
  }
  return publicPath;
}

const productionDependencies: FusionFounderArtWorkerDependencies = {
  claim: () => miniRpc<FusionFounderArtJob[]>("bf_fusion_founder_art_claim", { p_limit: 2 }),
  publish: async (job) => {
    const sharedPath = await copyGeneratedArtToCatalog(job);
    await miniRpc<boolean>("bf_fusion_founder_art_publish", {
      p_identity: job.identity,
      p_card_id: job.card_id,
      p_owner_id: job.owner_id,
      p_source_image_path: job.source_image_path,
      p_shared_image_path: sharedPath,
    });
  },
  retry: async (job) => {
    await miniRpc("bf_fusion_founder_art_retry", { p_identity: job.identity });
  },
};

export async function processFusionFounderArtBatch(
  dependencies: FusionFounderArtWorkerDependencies = productionDependencies,
): Promise<void> {
  if (Date.now() < missingRpcRetryAt) return;

  let jobs: FusionFounderArtJob[];
  try {
    jobs = await dependencies.claim();
  } catch (error) {
    if (error instanceof GameError && error.diagnostic?.code === "PGRST202") {
      missingRpcRetryAt = Date.now() + 5 * 60_000;
      logger.warn("Shared fusion artwork is waiting for its database migration.");
      return;
    }
    logger.warn({ error: String(error) }, "Could not claim shared fusion artwork jobs");
    return;
  }

  for (const job of jobs) {
    try {
      if (!IDENTITY.test(job.identity) || !isGeneratedFusionImagePath(job)) {
        throw new Error("Invalid shared fusion artwork job");
      }
      await dependencies.publish(job);
    } catch (error) {
      try {
        await dependencies.retry(job);
      } catch (retryError) {
        logger.warn(
          { cardId: job.card_id, error: String(retryError) },
          "Could not schedule a retry for shared fusion artwork",
        );
      }
      logger.warn(
        { cardId: job.card_id, attempt: job.attempt, error: String(error) },
        "Shared fusion artwork failed; it will retry automatically",
      );
    }
  }
}

let running = false;

export function startFusionFounderArtWorker(): () => void {
  let stopped = false;
  const run = async () => {
    if (stopped || running) return;
    running = true;
    try {
      await processFusionFounderArtBatch();
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(() => void run(), 30_000);
  timer.unref?.();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
