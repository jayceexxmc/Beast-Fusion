export const SOLO_RAID_TAP_SYNC_TIMEOUT_MS = 15_000;

export type SoloRaidTapBatch = {
  requestId: string;
  denId: string;
  taps: number;
  attempt: number;
};

export class SoloRaidTapSyncTimeoutError extends Error {
  constructor() {
    super('Solo Raid tap sync timed out');
    this.name = 'SoloRaidTapSyncTimeoutError';
  }
}

export function isCurrentSoloRaidTapAttempt(
  current: SoloRaidTapBatch | null,
  batch: SoloRaidTapBatch,
  attempt: number,
) {
  return current === batch && batch.attempt === attempt;
}

export function withSoloRaidTapTimeout<T>(
  send: () => Promise<T>,
  timeoutMs = SOLO_RAID_TAP_SYNC_TIMEOUT_MS,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new SoloRaidTapSyncTimeoutError()), timeoutMs);
    Promise.resolve().then(send).then(
      (result) => {
        clearTimeout(timer);
        resolve(result);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
