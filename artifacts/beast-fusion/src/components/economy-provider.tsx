import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { economyAction, economyState, loadWalletBalance, watchEconomy, type CrateKey, type CrateOpening, type EconomyResult, type EconomyState } from '@/lib/economy-db';
import { economyErrorMessage as errMsg, uncertainEconomyOutcome as uncertain } from '@/lib/economy-errors';
import { parseStoredOpenCrateRequest } from '@/lib/crate-batch-recovery';

export type EconomyAction = 'claim_hourly' | 'claim_daily' | 'buy_crate' | 'open_crates' | 'buy_pet_pills' | 'buy_custom_card_voucher';
export type PurchaseOptions = { quantity?: number; skipAnimation?: boolean; crate?: CrateKey; gradeTarget?: number };
export type CrateOpeningProgress = { completed: number; total: number; failed: boolean };
type Ctx = {
  state: EconomyState | null; walletBalance: number | null; loading: boolean; error: string; offset: number; busy: EconomyAction | '';
  recovering: boolean; lastOpening: CrateOpening | null; setLastOpening: (o: CrateOpening | null) => void;
  lastOpenings: CrateOpening[]; openingMode: 'tap' | 'summary'; dismissOpenings: () => void;
  openingProgress: CrateOpeningProgress | null; openingError: string; canRecoverOpening: boolean;
  resumeCrateBatch: () => Promise<EconomyResult | null>; recoverCrateBatch: () => Promise<void>;
  refreshCollectionAfterCrateReveal: () => void;
  reload: (allowOlderState?: boolean) => Promise<void>; run: (action: EconomyAction, options?: PurchaseOptions) => Promise<EconomyResult | null>;
};
type StoredEconomyRequest = {
  id: string;
  quantity: number;
  skipAnimation: boolean;
  crate?: CrateKey;
  gradeTarget?: number;
  requestIds?: string[];
};
const EconomyContext = createContext<Ctx | null>(null);
const ACTIONS: EconomyAction[] = ['claim_hourly', 'claim_daily', 'buy_crate', 'open_crates', 'buy_pet_pills', 'buy_custom_card_voucher'];
const PREFIX = 'bf:econ:';
const keyFor = (userId: string, action: EconomyAction) => `${PREFIX}${userId}:${action}`;

function readKey(k: string) { try { return sessionStorage.getItem(k); } catch { return null; } }
function writeKey(k: string, v: string | null) { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* storage unavailable */ } }

export function EconomyProvider({ userId, profileVersion, onCollectionChanged, onCrateRevealPendingChange, children }: { userId: string; isGuest: boolean; profileVersion: unknown; onCollectionChanged: () => void; onCrateRevealPendingChange: (pending: boolean) => void; onCratePreloadFinishCards: (cardIds: string[]) => void; children: React.ReactNode }) {
  const [state, setState] = useState<EconomyState | null>(null);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState<EconomyAction | ''>('');
  const [recovering, setRecovering] = useState(false);
  const [openingProgress, setOpeningProgress] = useState<CrateOpeningProgress | null>(null);
  const [openingError, setOpeningError] = useState('');
  const [canRecoverOpening, setCanRecoverOpening] = useState(false);
  const [lastOpenings, setLastOpenings] = useState<CrateOpening[]>([]);
  const [openingMode, setOpeningMode] = useState<'tap' | 'summary'>('tap');
  const busyRef = useRef(false);
  const alive = useRef(true);
  const activeUserId = useRef(userId);
  activeUserId.current = userId;
  const walletSnapshot = useRef<{ balance: number; updatedAt: number } | null>(null);
  const reloadInFlight = useRef<{ owner: string; allowOlderState: boolean; promise: Promise<void> } | null>(null);
  const latestServerTime = useRef(-Infinity);
  const stateRef = useRef<EconomyState | null>(state);
  stateRef.current = state;
  const changedRef = useRef(onCollectionChanged); changedRef.current = onCollectionChanged;
  const refreshCollectionAfterCrateReveal = useCallback(() => {
    onCrateRevealPendingChange(false);
    changedRef.current();
  }, [onCrateRevealPendingChange]);
  useEffect(() => () => onCrateRevealPendingChange(false), [onCrateRevealPendingChange]);

  const acceptWalletBalance = useCallback((balance: number, updatedAt: string) => {
    const timestamp = Date.parse(updatedAt);
    if (!Number.isSafeInteger(balance) || !Number.isFinite(timestamp)) return;
    if (walletSnapshot.current && timestamp < walletSnapshot.current.updatedAt) return;
    walletSnapshot.current = { balance, updatedAt: timestamp };
    latestServerTime.current = Math.max(latestServerTime.current, timestamp);
    setWalletBalance(balance);
    setState(current => current ? { ...current, balance } : current);
  }, []);
  const apply = useCallback((s: EconomyState, allowOlderState = false) => {
    const serverTime = new Date(s.server_time).getTime();
    // A slow pre-purchase fetch must not overwrite a newer committed wallet response.
    if (serverTime < latestServerTime.current && !allowOlderState) return;
    latestServerTime.current = Math.max(latestServerTime.current, serverTime);
    setOffset(new Date(s.server_time).getTime() - Date.now());
    const currentWallet = walletSnapshot.current;
    if (currentWallet && currentWallet.updatedAt >= serverTime) {
      setState({ ...s, balance: currentWallet.balance });
    } else {
      walletSnapshot.current = { balance: s.balance, updatedAt: serverTime };
      setWalletBalance(s.balance);
      setState(s);
    }
    setError('');
  }, []);
  const reload = useCallback(async (allowOlderState = false) => {
    const owner = userId;
    if (reloadInFlight.current?.owner === owner
      && (!allowOlderState || reloadInFlight.current.allowOlderState)) {
      return reloadInFlight.current.promise;
    }
    const promise = (async () => {
      try {
        const s = await economyState();
        if (alive.current && activeUserId.current === owner) {
          apply(s, allowOlderState);
          if (allowOlderState) {
            setOpeningError('');
            setCanRecoverOpening(false);
          }
        }
      } catch (e) {
        if (alive.current && activeUserId.current === owner) setError(errMsg(e));
      } finally {
        if (alive.current && activeUserId.current === owner) setLoading(false);
      }
    })();
    reloadInFlight.current = { owner, allowOlderState, promise };
    try { await promise; }
    finally {
      if (reloadInFlight.current?.promise === promise) reloadInFlight.current = null;
    }
  }, [apply, userId]);

  const run = useCallback(async (action: EconomyAction, options: PurchaseOptions = {}, silent = false): Promise<EconomyResult | null> => {
    if (busyRef.current) return null;
    busyRef.current = true; setBusy(action);
    if (action === 'open_crates') {
      setOpeningError('');
      setCanRecoverOpening(false);
    }
    const k = keyFor(userId, action);
    let stored = readKey(k);
    if (!stored) {
      const id = crypto.randomUUID();
      const quantity = options.quantity ?? 1;
      const requestIds = action === 'open_crates'
        ? [id, ...Array.from({ length: Math.max(0, quantity - 1) }, () => crypto.randomUUID())]
        : undefined;
      const selectedCrate = options.crate ?? 'wild';
      stored = action === 'buy_crate' || action === 'open_crates' || action === 'buy_pet_pills' || action === 'buy_custom_card_voucher'
        ? JSON.stringify({
          id,
          quantity,
          skipAnimation: !!options.skipAnimation,
          crate: selectedCrate,
          ...(selectedCrate === 'graded_card' ? { gradeTarget: options.gradeTarget ?? 10 } : {}),
          ...(requestIds ? {
            requestIds,
          } : {}),
        })
        : id;
      writeKey(k, stored);
    }
    let pending: StoredEconomyRequest | null = null;
    let preservePending = false;
    let preserveCrateProgress = false;
    let batchCompleted = 0;
    let needsStateReload = false;
    try {
      // Older single-ID and parent-batch formats remain replayable. Invalid
      // local batch data is handled separately from an uncertain server result.
      if (action === 'open_crates') {
        const parsed = parseStoredOpenCrateRequest(stored, options.crate ?? 'wild');
        if (!parsed.ok) {
          throw Object.assign(new Error(parsed.reason), { code: 'LOCAL_INVALID_OPEN_REQUEST' });
        }
        pending = parsed.request;
      } else {
        pending = stored.startsWith('{') ? JSON.parse(stored) as StoredEconomyRequest : null;
      }
      if (action === 'open_crates' && pending && options.quantity != null) {
        const quantityChanged = pending.quantity !== options.quantity;
        const crateChanged = options.crate != null && (pending.crate ?? 'wild') !== options.crate;
        if (quantityChanged || crateChanged) {
          preservePending = true;
          const crateName = (pending.crate ?? 'wild').replaceAll('_', ' ');
          throw new Error(`A previous batch of ${pending.quantity} ${crateName} crates is still waiting to finish. Retry that same batch before starting another opening.`);
        }
      }
      if (action === 'buy_custom_card_voucher' && pending && options.quantity != null && pending.quantity !== options.quantity) {
        preservePending = true;
        throw new Error(`A previous purchase of ${pending.quantity} custom-card vouchers is still waiting to finish. Retry that same purchase before starting another.`);
      }
      if (action === 'buy_crate' && pending?.crate === 'graded_card'
        && (pending.quantity !== (options.quantity ?? 1)
          || pending.gradeTarget !== (options.gradeTarget ?? 10))) {
        preservePending = true;
        throw new Error(`A previous ${pending.quantity}-pack purchase targeting grade ${pending.gradeTarget ?? 'unknown'} is still waiting to finish. Retry that same purchase before starting another.`);
      }
      const resumableBatch = action === 'open_crates'
        && pending !== null
        && Array.isArray(pending.requestIds)
        && pending.quantity > 1
        && pending.requestIds.length === pending.quantity;
      preserveCrateProgress = action === 'open_crates' && pending !== null;
      if (action === 'open_crates' && pending) {
        setOpeningProgress({ completed: 0, total: pending.quantity, failed: false });
      }
      if (action === 'open_crates') onCrateRevealPendingChange(true);
      const res = await economyAction(
        action,
        pending?.id ?? stored,
        pending?.quantity,
        pending?.crate ?? 'wild',
        pending?.requestIds,
        resumableBatch ? (completed, total) => {
          batchCompleted = completed;
          setOpeningProgress({ completed, total, failed: false });
        } : undefined,
        pending?.gradeTarget ?? options.gradeTarget,
      );
      const result: EconomyResult = {
        ...res,
        request: { quantity: pending?.quantity ?? options.quantity, crate: pending?.crate ?? options.crate ?? 'wild' },
      };
      writeKey(k, null);
      preserveCrateProgress = false;
      setOpeningProgress(null);
      if (action === 'open_crates') {
        setOpeningError('');
        setCanRecoverOpening(false);
      }
      if (!alive.current) return res;
      if (res.state) {
        apply(res.state);
      }
      else {
        const quick = res.quick_state;
        const serverTime = quick ? new Date(quick.server_time).getTime() : Number.NaN;
        if (quick && Number.isFinite(serverTime) && serverTime >= latestServerTime.current) {
          if (!stateRef.current) needsStateReload = true;
          latestServerTime.current = serverTime;
          walletSnapshot.current = { balance: quick.balance, updatedAt: serverTime };
          setWalletBalance(quick.balance);
          setOffset(serverTime - Date.now());
          setState(current => {
            if (!current) return current;
            const crateInventory = { ...current.crate_inventory };
            if (quick.crate_stock > 0) crateInventory[quick.crate_key] = quick.crate_stock;
            else delete crateInventory[quick.crate_key];
            const newOpenings = res.openings ?? (res.opening ? [res.opening] : []);
            const newOpeningIds = new Set(newOpenings.map(opening => opening.id));
            return {
              ...current,
              balance: quick.balance,
              fusion_cells: quick.fusion_cells,
              crate_inventory: crateInventory,
              openings: [...newOpenings, ...current.openings.filter(opening => !newOpeningIds.has(opening.id))].slice(0, 10),
              server_time: quick.server_time,
            };
          });
          setError('');
        } else {
          if (action === 'claim_hourly' || action === 'claim_daily') setError('');
          else setError('Your crate rewards were saved, but your balance could not refresh. Use Refresh to update it.');
          needsStateReload = true;
        }
      }
      // Refresh prepared-queue counts outside the crate-opening transaction.
      if (action === 'open_crates') needsStateReload = true;
      if (needsStateReload) void reload();
      if (res.opening) {
        setLastOpenings(res.openings ?? [res.opening]);
        setOpeningMode(silent || pending?.skipAnimation ? 'summary' : 'tap');
      }
      return result;
    } catch (e) {
      const code = (e as { code?: unknown })?.code;
      if (action === 'open_crates' && code === 'LOCAL_INVALID_OPEN_REQUEST') {
        writeKey(k, null);
        setOpeningProgress(null);
        setCanRecoverOpening(false);
        setOpeningError('The saved opening details were incomplete, so I cleared only the local retry data. Completed cards remain saved. Refresh your pack inventory, then open any packs still marked unopened.');
        onCrateRevealPendingChange(false);
        void reload(true);
        return null;
      }
      const resumableOpen = action === 'open_crates' && pending !== null;
      const uncertainOutcome = uncertain(e);
      if (!preservePending && !resumableOpen && !uncertainOutcome) writeKey(k, null);
      if (action === 'open_crates' && !resumableOpen && !uncertainOutcome) onCrateRevealPendingChange(false);
      if (resumableOpen && pending) {
        preserveCrateProgress = true;
        const total = pending.quantity;
        setOpeningProgress(current => ({
          completed: batchCompleted || current?.completed || 0,
          total,
          failed: true,
        }));
        setCanRecoverOpening(!uncertainOutcome);
        setOpeningError(uncertainOutcome
          ? 'We could not confirm the last pack request. The original batch is still saved; resume it again to safely check for its saved result.'
          : `The opening stopped: ${errMsg(e)} Completed packs remain saved. Retry this batch, or refresh the saved results and continue with unopened packs.`);
        if (batchCompleted > 0) {
          void reload();
        }
      } else if (action === 'open_crates') {
        setCanRecoverOpening(false);
        setOpeningError(uncertainOutcome
          ? 'We could not confirm the pack request. Retry the same opening so a saved result is not missed.'
          : `The pack could not be opened: ${errMsg(e)} Refresh your pack inventory before trying again.`);
      }
      if (!silent) throw e;
      return null;
    } finally {
      if (!preserveCrateProgress) setOpeningProgress(null);
      busyRef.current = false;
      if (alive.current) setBusy('');
    }
  }, [userId, apply, reload, onCrateRevealPendingChange]);

  const resumeCrateBatch = useCallback(async () => {
    try {
      return await run('open_crates', {});
    } catch (error) {
      const uncertainOutcome = uncertain(error);
      setCanRecoverOpening(!uncertainOutcome);
      setOpeningError(uncertainOutcome
        ? 'We could not confirm the last pack request. The original batch is still saved; resume it again to safely check for its saved result.'
        : `The opening stopped: ${errMsg(error)} Completed packs remain saved. Retry this batch, or refresh the saved results and continue with unopened packs.`);
      return null;
    }
  }, [run]);

  const recoverCrateBatch = useCallback(async () => {
    if (busyRef.current || !canRecoverOpening) return;
    const owner = userId;
    const k = keyFor(owner, 'open_crates');
    busyRef.current = true;
    setBusy('open_crates');
    setOpeningError('');
    try {
      const fresh = await economyState();
      if (!alive.current || activeUserId.current !== owner) return;
      apply(fresh, true);
      writeKey(k, null);
      setOpeningProgress(null);
      setCanRecoverOpening(false);
      setOpeningError('Pack inventory refreshed. Completed cards remain in your collection; open any packs still marked unopened.');
      onCrateRevealPendingChange(false);
    } catch {
      if (activeUserId.current === owner) {
        setCanRecoverOpening(true);
        setOpeningError('Could not refresh the saved pack results, so the original batch was kept. Try Resume opening again or refresh when your connection is stable.');
      }
    } finally {
      busyRef.current = false;
      if (alive.current && activeUserId.current === owner) setBusy('');
    }
  }, [userId, canRecoverOpening, apply, onCrateRevealPendingChange]);

  // Scope: clear any economy keys belonging to other accounts; replay pending requests for this one.
  useEffect(() => {
    alive.current = true;
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) { const k = sessionStorage.key(i); if (k?.startsWith(PREFIX) && !k.startsWith(`${PREFIX}${userId}:`)) sessionStorage.removeItem(k); }
    } catch { /* ignore */ }
    let cancelled = false;
    (async () => {
      walletSnapshot.current = null;
      latestServerTime.current = -Infinity;
      setState(null);
      setWalletBalance(null);
      setLoading(true);
      setError('');
      setOpeningProgress(null);
      setOpeningError('');
      setCanRecoverOpening(false);
      setLastOpenings([]);
      void loadWalletBalance()
        .then(snapshot => {
          if (snapshot && alive.current && activeUserId.current === userId) {
            acceptWalletBalance(snapshot.balance, snapshot.updated_at);
          }
        })
        .catch(error => console.warn('The quick coin balance read failed; the full Shop refresh will retry it.', error));
      await reload();
      const pending = ACTIONS.filter((a) => readKey(keyFor(userId, a)));
      if (!pending.length) return;
      setRecovering(true);
      for (const a of pending) { if (cancelled) break; await run(a, {}, true); }
      if (!cancelled) setRecovering(false);
    })();
    return () => { cancelled = true; alive.current = false; };
  }, [userId, reload, run, acceptWalletBalance]);

  // Realtime wallet changes patch the balance directly instead of rebuilding the
  // larger catalog, crate, opening-history, and stipend snapshot on every coin event.
  useEffect(() => {
    let cleanup = () => {};
    try { cleanup = watchEconomy(userId, (balance, updatedAt) => acceptWalletBalance(balance, updatedAt)); } catch { /* polling covers it */ }
    const onFocus = () => { if (document.visibilityState === 'visible') void reload(); };
    window.addEventListener('focus', onFocus); document.addEventListener('visibilitychange', onFocus); window.addEventListener('online', onFocus);
    let polls = 0;
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible' && polls < 120) { polls++; void reload(); } }, 60000);
    return () => { cleanup(); clearInterval(poll); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus); window.removeEventListener('online', onFocus); };
  }, [userId, reload, acceptWalletBalance]);

  // Header balance follows match / profile refreshes
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } void reload(); }, [profileVersion, reload]);

  // Refetch exactly when a claim becomes eligible
  useEffect(() => {
    if (!state) return;
    const times = [state.hourly.next_at, state.daily.next_at].filter(Boolean).map((t) => new Date(t as string).getTime() - (Date.now() + offset));
    const soon = times.filter((t) => t > 0 && t < 2 ** 30);
    if (!soon.length) return;
    const id = window.setTimeout(() => void reload(), Math.min(...soon) + 800);
    return () => clearTimeout(id);
  }, [state, offset, reload]);

  const value: Ctx = { state, walletBalance, loading, error, offset, busy, recovering,
    lastOpening: lastOpenings.at(-1) ?? null, setLastOpening: (o) => setLastOpenings(o ? [o] : []),
    lastOpenings, openingMode, dismissOpenings: () => setLastOpenings([]),
    openingProgress, openingError, canRecoverOpening, resumeCrateBatch, recoverCrateBatch,
    refreshCollectionAfterCrateReveal,
    reload, run: (a, options) => run(a, options) };
  return <EconomyContext.Provider value={value}>{children}</EconomyContext.Provider>;
}

export function useEconomy() {
  const ctx = useContext(EconomyContext);
  if (!ctx) throw new Error('useEconomy must be used inside EconomyProvider');
  return ctx;
}
export function useServerNow(offset: number, every = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), every); return () => clearInterval(id); }, [every]);
  return now + offset;
}
export function formatCountdown(ms: number) {
  if (ms <= 0) return 'now';
  const s = Math.ceil(ms / 1000); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m ${String(sec).padStart(2, '0')}s` : `${m}m ${String(sec).padStart(2, '0')}s`;
}
/** Coin events attached to a given match or room id (server-issued receipts only). */
export function coinsForMatch(state: EconomyState | null, ids: (string | null | undefined)[]) {
  const set = new Set(ids.filter(Boolean) as string[]);
  if (!state || !set.size) return null;
  const evs = state.events.filter((e) => (e.kind === 'match' || e.kind === 'level' || e.kind === 'multiplayer_bonus') && Object.values(e.details || {}).some((v) => typeof v === 'string' && set.has(v)));
  return evs.length ? { total: evs.reduce((n, e) => n + e.amount, 0), events: evs } : null;
}
