import { logger } from './logger';

function retryDelay(failures: number, base: number, maximum: number) {
  return Math.min(maximum, base * 2 ** Math.min(10, failures - 1));
}

function retryDelayWithJitter(failures: number, base: number, maximum: number) {
  const delay = retryDelay(failures, base, maximum);
  return Math.min(maximum, Math.max(250, Math.round(delay * (0.75 + Math.random() * 0.5))));
}

function safeErrorMessage(message: string, url: string, key: string) {
  let safe = message;
  const baseUrl = url.replace(/\/$/, "");
  for (const endpoint of new Set([url, baseUrl])) {
    if (endpoint) safe = safe.replaceAll(endpoint, "[Supabase endpoint]");
  }
  if (key) safe = safe.replaceAll(key, "[redacted]");
  return safe.replace(/https?:\/\/[^\s"'<>]+/g, "[URL]")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 180);
}

function networkErrorDetails(error: unknown, url: string, key: string) {
  const err = error instanceof Error ? error : null;
  const cause = err && typeof err.cause === "object" && err.cause !== null
    ? err.cause as { code?: unknown }
    : null;
  const code = typeof cause?.code === "string" ? cause.code
    : err && "code" in err && typeof err.code === "string" ? err.code
    : null;
  return {
    errorName: err?.name ?? "UnknownError",
    ...(code && /^[A-Za-z0-9_-]{1,48}$/.test(code) ? { errorCode: code } : {}),
    ...(err?.message ? { errorMessage: safeErrorMessage(err.message, url, key) } : {}),
  };
}

function rpcErrorDetails(status: number, body: string, url: string, key: string) {
  let code: unknown;
  let message: unknown;
  try {
    const payload: unknown = JSON.parse(body);
    if (payload && typeof payload === "object") {
      code = (payload as { code?: unknown }).code;
      message = (payload as { message?: unknown }).message;
    }
  } catch {
    // A non-JSON error page still gets the HTTP status in the log.
  }
  return {
    status,
    ...(typeof code === "string" && /^[A-Za-z0-9_-]{1,48}$/.test(code) ? { errorCode: code } : {}),
    ...(typeof message === "string" ? { errorMessage: safeErrorMessage(message, url, key) } : {}),
  };
}

/** Only server code reads this key. All authority stays in the transaction RPC. */
export function startOnlineWorker(): () => void {
  const url = process.env['VITE_SUPABASE_URL'];
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!url || !key) {
    logger.warn('Online worker disabled: Supabase URL or server-only service-role key is missing.');
    return () => {};
  }
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let raidTimer: ReturnType<typeof setTimeout> | undefined;
  let decathlonTimer: ReturnType<typeof setTimeout> | undefined;
  let roomRaidTimer: ReturnType<typeof setTimeout> | undefined;
  let lastRoomRaidWarning = 0;
  let soloRaidTimer: ReturnType<typeof setTimeout> | undefined;
  let soloRaidFailures = 0;
  let lastSoloRaidWarning = 0;
  let gladiatorTimer: ReturnType<typeof setTimeout> | undefined;
  let gladiatorFailures = 0;
  let lastGladiatorWarning = 0;
  let youKnowWeeklyTimer: ReturnType<typeof setTimeout> | undefined;
  let lastYouKnowWeeklyWarning = 0;
  let minigameWeeklyTimer: ReturnType<typeof setTimeout> | undefined;
  let lastMinigameWeeklyWarning = 0;
  let peggleWeeklyTimer: ReturnType<typeof setTimeout> | undefined;
  let peggleWeeklyFailures = 0;
  let lastPeggleWeeklyWarning = 0;
  let weeklyRaffleTimer: ReturnType<typeof setTimeout> | undefined;
  let weeklyRaffleFailures = 0;
  let lastWeeklyRaffleWarning = 0;
  let leaderboardTimer: ReturnType<typeof setTimeout> | undefined;
  let supporterMissedClaimTimer: ReturnType<typeof setTimeout> | undefined;
  let supporterMissedClaimFailures = 0;
  let lastSupporterMissedClaimWarning = 0;
  let lastLeaderboardWarning = 0;
  let lastSundayGiftWarning = 0;
  let lastBirthdayGiftWarning = 0;
  let lastRaidWarning = 0;
  let lastWarning = 0;
  let tickFailures = 0;
  let raidFailures = 0;
  let decathlonFailures = 0;
  let lastDecathlonWarning = 0;
  let roomRaidFailures = 0;
  let youKnowWeeklyFailures = 0;
  let minigameWeeklyFailures = 0;
  const interval = Math.max(500, Math.min(5000, Number(process.env['ONLINE_WORKER_INTERVAL_MS']) || 1000));
  const tick = async () => {
    let delay = interval;
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_worker_tick`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(8000),
      });
      const status = response.status;
      if (!response.ok) {
        const body = await response.text();
        tickFailures += 1;
        delay = retryDelayWithJitter(tickFailures, 5000, 60000);
        if (Date.now() - lastWarning > 60000) {
          lastWarning = Date.now();
          logger.warn({
            ...rpcErrorDetails(status, body, url, key),
            failures: tickFailures,
          }, 'Online worker RPC failed; it will retry.');
        }
      } else {
        await response.arrayBuffer();
        if (tickFailures > 0) {
          logger.info({ failures: tickFailures }, 'Online worker recovered and is advancing matches again.');
        }
        tickFailures = 0;
      }
    } catch (error) {
      tickFailures += 1;
      delay = retryDelayWithJitter(tickFailures, 5000, 60000);
      if (Date.now() - lastWarning > 60000) {
        lastWarning = Date.now();
        logger.warn({
          ...networkErrorDetails(error, url, key),
          failures: tickFailures,
        }, 'Online worker could not reach Supabase; it will retry.');
      }
    }
    if (!stopped) timer = setTimeout(() => { void tick(); }, delay);
  };
  // Separate transactions: a raid outage must not roll back arena/minigame turns.
  const raidTick = async () => {
    let delay = 15000;
    let responseFailure: ReturnType<typeof rpcErrorDetails> | null = null;
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_raid_advance`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        const body = await response.text();
        responseFailure = rpcErrorDetails(response.status, body, url, key);
        throw new Error(`Raid worker status ${response.status}`);
      }
      const result = await response.json() as { ticks?: number };
      if (raidFailures > 0) {
        logger.info({ failures: raidFailures }, 'Boss Raid worker recovered and is advancing events again.');
      }
      raidFailures = 0;
      if ((result.ticks ?? 0) >= 12) delay = 1000;
    } catch (error) {
      raidFailures += 1;
      delay = retryDelayWithJitter(raidFailures, 15000, 120000);
      if (Date.now() - lastRaidWarning > 60000) {
        lastRaidWarning = Date.now();
        logger.warn({
          ...(responseFailure ?? networkErrorDetails(error, url, key)),
          failures: raidFailures,
        }, 'Boss Raid worker failed; it will retry.');
      }
    }
    if (!stopped) raidTimer = setTimeout(() => { void raidTick(); }, delay);
  };
  void tick();
  void raidTick();
  // Finalize due races even when their players are away from the Decathlon screen.
  const decathlonTick = async () => {
    let delay = 60_000;
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_care_decathlon_process_due_events`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(15_000),
      });
      await response.arrayBuffer();
      if (!response.ok) throw new Error(`Decathlon settlement returned ${response.status}`);
      decathlonFailures = 0;
    } catch {
      decathlonFailures += 1;
      delay = retryDelay(decathlonFailures, 20_000, 5 * 60 * 1000);
      if (Date.now() - lastDecathlonWarning > 60_000) {
        lastDecathlonWarning = Date.now();
        logger.warn('Decathlon results could not settle; the worker will retry.');
      }
    }
    if (!stopped) decathlonTimer = setTimeout(() => { void decathlonTick(); }, delay);
  };
  void decathlonTick();
  // Room raids have their own bounded catch-up transaction and cannot block turns
  // or the unrelated weekly Global Boss event.
  const roomRaidTick = async () => {
    let delay = 15000;
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_room_raid_advance`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        await response.arrayBuffer();
        throw new Error('Room raid advancement unavailable');
      }
      const result = await response.json() as { ticks?: number };
      roomRaidFailures = 0;
      if ((result.ticks ?? 0) >= 12) delay = 1000;
    } catch {
      roomRaidFailures += 1;
      delay = retryDelay(roomRaidFailures, 15000, 120000);
      if (Date.now() - lastRoomRaidWarning > 60000) {
        lastRoomRaidWarning = Date.now();
        logger.warn('Room Raids could not advance; hourly attacks will catch up after the raid migrations and connection are available.');
      }
    }
    if (!stopped) roomRaidTimer = setTimeout(() => { void roomRaidTick(); }, delay);
  };
  void roomRaidTick();
  const soloRaidTick = async () => {
    let delay = 15000;
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_solo_raid_advance`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{"p_user":null}',
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        await response.arrayBuffer();
        throw new Error('Solo Raid Den advancement unavailable');
      }
      const result = await response.json() as { ticks?: number };
      soloRaidFailures = 0;
      if ((result.ticks ?? 0) >= 12) delay = 1000;
    } catch {
      soloRaidFailures += 1;
      delay = retryDelay(soloRaidFailures, 15000, 120000);
      if (Date.now() - lastSoloRaidWarning > 60000) {
        lastSoloRaidWarning = Date.now();
        logger.warn('Solo Raid Dens could not advance; hourly attacks will catch up after the database migration and connection are available.');
      }
    }
    if (!stopped) soloRaidTimer = setTimeout(() => { void soloRaidTick(); }, delay);
  };
  void soloRaidTick();
  const gladiatorTick = async () => {
    let delay = 15000;
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_gladiator_advance`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(15000),
      });
      await response.arrayBuffer();
      if (!response.ok) {
        throw new Error('Gladiator Pit advancement unavailable');
      }
      gladiatorFailures = 0;
    } catch {
      gladiatorFailures += 1;
      delay = retryDelay(gladiatorFailures, 15000, 120000);
      if (Date.now() - lastGladiatorWarning > 60000) {
        lastGladiatorWarning = Date.now();
        logger.warn('Gladiator Pit could not advance; the current fight will settle after the database connection recovers.');
      }
    }
    if (!stopped) gladiatorTimer = setTimeout(() => { void gladiatorTick(); }, delay);
  };
  void gladiatorTick();
  // Independent transaction: prize delivery cannot delay or roll back live turns.
  const youKnowWeeklyTick = async () => {
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_youknow_weekly_settle`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(15000),
      });
      await response.arrayBuffer();
      if (!response.ok) throw new Error('Weekly settlement failed');
      youKnowWeeklyFailures = 0;
    } catch {
      youKnowWeeklyFailures += 1;
      if (Date.now() - lastYouKnowWeeklyWarning > 60000) {
        lastYouKnowWeeklyWarning = Date.now();
        logger.warn('YouKnow weekly prizes could not settle; delivery will retry automatically.');
      }
    }
    if (!stopped) youKnowWeeklyTimer = setTimeout(() => { void youKnowWeeklyTick(); }, youKnowWeeklyFailures ? retryDelay(youKnowWeeklyFailures, 60000, 10 * 60 * 1000) : 60000);
  };
  void youKnowWeeklyTick();
  const minigameWeeklyTick = async () => {
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_minigame_weekly_settle`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(15000),
      });
      await response.arrayBuffer();
      if (!response.ok) throw new Error('Minigame weekly settlement failed');
      minigameWeeklyFailures = 0;
    } catch {
      minigameWeeklyFailures += 1;
      if (Date.now() - lastMinigameWeeklyWarning > 60000) {
        lastMinigameWeeklyWarning = Date.now();
        logger.warn('Minigame weekly prizes could not settle; delivery will retry after the migration and connection are available.');
      }
    }
    if (!stopped) minigameWeeklyTimer = setTimeout(() => { void minigameWeeklyTick(); }, minigameWeeklyFailures ? retryDelay(minigameWeeklyFailures, 60000, 10 * 60 * 1000) : 60000);
  };
  void minigameWeeklyTick();
  // Keep Peggle settlement independent so a different minigame's failure does
  // not delay its weekly rewards.
  const peggleWeeklyTick = async () => {
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_peggle_weekly_reward_settle`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(15000),
      });
      await response.arrayBuffer();
      if (!response.ok) throw new Error('Beast Peggle weekly settlement failed');
      peggleWeeklyFailures = 0;
    } catch {
      peggleWeeklyFailures += 1;
      if (Date.now() - lastPeggleWeeklyWarning > 60000) {
        lastPeggleWeeklyWarning = Date.now();
        logger.warn('Beast Peggle weekly prizes could not settle; delivery will retry after the migration and connection are available.');
      }
    }
    if (!stopped) peggleWeeklyTimer = setTimeout(() => { void peggleWeeklyTick(); }, peggleWeeklyFailures ? retryDelay(peggleWeeklyFailures, 60000, 10 * 60 * 1000) : 60000);
  };
  void peggleWeeklyTick();
  const weeklyRaffleTick = async () => {
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_weekly_raffle_settle`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(15000),
      });
      await response.arrayBuffer();
      if (!response.ok) throw new Error('Weekly raffle settlement failed');
      weeklyRaffleFailures = 0;
    } catch {
      weeklyRaffleFailures += 1;
      if (Date.now() - lastWeeklyRaffleWarning > 60000) {
        lastWeeklyRaffleWarning = Date.now();
        logger.warn('Weekly raffle draws could not settle; the worker will retry.');
      }
    }
    if (!stopped) weeklyRaffleTimer = setTimeout(() => { void weeklyRaffleTick(); }, weeklyRaffleFailures ? retryDelay(weeklyRaffleFailures, 60000, 10 * 60 * 1000) : 60 * 60 * 1000);
  };
  void weeklyRaffleTick();
  // Aggregate weekly standings at most hourly; the SQL RPC is safe across
  // multiple API instances and is force-flushed before weekly prize settlement.
  const deliverBirthdayGifts = async () => {
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_birthday_rewards_deliver`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(15000),
      });
      await response.arrayBuffer();
      if (!response.ok) throw new Error(`Birthday gift delivery returned ${response.status}`);
    } catch {
      if (Date.now() - lastBirthdayGiftWarning > 60000) {
        lastBirthdayGiftWarning = Date.now();
        logger.warn('Birthday Inbox gifts could not send; the next worker check will retry.');
      }
    }
  };
  const deliverMissedSupporterClaims = async () => {
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_supporter_missed_claims_send`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(30000),
      });
      await response.arrayBuffer();
      if (!response.ok) throw new Error(`Missed Supporter claim delivery returned ${response.status}`);
      supporterMissedClaimFailures = 0;
    } catch {
      supporterMissedClaimFailures += 1;
      if (Date.now() - lastSupporterMissedClaimWarning > 60000) {
        lastSupporterMissedClaimWarning = Date.now();
        logger.warn('Missed Supporter stipends could not send; the worker will retry.');
      }
    }
    if (!stopped) {
      const delay = supporterMissedClaimFailures
        ? retryDelay(supporterMissedClaimFailures, 60000, 10 * 60 * 1000)
        : 60 * 60 * 1000;
      supporterMissedClaimTimer = setTimeout(() => { void deliverMissedSupporterClaims(); }, delay);
    }
  };
  // Send missed daily claims after Eastern midnight and catch up after downtime.
  void deliverMissedSupporterClaims();
  // Catch up shortly after worker startup and retry in the hourly batch.
  void deliverBirthdayGifts();
  const leaderboardTick = async () => {
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_weekly_leaderboards_refresh`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(15000),
      });
      await response.arrayBuffer();
      if (!response.ok) throw new Error(`Weekly leaderboard refresh returned ${response.status}`);
    } catch {
      if (Date.now() - lastLeaderboardWarning > 60000) {
        lastLeaderboardWarning = Date.now();
        logger.warn('Weekly standings could not refresh; the hourly batch will retry.');
      }
    }
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_care_pet_leaderboard_refresh`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(15000),
      });
      await response.arrayBuffer();
      if (!response.ok) throw new Error(`Care Den leaderboard refresh returned ${response.status}`);
    } catch {
      if (Date.now() - lastLeaderboardWarning > 60000) {
        lastLeaderboardWarning = Date.now();
        logger.warn('Care Den pet standings could not refresh; the hourly worker will retry.');
      }
    }
    // One inexpensive hourly check; the database snapshots all recipients in
    // one transaction and prevents duplicate messages across API instances.
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/bf_sunday_gifts_send`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(15000),
      });
      await response.arrayBuffer();
      if (!response.ok) throw new Error(`Sunday gift delivery returned ${response.status}`);
    } catch {
      if (Date.now() - lastSundayGiftWarning > 60000) {
        lastSundayGiftWarning = Date.now();
        logger.warn('Sunday inbox gifts could not send; the hourly worker will retry.');
      }
    }
    await deliverBirthdayGifts();
    if (!stopped) leaderboardTimer = setTimeout(() => { void leaderboardTick(); }, 60 * 60 * 1000);
  };
  leaderboardTimer = setTimeout(() => { void leaderboardTick(); }, 60 * 60 * 1000);
  return () => { stopped = true; if (timer) clearTimeout(timer); if (raidTimer) clearTimeout(raidTimer); if (decathlonTimer) clearTimeout(decathlonTimer); if (roomRaidTimer) clearTimeout(roomRaidTimer); if (soloRaidTimer) clearTimeout(soloRaidTimer); if (gladiatorTimer) clearTimeout(gladiatorTimer); if (youKnowWeeklyTimer) clearTimeout(youKnowWeeklyTimer); if (minigameWeeklyTimer) clearTimeout(minigameWeeklyTimer); if (peggleWeeklyTimer) clearTimeout(peggleWeeklyTimer); if (weeklyRaffleTimer) clearTimeout(weeklyRaffleTimer); if (leaderboardTimer) clearTimeout(leaderboardTimer); if (supporterMissedClaimTimer) clearTimeout(supporterMissedClaimTimer); };
}
