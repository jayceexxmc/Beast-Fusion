export const RAID_TAP_BATCH_MAX = 100;
export const RAID_TAPS_PER_SECOND = 8;

export const isRaidTapRateLimit = (message: string) =>
  /rate|limit|too many|burst|cap|syncing too quickly|too fast/i.test(message);

export const isRaidTapHourlyLimit = (message: string) =>
  /28,800|28800|hourly.*limit/i.test(message);

// Refill the allowance for the ENTIRE batch, including an uncertain retry.
// Fixed three/five-second delays cannot safely retry a 100-tap batch.
export const raidTapCooldownMs = (count: number) =>
  Math.ceil(count / RAID_TAPS_PER_SECOND * 1000) + 100;

export function raidTapRetryMs(message: string, count: number, now: number) {
  if (isRaidTapHourlyLimit(message)) return 3_600_000 - now % 3_600_000 + 1000;
  return isRaidTapRateLimit(message) ? raidTapCooldownMs(count) : 5000;
}
