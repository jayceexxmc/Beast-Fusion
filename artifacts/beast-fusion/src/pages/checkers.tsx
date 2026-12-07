import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useSoundEvents, useGameVictory, useGameDefeat } from '@/components/game-audio';
import { checkersSoundEvents } from '@/lib/game-sound-events';
import { Link } from 'wouter';
import { playerErrorMessage } from '@/lib/player-message';
import { ArrowLeft, Crown, Flag, RefreshCw, Sparkles, Swords, Undo2 } from 'lucide-react';
import { useEconomy } from '@/components/economy-provider';
import { CompletionBonus } from '@/components/completion-bonus';
import { MinigameTreasureBonus } from '@/components/minigame-treasure-bonus';
import { MinigameWinCardReward } from '@/components/minigame-win-card-reward';
import { CoinTally } from '@/components/coin-tally';
import { GameFullscreen } from '@/components/game-fullscreen';
import { MinigameWeeklyLink } from '@/components/minigame-weekly-link';
import {
  checkersOfflineComplete, checkersStart, checkersState,
  type CheckersColor, type CheckersDifficulty, type CheckersMove, type CheckersState,
} from '../lib/checkers-db';
import { advanceOfflineCheckers, applyOfflineCheckersMove } from '../lib/offline-checkers-engine';
import { requireDb } from '../lib/beast-db';
import {
  listOfflineSessions, listPendingOfflineCompletions, markOfflineCompletionSynced, queueOfflineCompletion,
  removeSyncedOfflineCompletion, saveOfflineSession, type OfflineCompletion, type OfflineSession,
} from '../lib/offline-minigame-store';
import './checkers.css';
import { beastdokuBiomeFor } from '@/lib/beastdoku-biomes';
import { GAME_BIOME_ART } from '@/lib/game-biome-art';
import { GameBiomeBackdrop } from '@/components/game-biome-backdrop';

type Props = { refresh: () => void | Promise<void>; notify: (message: string, tone?: 'error' | 'success') => void };
type Busy = '' | 'start' | 'move' | 'resign';
type Pending = { kind: 'start' | 'move' | 'resign'; key: string; id: string; path?: number[] };
type CheckersOfflineResult = { game_id: string; moves: NonNullable<CheckersState['game']>['position']['moves']; resign: boolean };

const DIFFS: CheckersDifficulty[] = ['easy', 'normal', 'hard'];
const LABEL: Record<CheckersDifficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const OUTCOME: Record<string, string> = { win: 'You won the board.', loss: 'The bot won.', draw: 'Drawn game.', resigned: 'You resigned.', playing: 'In play' };
const FILES = 'abcdefgh';
const DIFF_KEY = 'beast:checkers:difficulty';
const OFFLINE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

async function signedInUserId(): Promise<string | null> {
  const { data, error } = await requireDb().auth.getSession();
  return error || !data.session ? null : data.session.user.id;
}

function checkersOfflineSession(state: CheckersState, userId: string): OfflineSession<{ gameId: string }, CheckersState> | null {
  const game = state.game;
  if (!game) return null;
  const now = new Date().toISOString();
  return {
    id: game.id, userId, game: 'checkers', mode: game.difficulty, payload: { gameId: game.id }, state,
    status: game.finished_at ? 'completed' : 'active',
    createdAt: now, expiresAt: new Date(Date.now() + OFFLINE_TTL_MS).toISOString(),
  };
}

async function syncCheckersOfflineOutbox(userId: string): Promise<CheckersState[]> {
  const pending = await listPendingOfflineCompletions<CheckersOfflineResult>(userId);
  const synced: CheckersState[] = [];
  for (const completion of pending.filter((item) => item.game === 'checkers')) {
    const result = completion.result;
    const state = await checkersOfflineComplete(result.game_id, result.moves, result.resign, completion.id);
    await markOfflineCompletionSynced(userId, completion.id, completion.sessionId, state.game?.receipt ?? null);
    await removeSyncedOfflineCompletion(userId, completion.id);
    synced.push(state);
  }
  return synced;
}
const rid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const sqName = (i: number) => `${FILES[i % 8]}${8 - Math.floor(i / 8)}`;
const isNetwork = (e: unknown) => e instanceof Error && /could not reach/i.test(e.message);
const pieceColor = (v: number): CheckersColor | null => (v === 1 || v === 3 ? 'r' : v === 2 || v === 4 ? 'b' : null);
const pieceName = (v: number) => (v === 0 ? 'empty' : `${pieceColor(v) === 'r' ? 'red' : 'black'} ${v > 2 ? 'king' : 'man'}`);
const startsWith = (path: number[], prefix: number[]) => prefix.length <= path.length && prefix.every((v, i) => path[i] === v);
const same = (a: number[], b: number[]) => a.length === b.length && startsWith(a, b);

function Disc({ v, ghost }: { v: number; ghost?: boolean }) {
  const c = pieceColor(v);
  return <span className={`ckr-disc ${c === 'r' ? 'red' : 'blk'} ${ghost ? 'ghost' : ''}`} aria-hidden>
    <span className="ckr-ridge" />
    {v > 2 && <Crown className="ckr-crown" strokeWidth={2.4} />}
  </span>;
}

export function CheckersPage({ refresh, notify }: Props) {
  const economy = useEconomy();
  const reloadEconomy = useRef(economy.reload); reloadEconomy.current = economy.reload;
  const refreshRef = useRef(refresh); refreshRef.current = refresh;
  const notifyRef = useRef(notify); notifyRef.current = notify;

  const [st, setSt] = useState<CheckersState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState('');
  const [actErr, setActErr] = useState('');
  const [busy, setBusy] = useState<Busy>('');
  const [diff, setDiff] = useState<CheckersDifficulty>(() => {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(DIFF_KEY) : null;
    return v === 'easy' || v === 'hard' || v === 'normal' ? v : 'normal';
  });
  const [color, setColor] = useState<CheckersColor>('r');
  const [sel, setSel] = useState<number[]>([]);
  const [sentPath, setSentPath] = useState<number[] | null>(null);
  const [sentBoard, setSentBoard] = useState<number[] | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);

  const busyRef = useRef(false);
  const pendingRef = useRef<Pending | null>(null);
  const rewarded = useRef<Set<string>>(new Set());

  useEffect(() => { try { localStorage.setItem(DIFF_KEY, diff); } catch { /* storage off */ } }, [diff]);

  const setPend = (p: Pending | null) => { pendingRef.current = p; setPending(p); };
  const reqId = (kind: Pending['kind'], key: string, path?: number[]) => {
    const p = pendingRef.current;
    if (p && p.key === key) return p.id;
    const n = { kind, key, id: rid(), path }; setPend(n); return n.id;
  };

  const latestGame = useRef<CheckersState['game']>(null);
  const adopt = useCallback((s: CheckersState, fresh = false) => {
    const last = latestGame.current, incoming = s.game;
    if (last && incoming && (incoming.number < last.number || (incoming.id === last.id && incoming.version < last.version))) return;
    latestGame.current = incoming;
    setSt(s);
    const g = s.game;
    if (!g) return;
    setDiff(g.difficulty); setColor(g.color);
    void signedInUserId().then((userId) => {
      if (!userId) return;
      const session = checkersOfflineSession(s, userId);
      if (session) void saveOfflineSession(session).catch(() => undefined);
    }).catch(() => undefined);
    if (g.finished_at && g.receipt) {
      if (fresh && !rewarded.current.has(g.id)) {
        const r = g.receipt;
        notifyRef.current(`Game over. +${r.account_xp} XP and +${r.coins} coins${r.level_after > r.level_before ? `. Account level ${r.level_after}!` : '.'}`, 'success');
        void refreshRef.current(); void reloadEconomy.current();
      }
      rewarded.current.add(g.id);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setLoadErr('');
    try {
      const userId = await signedInUserId();
      if (navigator.onLine && userId) await syncCheckersOfflineOutbox(userId).catch(() => []);
      const online = await checkersState();
      const local = userId && online.game
        ? (await listOfflineSessions<{ gameId: string }, CheckersState>(userId, 'checkers'))
          .find((session) => session.id === online.game?.id)?.state
        : undefined;
      const localIsAhead = !!local?.game && !!online.game && local.game.id === online.game.id && (
        local.game.position.moves.length > online.game.position.moves.length ||
        (!!local.game.finished_at && !online.game.finished_at)
      );
      adopt(localIsAhead ? local! : online);
      setActErr('');
    } catch (e) {
      try {
        const userId = await signedInUserId();
        const local = userId
          ? (await listOfflineSessions<{ gameId: string }, CheckersState>(userId, 'checkers'))
            .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0]?.state
          : undefined;
        if (!local?.game) throw e;
        adopt(local);
        setLoadErr('');
        setActErr('Offline game restored from this device. Its result will be added to your account when you reconnect.');
      } catch (fallbackError) {
        setLoadErr(playerErrorMessage(fallbackError, 'Could not load Checkers.'));
      }
    }
    finally { setLoading(false); }
  }, [adopt]);
  useEffect(() => { void load(); }, [load]);

  const reconnectSync = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const userId = await signedInUserId();
      if (!userId) return;
      const synced = await syncCheckersOfflineOutbox(userId);
      const latest = synced.at(-1);
      if (latest) {
        adopt(latest, true);
        void refreshRef.current();
        void reloadEconomy.current();
      }
    } catch { /* Pending completions stay in the local outbox for the next retry. */ }
  }, [adopt]);
  useEffect(() => {
    window.addEventListener('online', reconnectSync);
    return () => window.removeEventListener('online', reconnectSync);
  }, [reconnectSync]);

  const game = st?.game ?? null;
  const pos = game?.position ?? null;
  useSoundEvents(game?.id ? `checkers:${game.id}` : undefined, pos?.moves, checkersSoundEvents);
  useGameVictory(game?.id ? `checkers:${game.id}` : undefined, pos?.outcome === 'win', pos?.outcome === 'playing');
  useGameDefeat(game?.id ? `checkers:${game.id}` : undefined, pos?.outcome === 'loss' || pos?.outcome === 'resigned', pos?.outcome === 'playing');
  const active = !!game && !game.finished_at && pos?.outcome === 'playing';
  const human = game?.color ?? color;
  const myTurn = active && pos?.turn === human;
  const canAct = myTurn && !busy && !pending;

  const legal = useMemo<CheckersMove[]>(() => (canAct && pos ? pos.legal_moves : []), [canAct, pos]);
  const starts = useMemo(() => new Set(legal.map((m) => m.path[0])), [legal]);
  const live = useMemo(() => (sel.length ? legal.filter((m) => startsWith(m.path, sel)) : []), [legal, sel]);
  const nextSteps = useMemo(() => new Set(live.map((m) => m.path[sel.length]).filter((v) => v !== undefined)), [live, sel.length]);
  const mustJump = legal.some((m) => m.captures.length > 0);
  const pendingCaptures = useMemo(() => {
    const out = new Set<number>();
    for (const m of live) m.captures.slice(0, Math.max(0, sel.length - 1)).forEach((c) => out.add(c));
    return out;
  }, [live, sel.length]);

  const recent = useMemo(() => {
    const ms = pos?.moves ?? [];
    const tail = ms.slice(-2);
    const path = new Map<number, CheckersColor>(), caps = new Set<number>();
    for (const m of tail) { m.path.forEach((p) => path.set(p, m.color)); m.captures.forEach((c) => caps.add(c)); }
    return { path, caps, tail };
  }, [pos]);

  const fail = useCallback(async (e: unknown, fallback: string) => {
    const msg = playerErrorMessage(e, fallback);
    if (!isNetwork(e)) {
      // Server answered: the request is settled. Reload authoritative state (covers version conflicts).
      setPend(null);
      try { adopt(await checkersState()); } catch { /* keep error visible */ }
    }
    setActErr(msg); notifyRef.current(msg, 'error');
  }, [adopt]);

  const syncOfflineResult = useCallback(async (state: CheckersState, resigned: boolean) => {
    const game = state.game;
    if (!game) return;
    const userId = await signedInUserId();
    if (!userId) throw new Error('Sign in while online before starting a Checkers game.');
    const session = checkersOfflineSession(state, userId);
    if (!session) throw new Error('Could not save the prepared Checkers game on this device.');
    await saveOfflineSession(session);
    const completion: OfflineCompletion<CheckersOfflineResult> = {
      id: rid(), userId, game: 'checkers', sessionId: game.id,
      result: { game_id: game.id, moves: game.position.moves, resign: resigned },
      queuedAt: new Date().toISOString(),
    };
    await queueOfflineCompletion(completion);
    setActErr('Game finished on this device. Its result will be added to your account when you reconnect.');
    if (!navigator.onLine) return;
    try {
      const synced = await syncCheckersOfflineOutbox(userId);
      const latest = synced.at(-1);
      if (latest) {
        adopt(latest, true);
        setActErr('');
        void refreshRef.current();
        void reloadEconomy.current();
      }
    } catch {
      // Keep the completion in IndexedDB and retry after reconnection.
    }
  }, [adopt]);

  const sendMove = useCallback(async (path: number[]) => {
    if (!game || busyRef.current) return;
    busyRef.current = true; setBusy('move'); setSentPath(path);
    // Freeze the human move's preview against its original board. Never
    // reconstruct it from a later board that already includes the bot's move.
    setSentBoard(applyOfflineCheckersMove(game.position.board, { path, captures: [] }));
    setSel([]); setActErr('');
    try {
      if (!st) throw new Error('Could not load the prepared Checkers game.');
      const position = advanceOfflineCheckers(game.position, path, game.difficulty, game.color);
      const next: CheckersState = {
        ...st,
        game: { ...game, position, finished_at: position.outcome === 'playing' ? null : new Date().toISOString(), receipt: null },
      };
      const userId = await signedInUserId();
      const session = userId ? checkersOfflineSession(next, userId) : null;
      if (!session) throw new Error('Could not save this Checkers move on your device.');
      await saveOfflineSession(session);
      // Drop the optimistic display before adopting either player's new board,
      // including while a completed game's reward request is still pending.
      setSentPath(null); setSentBoard(null); setPend(null); adopt(next);
      if (position.outcome !== 'playing') await syncOfflineResult(next, false);
    } catch (e) {
      const message = playerErrorMessage(e, 'Move failed.');
      setActErr(message); notifyRef.current(message, 'error');
    }
    finally { busyRef.current = false; setBusy(''); setSentPath(null); setSentBoard(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, st, adopt, syncOfflineResult]);

  const clickSquare = (i: number) => {
    if (!canAct) return;
    if (sel.length) {
      if (i === sel[sel.length - 1]) { setSel(sel.length > 1 ? sel.slice(0, -1) : []); return; }
      if (nextSteps.has(i)) {
        const next = [...sel, i];
        const full = live.find((m) => same(m.path, next));
        if (full) { void sendMove(full.path); return; }
        setSel(next); return;
      }
    }
    if (starts.has(i)) setSel([i]); else setSel([]);
  };

  const start = async () => {
    if (busyRef.current || active) return;
    busyRef.current = true; setBusy('start'); setActErr('');
    try {
      const res = await checkersStart(diff, color, reqId('start', `start:${diff}:${color}:${game?.id ?? ''}`));
      setPend(null); adopt(res); setSel([]);
      notifyRef.current(`New ${diff} game. You play ${color === 'r' ? 'red' : 'black'}.`, 'success');
    } catch (e) { await fail(e, 'Could not start a game.'); }
    finally { busyRef.current = false; setBusy(''); }
  };

  const resign = async () => {
    if (!game || busyRef.current) return;
    busyRef.current = true; setBusy('resign'); setActErr('');
    try {
      if (!st) throw new Error('Could not load the prepared Checkers game.');
      const next: CheckersState = {
        ...st,
        game: { ...game, position: { ...game.position, outcome: 'resigned', reason: 'You resigned. No rewards are awarded.', legal_moves: [] },
          finished_at: new Date().toISOString(), receipt: null },
      };
      setPend(null); setConfirmResign(false); setSel([]); adopt(next);
      await syncOfflineResult(next, true);
    } catch (e) {
      const message = playerErrorMessage(e, 'Could not resign.');
      setActErr(message); notifyRef.current(message, 'error');
    }
    finally { busyRef.current = false; setBusy(''); }
  };

  const reconnect = () => {
    const p = pendingRef.current;
    if (!p) { void load(); return; }
    if (p.kind === 'move' && p.path) void sendMove(p.path);
    else if (p.kind === 'resign') void resign();
    else void start();
  };

  const order = useMemo(() => { const a = Array.from({ length: 64 }, (_, i) => i); return human === 'b' ? a.reverse() : a; }, [human]);
  const selectedBoard = useMemo(() => pos && sel.length > 1
    ? applyOfflineCheckersMove(pos.board, { path: sel, captures: [] }) : null, [pos, sel]);
  const board = sentBoard ?? selectedBoard ?? pos?.board ?? [];
  const rewards = st?.rewards;
  const receipt = game?.finished_at ? game.receipt : null;
  const thinking = busy === 'move';
  const counts = useMemo(() => {
    let r = 0, b = 0; for (const v of board) { if (pieceColor(v) === 'r') r++; else if (pieceColor(v) === 'b') b++; } return { r, b };
  }, [board]);
  const modeStat = (d: CheckersDifficulty) => st?.stats.modes.find((m) => m.mode === d);
  const biome = beastdokuBiomeFor(game?.id, game?.biome_catalog_version ?? 3);

  return <div className={`page-wrap ckr bdk bdk-biome-${biome.id}`} data-biome={biome.id} data-testid="page-checkers">
    <GameBiomeBackdrop biome={biome} testId="checkers-biome-vista" />
    <Link href="/minigames" className="ckr-back" data-testid="link-checkers-back"><ArrowLeft size={15} />Minigames</Link>
    <MinigameWeeklyLink game="checkers" />
    <header className="ckr-head">
      <div>
        <div className="eyebrow">Solo · American checkers</div>
        <h1>Den <span>Checkers</span></h1>
        <p className="subhead">Thirty-two dark squares and a bot that never forgets a forced jump. The server checks every move and saves your game each turn.</p>
      </div>
      {st && <div className="ckr-recs">
        <dl className="ckr-stats" aria-label="Checkers record">
          <div><dt>Played</dt><dd>{st.stats.played}</dd></div>
          <div><dt>Won</dt><dd>{st.stats.wins}</dd></div>
          <div><dt>Lost</dt><dd>{st.stats.losses}</dd></div>
          <div><dt>Drawn</dt><dd>{st.stats.draws}</dd></div>
        </dl>
        <dl className="ckr-stats small" aria-label="Wins by bot">
          {DIFFS.map((d) => <div key={d}><dt>{d} wins</dt><dd data-testid={`text-checkers-wins-${d}`}>{modeStat(d)?.wins ?? 0}</dd><small>of {modeStat(d)?.played ?? 0}</small></div>)}
        </dl>
      </div>}
    </header>

    {loading && !st && <div className="ckr-layout" aria-busy="true"><div className="ckr-skel" style={{ aspectRatio: '1' }} /><div className="ckr-skel" style={{ height: 300 }} /></div>}
    {loadErr && <div className="notice error ckr-err" role="alert" data-testid="status-checkers-error">{loadErr}
      <button className="btn secondary" onClick={() => void load()} data-testid="button-reconnect-checkers"><RefreshCw size={15} />Reconnect</button></div>}

    {st && <div className="ckr-layout">
      <GameFullscreen game="checkers" title="Checkers" scope="ckr"><section className="ckr-boardcol" aria-label="Checkers board">
        <div className="ckr-bar">
          {game ? <span className="mono">Game {game.number} · {game.difficulty} · you play {human === 'r' ? 'red' : 'black'}</span> : <span>No game in progress</span>}
          {thinking ? <span className="ckr-think" role="status" aria-live="polite" data-testid="status-checkers-thinking">Bot thinking<b><span /><span /><span /></b></span>
            : active && pos ? <span className="ckr-turn" aria-live="polite"><i className={pos.turn} />{myTurn ? (mustJump ? 'Your move · jump required' : 'Your move') : 'Bot to move'}</span>
              : pos ? <span>{OUTCOME[pos.outcome]}</span> : null}
        </div>
        <div className="ckr-frame" data-testid="checkers-board-background" data-biome={biome.id}
          style={{ '--game-biome-image': `url("${GAME_BIOME_ART[biome.id]}")` } as CSSProperties}>
          <div className="ckr-tally" aria-hidden><span><i className="r" />{counts.r}</span><span><i className="b" />{counts.b}</span></div>
          <div className="ckr-board" role="grid" aria-label={`Checkers board, ${human === 'r' ? 'red' : 'black'} at the bottom`} data-testid="board-checkers">
            {order.map((i, k) => {
              const row = Math.floor(i / 8), col = i % 8;
              const dark = (row + col) % 2 === 1;
               const v = board[i] ?? 0;
              const selIdx = sel.indexOf(i);
              const movable = canAct && starts.has(i) && !sel.length;
              const step = nextSteps.has(i);
              const cls = ['ckr-sq', dark ? 'dk' : 'lt', recent.path.has(i) ? `last ${recent.path.get(i)}` : '', recent.caps.has(i) ? 'cap' : '',
                selIdx === 0 ? 'sel' : '', selIdx > 0 ? 'via' : '', movable ? 'mine' : '', step ? 'can' : '', pendingCaptures.has(i) ? 'doomed' : ''].filter(Boolean).join(' ');
              return <button key={i} type="button" role="gridcell" className={cls} data-testid={`checkers-square-${i}`} data-square={i}
                disabled={!dark} aria-selected={selIdx >= 0}
                aria-label={`${sqName(i)}, ${pieceName(v)}${step ? ', legal landing' : ''}${selIdx === 0 ? ', selected' : ''}`}
                onClick={() => clickSquare(i)}>
                {k % 8 === 0 && <span className="ckr-coord r" aria-hidden>{8 - row}</span>}
                {k >= 56 && <span className="ckr-coord f" aria-hidden>{FILES[col]}</span>}
                {selIdx > 0 && <span className="ckr-step" aria-hidden>{selIdx}</span>}
                 {v !== 0 && <Disc v={v} ghost={sentPath?.[sentPath.length - 1] === i || (sel.length > 1 && sel.at(-1) === i)} />}
                {step && <span className="ckr-dot" aria-hidden />}
              </button>;
            })}
          </div>
        </div>
        {!actErr && !loadErr && <div className="ckr-sync">
          <button className="btn secondary" disabled={!!busy || loading} onClick={reconnect} data-testid="button-reconnect-checkers"><RefreshCw size={15} />Refresh saved game</button>
        </div>}
        {sel.length > 1 && <div className="ckr-chain" role="status">
          <span>Chain in progress: {sel.map(sqName).join(' x ')} · keep jumping to a highlighted square.</span>
          <button className="btn ghost" onClick={() => setSel(sel.slice(0, -1))} data-testid="button-undo-checkers-step"><Undo2 size={14} />Step back</button>
        </div>}
        {actErr && <div className="notice error ckr-err" role="alert" data-testid="status-checkers-error">{actErr}
          <button className="btn secondary" disabled={!!busy} onClick={reconnect} data-testid="button-reconnect-checkers"><RefreshCw size={15} />{pending ? `Retry ${pending.kind}` : 'Reconnect'}</button></div>}
        {game && <div className="ckr-log" aria-label="Recent moves">
          {recent.tail.length ? <ol>{recent.tail.map((m, n) => <li key={n}><i className={m.color} /><b>{m.color === human ? 'You' : 'Bot'}</b>
            <span className="mono">{m.path.map(sqName).join(m.captures.length ? ' x ' : ' - ')}</span>{m.captures.length > 0 && <small>{m.captures.length} captured</small>}</li>)}</ol>
            : <p className="ckr-hint">No moves yet. {human === 'r' ? 'Red opens. Your move.' : 'Red opens; waiting on the bot.'}</p>}
          {pos && <p className="ckr-hint mono">{pos.moves.length} plies · {pos.quiet} quiet{pos.quiet ? ` (draw at 40 each)` : ''}</p>}
        </div>}
      </section></GameFullscreen>

      <aside className="ckr-side">
        {game?.finished_at && pos && pos.outcome !== 'resigned' && pos.outcome !== 'playing' && <CompletionBonus source="checkers" id={game.id} refresh={() => void refreshRef.current()} />}
        {game?.finished_at && pos && ['win', 'loss', 'draw'].includes(pos.outcome)
          && <MinigameTreasureBonus game="checkers" id={game.id} refresh={() => void refreshRef.current()} />}
        {game?.finished_at && pos?.outcome === 'win' && <MinigameWinCardReward game="checkers" sourceId={game.id} />}
        {game?.finished_at && pos && <div className="ckr-card ckr-result" role="status">
          <div className="eyebrow"><Sparkles size={13} /> Result{receipt ? ' · rewards banked' : ''}</div>
          <p className="big" data-testid="text-checkers-outcome">{OUTCOME[pos.outcome] ?? 'Finished'}</p>
          {pos.reason && <p>{pos.reason}</p>}
          {receipt && <div data-testid="text-checkers-receipt">
            <strong>+{receipt.account_xp} XP · {receipt.coins > 0 ? <CoinTally value={receipt.coins} receiptKey={`checkers:${game!.id}`} signed /> : `+${receipt.coins}`} coins</strong>
            {receipt.level_after > receipt.level_before ? <p className="ckr-lvl">Level up: account level {receipt.level_before} to {receipt.level_after}</p> : <p>Account level {receipt.level_after}</p>}
          </div>}
        </div>}

        {active && game && <div className="ckr-card">
          <h2>Game in progress</h2>
          <p>Leave anytime; the board waits. To start fresh you must finish or resign this game first.</p>
          {!confirmResign ? <button className="btn secondary" disabled={!!busy} onClick={() => setConfirmResign(true)} data-testid="button-resign-checkers"><Flag size={15} />Resign</button>
            : <div role="alertdialog" aria-label="Confirm resignation" className="ckr-confirm">
              <p>Resign game {game.number}? It counts as a loss and pays {rewards ? `${rewards[game.difficulty].resigned.account_xp} XP and ${rewards[game.difficulty].resigned.coins} coins` : 'nothing'}.</p>
              <div className="ckr-actions">
                <button className="btn danger" disabled={!!busy} onClick={() => void resign()} data-testid="button-confirm-resign-checkers">{busy === 'resign' ? 'Resigning…' : 'Yes, resign'}</button>
                <button className="btn secondary" disabled={!!busy} onClick={() => setConfirmResign(false)} data-testid="button-cancel-resign-checkers">Keep playing</button>
              </div>
            </div>}
        </div>}

        <div className="ckr-card">
          <div className="eyebrow">{game ? 'Next game' : 'New game'}</div>
          <label className="ckr-field"><span>Bot strength</span>
            <select value={diff} disabled={!!busy || active} onChange={(e) => setDiff(e.target.value as CheckersDifficulty)} data-testid="select-checkers-difficulty">
              {DIFFS.map((d) => <option key={d} value={d}>{LABEL[d]}{rewards ? ` · win ${rewards[d].win.account_xp} XP, ${rewards[d].win.coins} coins` : ''}</option>)}
            </select>
          </label>
          <div className="ckr-seg" role="radiogroup" aria-label="Your side">
            {(['r', 'b'] as const).map((c) => <button key={c} type="button" role="radio" aria-checked={color === c} className={color === c ? 'on' : ''} disabled={!!busy || active} onClick={() => setColor(c)} data-testid={`button-checkers-${c === 'r' ? 'red' : 'black'}`}>
              <span className="side"><Disc v={c === 'r' ? 1 : 2} /><b>{c === 'r' ? 'Red' : 'Black'}</b></span>
              <small>{c === 'r' ? 'You move first' : 'Bot opens'}</small>
            </button>)}
          </div>
          <button className="btn" disabled={!!busy || active} onClick={() => void start()} data-testid="button-start-checkers">
            <Swords size={15} />{busy === 'start' ? 'Setting the board…' : active ? 'Finish or resign first' : 'Start game'}
          </button>
          {rewards && <table className="ckr-pay"><thead><tr><th>Payout</th><th>Win</th><th>Draw</th><th>Loss</th><th>Resign</th></tr></thead>
            <tbody>{DIFFS.map((d) => <tr key={d} className={d === diff ? 'on' : ''}><td>{d}</td>
              {(['win', 'draw', 'loss', 'resigned'] as const).map((o) => <td key={o}>{rewards[d][o].account_xp}xp/{rewards[d][o].coins}c</td>)}</tr>)}</tbody></table>}
        </div>

        <details className="ckr-card ckr-rules" open={!game}>
          <summary>American rules, briefly</summary>
          <ul>
            <li>Red moves first, toward the top; black moves toward the bottom. Play is on dark squares only.</li>
            <li><b>Jumps are mandatory.</b> If any capture exists, you must take one; you may pick which.</li>
            <li><b>Complete the chain.</b> Once jumping, keep jumping while you can.</li>
            <li>Men step and capture forward only; no backward capture for men.</li>
            <li><Crown size={12} /> Kings move one square diagonally in any direction and capture both ways.</li>
            <li>Reaching the far row crowns a man and ends the turn, even mid-chain.</li>
            <li>Draws: the same position three times, or 40 moves each without a capture or man move.</li>
          </ul>
          <p className="ckr-hint">Tap a glowing disc, then tap each landing square in order. Multi-jumps submit only when the full chain is chosen. Tap the selected square to step back.</p>
        </details>
      </aside>
    </div>}
  </div>;
}

export default CheckersPage;
