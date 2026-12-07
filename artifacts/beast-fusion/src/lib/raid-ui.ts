import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { loadRaid, type RaidState, type RaidPet } from './raid-db';
import type { ElementType } from './beast-db';

export const RAID_POLL_MS = 8000;
export const errText = playerErrorMessage;
export function petDamage(pet: Pick<RaidPet, 'level' | 'elements'>, boost: ElementType | null) {
  return pet.level * (boost && pet.elements.includes(boost) ? 2 : 1);
}
export function fmtLeft(ms: number) {
  if (ms <= 0) return '0m';
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${Math.max(1, m % 60)}m`;
}
export function newRequestId() { return crypto.randomUUID(); }

/** Polls raid state every 8s while visible; stale responses are discarded; state cleared on unmount. */
export function useRaidState(eventId: string | null, page: number, enabled = true) {
  const [state, setState] = useState<RaidState | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [lastOk, setLastOk] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const gen = useRef(0);
  const load = useCallback(async () => {
    const my = ++gen.current;
    try {
      const s = await loadRaid(eventId, page);
      if (my !== gen.current) return;
      setState(s); setError(''); setLastOk(Date.now());
      if (s?.server_time) setOffset(new Date(s.server_time).getTime() - Date.now());
    } catch (e) { if (my === gen.current) setError(errText(e)); }
    finally { if (my === gen.current) setLoading(false); }
  }, [eventId, page]);
  useEffect(() => {
    if (!enabled) return;
    setLoading(true); void load();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, RAID_POLL_MS);
    const vis = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', vis);
    return () => { gen.current++; clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [load, enabled]);
  useEffect(() => () => { setState(null); }, []);
  return { state, error, loading, lastOk, offset, reload: load };
}
export function useNow(offset: number) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => { setNow(Date.now() + offset); const t = window.setInterval(() => setNow(Date.now() + offset), 1000); return () => clearInterval(t); }, [offset]);
  return now;
}
