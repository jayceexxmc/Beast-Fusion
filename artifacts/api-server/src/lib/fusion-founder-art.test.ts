import assert from "node:assert/strict";
import test from "node:test";
import {
  isGeneratedFusionImagePath,
  processFusionFounderArtBatch,
  publicFusionFounderArtPath,
  type FusionFounderArtJob,
  type FusionFounderArtWorkerDependencies,
} from "./fusion-founder-art";

const exampleJob = (path = "22222222-2222-4222-8222-222222222222/fusions/33333333-3333-4333-8333-333333333333.jpg"): FusionFounderArtJob => ({
  identity: `fusion:${"a".repeat(64)}`,
  card_id: "33333333-3333-4333-8333-333333333333",
  owner_id: "22222222-2222-4222-8222-222222222222",
  source_image_path: path,
  attempt: 1,
});

test("only Cloudflare-generated Fusion Lab and reward paths are shareable", () => {
  assert.equal(isGeneratedFusionImagePath(exampleJob()), true);
  assert.equal(isGeneratedFusionImagePath(exampleJob(
    "22222222-2222-4222-8222-222222222222/fusions/generated/33333333-3333-4333-8333-333333333333.jpg",
  )), true);
  assert.equal(isGeneratedFusionImagePath(exampleJob(
    "22222222-2222-4222-8222-222222222222/reward-fusions/33333333-3333-4333-8333-333333333333.jpg",
  )), true);
  assert.equal(isGeneratedFusionImagePath(exampleJob(
    "22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333/upload.webp",
  )), false);
  assert.equal(isGeneratedFusionImagePath(exampleJob(
    "other-owner/fusions/33333333-3333-4333-8333-333333333333.jpg",
  )), false);
});

test("shared fusion art uses a stable public catalog path derived from discovery identity", () => {
  assert.equal(
    publicFusionFounderArtPath(`fusion:${"b".repeat(64)}`),
    `fusion-founders/${"b".repeat(64)}.jpg`,
  );
  assert.throws(() => publicFusionFounderArtPath("animal:invalid"), /Invalid fusion discovery identity/);
});

test("founder artwork publishes generated images and retries failures", async () => {
  const first = exampleJob();
  const second = exampleJob(
    "22222222-2222-4222-8222-222222222222/reward-fusions/33333333-3333-4333-8333-333333333333.jpg",
  );
  const calls: string[] = [];
  const dependencies: FusionFounderArtWorkerDependencies = {
    claim: async () => [first, second],
    publish: async (job) => {
      calls.push(`publish:${job.source_image_path}`);
      if (job === first) throw new Error("Storage unavailable");
    },
    retry: async (job) => { calls.push(`retry:${job.source_image_path}`); },
  };

  await processFusionFounderArtBatch(dependencies);
  assert.deepEqual(calls, [
    `publish:${first.source_image_path}`,
    `retry:${first.source_image_path}`,
    `publish:${second.source_image_path}`,
  ]);
});
