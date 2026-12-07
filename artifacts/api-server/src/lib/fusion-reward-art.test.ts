import assert from "node:assert/strict";
import test from "node:test";
import {
  processRewardFusionArtBatch,
  type RewardFusionArtJob,
  type RewardFusionArtWorkerDependencies,
} from "./fusion-reward-art";

const job = (id: string): RewardFusionArtJob => ({
  card_id: `11111111-1111-4111-8111-${id.padStart(12, "0")}`,
  owner_id: "22222222-2222-4222-8222-222222222222",
  ingredients: ["River Otter", "Red Fox", "Snowy Owl"],
  attempt: 1,
});

test("reward fusion artwork is attached to the earned card", async () => {
  const current = job("1");
  const calls: string[] = [];
  const dependencies: RewardFusionArtWorkerDependencies = {
    claim: async () => [current],
    generate: async (claimed) => {
      calls.push(`generate:${claimed.card_id}`);
      return `${claimed.owner_id}/reward-fusions/${claimed.card_id}.jpg`;
    },
    attach: async (claimed, path) => {
      calls.push(`attach:${claimed.card_id}:${path}`);
      return true;
    },
    retry: async () => { calls.push("retry"); },
  };

  await processRewardFusionArtBatch(dependencies);
  assert.deepEqual(calls, [
    `generate:${current.card_id}`,
    `attach:${current.card_id}:${current.owner_id}/reward-fusions/${current.card_id}.jpg`,
  ]);
});

test("failed reward artwork schedules retry and continues through the batch", async () => {
  const failed = job("2");
  const succeeded = job("3");
  const calls: string[] = [];
  const dependencies: RewardFusionArtWorkerDependencies = {
    claim: async () => [failed, succeeded],
    generate: async (claimed) => {
      calls.push(`generate:${claimed.card_id}`);
      if (claimed.card_id === failed.card_id) throw new Error("Cloudflare unavailable");
      return `${claimed.owner_id}/reward-fusions/${claimed.card_id}.jpg`;
    },
    attach: async (claimed) => {
      calls.push(`attach:${claimed.card_id}`);
      return true;
    },
    retry: async (claimed) => { calls.push(`retry:${claimed.card_id}`); },
  };

  await processRewardFusionArtBatch(dependencies);
  assert.deepEqual(calls, [
    `generate:${failed.card_id}`,
    `retry:${failed.card_id}`,
    `generate:${succeeded.card_id}`,
    `attach:${succeeded.card_id}`,
  ]);
});
