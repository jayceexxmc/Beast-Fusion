import { useCallback, useEffect, useRef, useState } from 'react';
import { roomRaidTap } from './raid-rooms-db';
import { errText, newRequestId } from './raid-ui';
import { RAID_TAP_BATCH_MAX, isRaidTapHourlyLimit, isRaidTapRateLimit, raidTapCooldownMs, raidTapRetryMs } from './raid-tap-pacing';

type Batch = { id: string; count: number; sending: boolean };
const emptyView = () => ({ pending: 0, inflight: 0, error: '', rate: '', accepted: 0, rateLimited: false, retryAt: 0 });

export function useRaidTapQueue(roomId: string, onAck: () => void) {
  const pending = useRef(0), inflight = useRef<Batch | null>(null);
  const alive = useRef(false), generation = useRef(0);
  const retryAt = useRef(0), nextBatchAt = useRef(0), rateLimited = useRef(false);
  const ackRef = useRef(onAck); ackRef.current = onAck;
  const [view, setView] = useState(emptyView);
  const sync = useCallback(() => setView(v => ({ ...v, pending: pending.current, inflight: inflight.current?.count ?? 0 })), []);
  const clear = useCallback(() => {
    generation.current++;
    pending.current = 0; inflight.current = null;
    retryAt.current = 0; nextBatchAt.current = 0; rateLimited.current = false;
    if (alive.current) setView(emptyView());
  }, []);
  const flush = useCallback(async (force = false) => {
    if (!alive.current || Date.now() < nextBatchAt.current) return;
    if (inflight.current && Date.now() < retryAt.current && (!force || rateLimited.current)) return;
    if (!inflight.current) {
      if (!pending.current) return;
      const count = Math.min(RAID_TAP_BATCH_MAX, pending.current);
      pending.current -= count;
      inflight.current = { id: newRequestId(), count, sending: false };
    }
    const batch = inflight.current;
    if (batch.sending) return;
    const startedGeneration = generation.current;
    const current = () => alive.current && generation.current === startedGeneration;
    batch.sending = true; sync();
    try {
      const result = await roomRaidTap(roomId, batch.count, batch.id);
      if (!current()) return;
      if (!result || !Number.isInteger(result.accepted) || result.accepted < 0 || result.accepted > batch.count) {
        throw new Error('Your raid taps could not be confirmed. Please try again.');
      }
      inflight.current = null; retryAt.current = 0; rateLimited.current = false;
      nextBatchAt.current = Date.now() + raidTapCooldownMs(batch.count);
      const rejected = batch.count - result.accepted;
      setView(v => ({ ...v, error: '', accepted: v.accepted + result.accepted, rateLimited: false, retryAt: 0,
        rate: rejected > 0 ? `${rejected} tap${rejected === 1 ? '' : 's'} over the rate cap were rejected and not counted.` : '' }));
      ackRef.current();
    } catch (error) {
      if (!current()) return;
      const message = errText(error);
      batch.sending = false;
      rateLimited.current = isRaidTapRateLimit(message);
      retryAt.current = Date.now() + raidTapRetryMs(message, batch.count, Date.now());
      setView(v => ({ ...v, rateLimited: rateLimited.current, retryAt: retryAt.current,
        error: isRaidTapHourlyLimit(message) ? 'Hourly tap limit reached. Queued taps will retry after the next hour starts.'
          : rateLimited.current ? 'Waiting for the tap allowance to refill. Queued taps will retry automatically.'
            : `Connection interrupted: ${message}. Your taps will retry automatically and cannot count twice.` }));
    } finally {
      if (current()) sync();
    }
  }, [roomId, sync]);
  useEffect(() => {
    alive.current = true; clear();
    const timer = window.setInterval(() => void flush(), 700);
    return () => { alive.current = false; clear(); window.clearInterval(timer); };
  }, [flush, clear]);
  const add = useCallback((count: number) => {
    if (!alive.current || !Number.isInteger(count) || count <= 0) return;
    pending.current += count; sync();
  }, [sync]);
  return { ...view, add, clear, retry: () => void flush(true) };
}
