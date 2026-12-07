import assert from "node:assert/strict";
import test from "node:test";
import { loadRogueliteBattleSummary } from "./roguelite-summary-recovery";

test("an unsettled completed battle is settled once before retrying its summary", async () => {
  let summaryAttempts = 0;
  let settlementAttempts = 0;

  const summary = await loadRogueliteBattleSummary(
    async () => {
      summaryAttempts += 1;
      if (summaryAttempts === 1) {
        throw new Error("Roguelite battle rewards are not settled yet.");
      }
      return { total_rp: 7 };
    },
    async () => {
      settlementAttempts += 1;
    },
    async () => undefined,
  );

  assert.deepEqual(summary, { total_rp: 7 });
  assert.equal(summaryAttempts, 2);
  assert.equal(settlementAttempts, 1);
});

test("a summary failure of any kind triggers one safe settlement and retry", async () => {
  let settlementAttempts = 0;
  let summaryAttempts = 0;

  const summary = await loadRogueliteBattleSummary(
    async () => {
      summaryAttempts += 1;
      if (summaryAttempts === 1) throw new Error("Supabase request timed out.");
      return { total_rp: 9 };
    },
    async () => {
      settlementAttempts += 1;
    },
    async () => undefined,
  );

  assert.deepEqual(summary, { total_rp: 9 });
  assert.equal(summaryAttempts, 2);
  assert.equal(settlementAttempts, 1);
});

test("a persistently unavailable summary fails after one bounded retry", async () => {
  let settlementAttempts = 0;
  let summaryAttempts = 0;

  await assert.rejects(
    loadRogueliteBattleSummary(
      async () => {
        summaryAttempts += 1;
        throw new Error("Summary RPC unavailable.");
      },
      async () => {
        settlementAttempts += 1;
      },
      async () => undefined,
    ),
    /Summary RPC unavailable/,
  );

  assert.equal(summaryAttempts, 2);
  assert.equal(settlementAttempts, 1);
});
