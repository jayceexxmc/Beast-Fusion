import assert from "node:assert/strict";
import { test } from "node:test";
import { startOnlineWorker } from "./online-worker";
import { startMinigameWorker } from "./minigames-service";

type ScheduledTimer = {
  callback: () => void;
  delay: number;
  cleared: boolean;
  fired: boolean;
};

function stubWorkerIO(fetchStub: typeof fetch) {
  const originalFetch = globalThis.fetch;
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const originalMathRandom = Math.random;
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const originalInterval = process.env.ONLINE_WORKER_INTERVAL_MS;
  const timers: ScheduledTimer[] = [];
  let nextTimerId = 1;
  const handles = new Map<number, ScheduledTimer>();

  globalThis.fetch = fetchStub;
  globalThis.setTimeout = ((callback: (...args: unknown[]) => void, delay = 0) => {
    const timer = { callback: () => callback(), delay: Number(delay), cleared: false, fired: false };
    const handle = nextTimerId++;
    timers.push(timer);
    handles.set(handle, timer);
    return handle as unknown as ReturnType<typeof setTimeout>;
  }) as typeof setTimeout;
  globalThis.clearTimeout = ((handle: ReturnType<typeof setTimeout>) => {
    const timer = handles.get(handle as unknown as number);
    if (timer) timer.cleared = true;
  }) as typeof clearTimeout;
  Math.random = () => 0.5;
  process.env.VITE_SUPABASE_URL = "https://supabase.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  process.env.ONLINE_WORKER_INTERVAL_MS = "1000";

  return {
    timers,
    setRandom(random: () => number) {
      Math.random = random;
    },
    async waitFor(condition: () => boolean, describeFailure?: () => string) {
      const deadline = Date.now() + 1000;
      while (!condition() && Date.now() < deadline) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      assert.ok(
        condition(),
        `worker did not reach the expected state${describeFailure ? `: ${describeFailure()}` : ""}`,
      );
    },
    runTimer(delay: number, newest = false) {
      const matches = timers.filter((timer) => !timer.cleared && !timer.fired && timer.delay === delay);
      const timer = newest ? matches.at(-1) : matches[0];
      assert.ok(timer, `expected a pending timer with delay ${delay}ms`);
      timer.fired = true;
      timer.callback();
    },
    restore() {
      globalThis.fetch = originalFetch;
      globalThis.setTimeout = originalSetTimeout;
      globalThis.clearTimeout = originalClearTimeout;
      Math.random = originalMathRandom;
      if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
      else process.env.VITE_SUPABASE_URL = originalUrl;
      if (originalKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = originalKey;
      if (originalInterval === undefined) delete process.env.ONLINE_WORKER_INTERVAL_MS;
      else process.env.ONLINE_WORKER_INTERVAL_MS = originalInterval;
    },
  };
}

const response = (status = 200, body = '{"ticks":0}') => new Response(body, { status });

test("online worker drains RPC bodies and caps retry backoff, then resets after recovery", async () => {
  let workerAttempts = 0;
  const responses: Response[] = [];
  const harness = stubWorkerIO(async (input) => {
    const url = String(input);
    const isMainWorker = url.endsWith("/bf_worker_tick");
    const result = response(isMainWorker && workerAttempts++ < 5 ? 503 : 200,
      isMainWorker ? "worker response" : '{"ticks":0}');
    responses.push(result);
    return result;
  });
  const stop = startOnlineWorker();

  try {
    await harness.waitFor(() =>
      responses.length >= 6 &&
      responses.every((result) => result.bodyUsed) &&
      harness.timers.some((timer) => timer.delay === 5000),
      () => `responses=${responses.length}, unconsumed=${responses.filter((result) => !result.bodyUsed).length}, pending delays=${harness.timers.filter((timer) => !timer.cleared && !timer.fired).map((timer) => timer.delay).join(",")}`,
    );

    const retryDelays = [5000, 10000, 20000, 40000, 60000];
    for (let i = 0; i < retryDelays.length; i++) {
      const nextDelay = retryDelays[i + 1] ?? 1000;
      const existingNextTimers = harness.timers.filter((timer) => timer.delay === nextDelay).length;
      harness.runTimer(retryDelays[i]!, retryDelays[i] === 60000);
      await harness.waitFor(() =>
        workerAttempts >= i + 2 &&
        harness.timers.filter((timer) => timer.delay === nextDelay).length > existingNextTimers,
      );
    }

    assert.ok(
      harness.timers.some((timer) => timer.delay === 1000 && !timer.cleared),
      "a successful RPC should reset the worker to its normal interval",
    );
    assert.ok(responses.every((result) => result.bodyUsed), "recovery response body must also be consumed");
  } finally {
    stop();
    harness.restore();
  }
});

test("online worker jitters network retries and confirms recovery", async () => {
  let workerAttempts = 0;
  const harness = stubWorkerIO(async (input) => {
    if (String(input).endsWith("/bf_worker_tick") && workerAttempts++ === 0) {
      const cause = Object.assign(new Error("socket reset"), { code: "ECONNRESET" });
      throw Object.assign(new TypeError("fetch failed"), { cause });
    }
    return response();
  });
  harness.setRandom(() => 0);
  const stop = startOnlineWorker();

  try {
    await harness.waitFor(() => workerAttempts === 1 &&
      harness.timers.some((timer) => !timer.cleared && timer.delay === 3750));
    harness.runTimer(3750);
    await harness.waitFor(() => workerAttempts === 2 &&
      harness.timers.some((timer) => !timer.cleared && timer.delay === 1000));
  } finally {
    stop();
    harness.restore();
  }
});

test("Sunday gifts use the hourly batch, drain failures, and retry without a fast poll", async () => {
  let attempts = 0;
  const giftResponses: Response[] = [];
  const harness = stubWorkerIO(async (input, init) => {
    if (!String(input).endsWith("/bf_sunday_gifts_send")) return response();
    assert.equal(init?.method, "POST");
    assert.equal(init?.body, "{}");
    const result = response(++attempts === 1 ? 503 : 200);
    giftResponses.push(result);
    return result;
  });
  const stop = startOnlineWorker();
  try {
    await harness.waitFor(() => harness.timers.some(timer => timer.delay === 1000));
    assert.equal(attempts, 0, "Sunday delivery should not run once per game-worker tick");
    harness.runTimer(60 * 60 * 1000);
    await harness.waitFor(() => attempts === 1 && giftResponses[0]!.bodyUsed &&
      harness.timers.at(-1)?.delay === 60 * 60 * 1000);
    harness.runTimer(60 * 60 * 1000, true);
    await harness.waitFor(() => attempts === 2 && giftResponses[1]!.bodyUsed);
  } finally {
    stop();
    harness.restore();
  }
});

test("Decathlon results settle on a background interval and retry after a failure", async () => {
  let attempts = 0;
  const responses: Response[] = [];
  const harness = stubWorkerIO(async (input, init) => {
    if (!String(input).endsWith("/bf_care_decathlon_process_due_events")) return response();
    assert.equal(init?.method, "POST");
    assert.equal(init?.body, "{}");
    const result = response(++attempts === 1 ? 503 : 200);
    responses.push(result);
    return result;
  });
  const stop = startOnlineWorker();
  try {
    await harness.waitFor(() => attempts === 1 && responses[0]!.bodyUsed &&
      harness.timers.some(timer => !timer.cleared && timer.delay === 20_000));
    harness.runTimer(20_000);
    await harness.waitFor(() => attempts === 2 && responses[1]!.bodyUsed &&
      harness.timers.some(timer => !timer.cleared && timer.delay === 60_000));
  } finally {
    stop();
    harness.restore();
  }
});

test("minigame worker backs off after consecutive Supabase failures", async () => {
  const responses: Response[] = [];
  const harness = stubWorkerIO(async () => {
    const result = response(503, '{"message":"temporarily unavailable"}');
    responses.push(result);
    return result;
  });
  const stop = startMinigameWorker();

  try {
    await harness.waitFor(() => responses.length === 1 && harness.timers.some((timer) => timer.delay === 5000));
    assert.ok(responses[0]!.bodyUsed, "the failed RPC response body should be consumed");
    harness.runTimer(5000);
    await harness.waitFor(() => responses.length === 2 && harness.timers.some((timer) => timer.delay === 10000));

    const delays = harness.timers.filter((timer) => !timer.cleared).map((timer) => timer.delay);
    assert.ok(delays.includes(10000), "a second failure should increase the retry delay");
    assert.ok(!delays.includes(1000), "failures must not leave the worker polling once per second");
  } finally {
    stop();
    harness.restore();
  }
});
