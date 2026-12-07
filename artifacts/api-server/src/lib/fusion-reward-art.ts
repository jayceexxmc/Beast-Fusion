import { createFusionArtwork } from "./fusion-art-generation";
import { logger } from "./logger";
import { GameError, miniRpc } from "./minigames-service";

export type RewardFusionArtJob = {
  card_id: string;
  owner_id: string;
  ingredients: string[];
  attempt: number;
};

export type RewardFusionArtWorkerDependencies = {
  claim: () => Promise<RewardFusionArtJob[]>;
  generate: (job: RewardFusionArtJob) => Promise<string>;
  attach: (job: RewardFusionArtJob, path: string) => Promise<boolean>;
  retry: (job: RewardFusionArtJob) => Promise<void>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let rewardArtRpcUnavailable = false;

const productionDependencies: RewardFusionArtWorkerDependencies = {
  claim: () => miniRpc<RewardFusionArtJob[]>("bf_reward_fusion_art_claim", { p_limit: 1 }),
  generate: async (job) => {
    const imagePath = `${job.owner_id}/reward-fusions/${job.card_id}.jpg`;
    await createFusionArtwork(job.ingredients, imagePath);
    return imagePath;
  },
  attach: (job, path) => miniRpc<boolean>("bf_reward_fusion_art_attach", {
    p_card_id: job.card_id,
    p_owner_id: job.owner_id,
    p_image_path: path,
  }),
  retry: async (job) => {
    await miniRpc("bf_reward_fusion_art_retry", { p_card_id: job.card_id });
  },
};

export async function processRewardFusionArtBatch(
  dependencies: RewardFusionArtWorkerDependencies = productionDependencies,
): Promise<void> {
  let jobs: RewardFusionArtJob[];
  if (rewardArtRpcUnavailable) return;
  try {
    jobs = await dependencies.claim();
  } catch (error) {
    if (error instanceof GameError && error.diagnostic?.code === "PGRST202") {
      rewardArtRpcUnavailable = true;
      logger.warn("Reward fusion artwork is paused until its database migration is applied.");
      return;
    }
    logger.warn({ error: String(error) }, "Could not claim reward fusion artwork jobs");
    return;
  }

  for (const job of jobs) {
    try {
      if (
        !UUID.test(job.card_id) ||
        !UUID.test(job.owner_id) ||
        !Array.isArray(job.ingredients) ||
        job.ingredients.length < 2 ||
        job.ingredients.length > 3 ||
        job.ingredients.some((name) => typeof name !== "string" || !name.trim())
      ) {
        throw new Error("Invalid reward fusion artwork job");
      }
      const path = await dependencies.generate(job);
      await dependencies.attach(job, path);
    } catch {
      try {
        await dependencies.retry(job);
      } catch (retryError) {
        logger.warn(
          { cardId: job.card_id, error: String(retryError) },
          "Could not schedule a retry for reward fusion artwork",
        );
      }
      logger.warn(
        { cardId: job.card_id, attempt: job.attempt },
        "Reward fusion artwork failed; it will retry automatically",
      );
    }
  }
}

let running = false;

export function startRewardFusionArtWorker(): () => void {
  let stopped = false;
  const run = async () => {
    if (stopped || running) return;
    running = true;
    try {
      await processRewardFusionArtBatch();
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
