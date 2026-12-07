import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useSoundEvents, useGameVictory, useGameDefeat } from '@/components/game-audio';
import { chessSoundEvents } from '@/lib/game-sound-events';
import { Link } from 'wouter';
import { playerErrorMessage } from '@/lib/player-message';
import { ArrowLeft, Flag, RefreshCw, Sparkles, Swords } from 'lucide-react';
import { useEconomy } from '@/components/economy-provider';
import { ChessPieceSvg, PIECE_NAME } from '@/components/chess-piece';
import {
  chessOfflineComplete, chessStart, chessState, ChessError,
  type ChessCapture, type ChessColor, type ChessDifficulty, type ChessMove, type ChessState,
} from '../lib/chess-db';
import { advanceOfflineChess } from '../lib/offline-chess-engine';
import { requireDb } from '../lib/beast-db';
import {
  listOfflineSessions, listPendingOfflineCompletions, markOfflineCompletionSynced, queueOfflineCompletion,
  removeSyncedOfflineCompletion, saveOfflineSession, type OfflineCompletion, type OfflineSession,
} from '../lib/offline-minigame-store';
import './chess.css';
import { CompletionBonus } from '@/components/completion-bonus';
import { MinigameTreasureBonus } from '@/components/minigame-treasure-bonus';
import { MinigameWinCardReward } from '@/components/minigame-win-card-reward';
import { CoinTally } from '@/components/coin-tally';
import { GameFullscreen } from '@/components/game-fullscreen';
import { MinigameWeeklyLink } from '@/components/minigame-weekly-link';
import { beastdokuBiomeFor } from '@/lib/beastdoku-biomes';
import { GAME_BIOME_ART } from '@/lib/game-biome-art';
import { GameBiomeBackdrop } from '@/components/game-biome-backdrop';

type Notify = (text: string, tone?: 'error' | 'success') => void;
type Props = { refresh: () => void; notify: Notify };
type Busy = '' | 'start' | 'move' | 'resign';
type Promo = 'q' | 'r' | 'b' | 'n';
type ChessOfflineResult = { game_id: string; moves: string[]; resign: boolean };

const FILES = 'abcdefgh';
const rid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

function parseFen(fen: string): Record<string, string> {
  const out: Record<string, string> = {};
  const rows = (fen.split(' ')[0] ?? '').split('/');
  rows.forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) f += Number(ch);
      else { out[`${FILES[f]}${8 - i}`] = ch; f += 1; }
    }
  });
  return out;
}
const colorOf = (p?: string): ChessColor | null => (p ? (p === p.toUpperCase() ? 'w' : 'b') : null);
const sqName = (sq: string, p?: string) => `${sq.toUpperCase()}${p ? `, ${colorOf(p) === 'w' ? 'white' : 'black'} ${PIECE_NAME[p.toLowerCase()]}` : ', empty'}`;

const OUTCOME: Record<string, string> = { win: 'You won.', loss: 'The bot won.', draw: 'Drawn game.', resigned: 'You resigned.' };
const CHESS_NOTATION_KEY = 'beast-fusion.chess.show-notation.v1';
const MATERIAL_VALUE: Record<ChessCapture['piece'], number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const OFFLINE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

async function signedInUserId(): Promise<string | null> {
  const { data, error } = await requireDb().auth.getSession();
  if (error || !data.session) return null;
  return data.session.user.id;
}

function chessOfflineSession(state: ChessState, userId: string): OfflineSession<{ gameId: string }, ChessState> | null {
  const game = state.game;
  if (!game) return null;
  const now = new Date().toISOString();
  return {
    id: game.id, userId, game: 'chess', mode: game.difficulty, payload: { gameId: game.id }, state,
    status: game.finished_at ? 'completed' : 'active',
    createdAt: now, expiresAt: new Date(Date.now() + OFFLINE_TTL_MS).toISOString(),
  };
}

async function syncChessOfflineOutbox(userId: string): Promise<ChessState[]> {
  const pending = await listPendingOfflineCompletions<ChessOfflineResult>(userId);
  const synced: ChessState[] = [];
  for (const completion of pending.filter((item) => item.game === 'chess')) {
    const result = completion.result;
    const state = await chessOfflineComplete(result.game_id, result.moves, result.resign, completion.id);
    await markOfflineCompletionSynced(userId, completion.id, completion.sessionId, state.game?.receipt ?? null);
    await removeSyncedOfflineCompletion(userId, completion.id);
    synced.push(state);
  }
  return synced;
}

function CapturedPieces({ captures, human }: { captures: ChessCapture[]; human: ChessColor }) {
  const bot: ChessColor = human === 'w' ? 'b' : 'w';
  const takenBy = (side: ChessColor) => captures.filter((capture) => capture.by === side);
  const points = (side: ChessColor) => takenBy(side).reduce((sum, capture) => sum + MATERIAL_VALUE[capture.piece], 0);
  const humanTook = takenBy(human), botTook = takenBy(bot);
  const edge = points(human) - points(bot);
  const line = (side: ChessColor, label: string, pieces: ChessCapture[], total: number) => <div className={`chs-capture-line ${side === human ? 'you' : 'bot'}`} key={side}>
    <strong className="chs-capture-label">{label}<small>{pieces.length} taken · {total} material</small></strong>
    <div className="chs-capture-list" role="list" aria-label={`${label}'s captured pieces`} data-testid={`chess-captured-${side}`}>
      {pieces.length ? pieces.map((capture, i) => {
        const victim = side === 'w' ? capture.piece : capture.piece.toUpperCase();
        return <span className="chs-capture-piece" role="listitem" title={PIECE_NAME[capture.piece]} aria-label={PIECE_NAME[capture.piece]} key={`${capture.piece}-${i}`}>
          <ChessPieceSvg code={victim} /><small>{PIECE_NAME[capture.piece]}</small>
        </span>;
      }) : <span className="chs-no-captures">No pieces captured yet</span>}
    </div>
  </div>;
  return <section className="chs-captures" aria-label="Captured pieces and material">
    <div className="chs-capture-heading"><strong>Pieces captured</strong><span data-testid="text-chess-material-edge">
      {edge > 0 ? `Material edge · You +${edge}` : edge < 0 ? `Material edge · Bot +${-edge}` : 'Material even'}
    </span></div>
    {line(human, 'You', humanTook, points(human))}
    {line(bot, 'Den Bot', botTook, points(bot))}
    <small className="chs-capture-note">Material uses standard piece values: pawn 1 · knight/bishop 3 · rook 5 · queen 9.</small>
  </section>;
}

export function ChessPage({ refresh, notify }: Props) {
  const economy = useEconomy();
  const reloadEconomy = useRef(economy.reload); reloadEconomy.current = economy.reload;
  const refreshRef = useRef(refresh); refreshRef.current = refresh;

  const [st, setSt] = useState<ChessState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState('');
  const [actErr, setActErr] = useState('');
  const [busy, setBusy] = useState<Busy>('');
  const [diff, setDiff] = useState<ChessDifficulty>('normal');
  const [color, setColor] = useState<ChessColor>('w');
  const [showNotation, setShowNotation] = useState(() => {
    try { return window.localStorage.getItem(CHESS_NOTATION_KEY) !== 'false'; } catch { return true; }
  });
  const [sel, setSel] = useState<string | null>(null);
  const [focus, setFocus] = useState('e2');
  const [promo, setPromo] = useState<{ from: string; to: string } | null>(null);
  const [pending, setPending] = useState<ChessMove | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [drag, setDrag] = useState<{ from: string; piece: string; x: number; y: number; size: number; moved: boolean; over: string | null } | null>(null);

  const busyRef = useRef(false);
  const reqRef = useRef<{ key: string; id: string } | null>(null);
  const failedMove = useRef<ChessMove | null>(null);
  const rewarded = useRef<Set<string>>(new Set());
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);

  const reqId = (key: string) => {
    if (!reqRef.current || reqRef.current.key !== key) reqRef.current = { key, id: rid() };
    return reqRef.current.id;
  };
  useEffect(() => {
    try { window.localStorage.setItem(CHESS_NOTATION_KEY, String(showNotation)); } catch { /* Leave the optional preference usable when storage is blocked. */ }
  }, [showNotation]);

  const adopt = useCallback((s: ChessState, fresh = false) => {
    setSt(s);
    const g = s.game;
    if (g) {
      setDiff(g.difficulty); setColor(g.color);
      void signedInUserId().then((userId) => {
        if (!userId) return;
        const session = chessOfflineSession(s, userId);
        if (session) void saveOfflineSession(session).catch(() => undefined);
      }).catch(() => undefined);
      if (g.finished_at && g.receipt) {
        if (fresh && !rewarded.current.has(g.id)) {
          const r = g.receipt;
          notify(`Game over. +${r.account_xp} XP and +${r.coins} coins${r.level_after > r.level_before ? `. Account level ${r.level_after}!` : '.'}`, 'success');
          refreshRef.current(); void reloadEconomy.current();
        }
        rewarded.current.add(g.id);
      }
    }
  }, [notify]);

  const load = useCallback(async () => {
    setLoading(true); setLoadErr('');
    try {
      const userId = await signedInUserId();
      if (navigator.onLine && userId) await syncChessOfflineOutbox(userId).catch(() => []);
      const online = await chessState();
      const local = userId && online.game
        ? (await listOfflineSessions<{ gameId: string }, ChessState>(userId, 'chess'))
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
          ? (await listOfflineSessions<{ gameId: string }, ChessState>(userId, 'chess'))
            .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0]?.state
          : undefined;
        if (!local?.game) throw e;
        adopt(local);
        setLoadErr('');
        setActErr('Offline game restored from this device. Its result will be added to your account when you reconnect.');
      } catch (fallbackError) {
        setLoadErr(playerErrorMessage(fallbackError, 'Could not load Chess.'));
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
      const synced = await syncChessOfflineOutbox(userId);
      const latest = synced.at(-1);
      if (latest) {
        adopt(latest, true);
        refreshRef.current();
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
  useSoundEvents(game?.id ? `chess:${game.id}` : undefined, pos?.moves, chessSoundEvents);
  useGameVictory(game?.id ? `chess:${game.id}` : undefined, pos?.outcome === 'win', pos?.outcome === 'playing');
  useGameDefeat(game?.id ? `chess:${game.id}` : undefined, pos?.outcome === 'loss' || pos?.outcome === 'resigned', pos?.outcome === 'playing');
  const active = !!game && !game.finished_at && pos?.outcome === 'playing';
  const myTurn = active && pos?.turn === game?.color;
  const canAct = myTurn && !busy && !promo;

  const board = useMemo(() => {
    const b = pos ? parseFen(pos.fen) : {};
    if (pending && b[pending.from]) {
      const p = b[pending.from]; delete b[pending.from];
      b[pending.to] = pending.promotion ? (colorOf(p) === 'w' ? pending.promotion.toUpperCase() : pending.promotion) : p;
    }
    return b;
  }, [pos, pending]);

  const legalFrom = useMemo(() => {
    const m = new Map<string, ChessMove[]>();
    if (canAct && pos) for (const mv of pos.legal_moves) m.set(mv.from, [...(m.get(mv.from) ?? []), mv]);
    return m;
  }, [pos, canAct]);
  const activeFrom = drag?.from ?? sel;
  const targets = useMemo(() => new Set((activeFrom ? legalFrom.get(activeFrom) ?? [] : []).map((m) => m.to)), [activeFrom, legalFrom]);

  const kingInCheck = useMemo(() => {
    if (!pos?.check) return null;
    const k = pos.turn === 'w' ? 'K' : 'k';
    return Object.keys(board).find((s) => board[s] === k) ?? null;
  }, [pos, board]);

  const orient = (game?.color ?? color) === 'b';
  const ranks = orient ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
  const files = orient ? [...FILES].reverse() : [...FILES];

  const fail = useCallback(async (e: unknown, fallback: string) => {
    const msg = playerErrorMessage(e, fallback);
    if (e instanceof ChessError && e.status && e.status !== 401) {
      reqRef.current = null; failedMove.current = null;
      if (e.status === 409) { try { adopt(await chessState()); } catch { /* keep error */ } }
    }
    setActErr(msg); notify(msg, 'error');
  }, [adopt, notify]);

  const syncOfflineResult = useCallback(async (state: ChessState, resigned: boolean) => {
    const game = state.game;
    if (!game) return;
    const userId = await signedInUserId();
    if (!userId) throw new Error('Sign in while online before starting a Chess game.');
    const session = chessOfflineSession(state, userId);
    if (!session) throw new Error('Could not save the prepared Chess game on this device.');
    await saveOfflineSession(session);
    const completion: OfflineCompletion<ChessOfflineResult> = {
      id: rid(), userId, game: 'chess', sessionId: game.id,
      result: { game_id: game.id, moves: [...game.position.moves], resign: resigned },
      queuedAt: new Date().toISOString(),
    };
    await queueOfflineCompletion(completion);
    setActErr('Game finished on this device. Its result will be added to your account when you reconnect.');
    if (!navigator.onLine) return;
    try {
      const synced = await syncChessOfflineOutbox(userId);
      const latest = synced.at(-1);
      if (latest) {
        adopt(latest, true);
        setActErr('');
        refreshRef.current();
        void reloadEconomy.current();
      }
    } catch {
      // Keep the completion in IndexedDB and retry after reconnection.
    }
  }, [adopt]);

  const sendMove = useCallback(async (mv: ChessMove) => {
    if (!game || busyRef.current) return;
    busyRef.current = true; setBusy('move'); setPending(mv); setSel(null); setActErr('');
    try {
      if (!st) throw new Error('Could not load the prepared Chess game.');
      const position = advanceOfflineChess(game.position, game.difficulty, game.color, mv);
      const next: ChessState = {
        ...st,
        game: { ...game, position, finished_at: position.outcome === 'playing' ? null : new Date().toISOString(), receipt: null },
      };
      const userId = await signedInUserId();
      const session = userId ? chessOfflineSession(next, userId) : null;
      if (!session) throw new Error('Could not save this Chess move on your device.');
      await saveOfflineSession(session);
      adopt(next);
      reqRef.current = null; failedMove.current = null;
      if (position.outcome !== 'playing') await syncOfflineResult(next, false);
    } catch (e) {
      failedMove.current = mv;
      setActErr(playerErrorMessage(e, 'Move failed.'));
      notify(playerErrorMessage(e, 'Move failed.'), 'error');
    } finally { busyRef.current = false; setBusy(''); setPending(null); }
  }, [game, st, adopt, notify, syncOfflineResult]);

  const tryMove = useCallback((from: string, to: string) => {
    const opts = (legalFrom.get(from) ?? []).filter((m) => m.to === to);
    if (!opts.length) return false;
    if (opts.some((m) => m.promotion)) { setPromo({ from, to }); setSel(null); return true; }
    void sendMove({ from, to });
    return true;
  }, [legalFrom, sendMove]);

  const clickSquare = (sq: string) => {
    setFocus(sq);
    if (!canAct) return;
    if (sel && sel !== sq && tryMove(sel, sq)) return;
    if (legalFrom.has(sq) && sel !== sq) setSel(sq); else setSel(null);
  };

  // Pointer drag (mouse + touch + pen)
  const squareAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-square]');
    return el?.dataset.square ?? null;
  };
  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>, sq: string) => {
    if (!canAct || !legalFrom.has(sq) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStart.current = { x: e.clientX, y: e.clientY };
    const size = e.currentTarget.getBoundingClientRect().width;
    setDrag({ from: sq, piece: board[sq], x: e.clientX, y: e.clientY, size, moved: false, over: sq });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag || !dragStart.current) return;
    e.preventDefault();
    const moved = drag.moved || Math.hypot(e.clientX - dragStart.current.x, e.clientY - dragStart.current.y) > 6;
    if (ghostRef.current) ghostRef.current.style.transform = `translate(${e.clientX - drag.size / 2}px, ${e.clientY - drag.size / 2}px)`;
    const over = squareAt(e.clientX, e.clientY);
    if (moved !== drag.moved || over !== drag.over) setDrag({ ...drag, moved, over, x: e.clientX, y: e.clientY });
  };
  const endDrag = (e: React.PointerEvent, cancel = false) => {
    if (!drag) return;
    const d = drag; setDrag(null); dragStart.current = null;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* released */ }
    if (cancel) return;
    if (!d.moved) { clickSquare(d.from); return; }
    const to = squareAt(e.clientX, e.clientY);
    if (to && to !== d.from && tryMove(d.from, to)) return;
    setSel(d.from);
  };

  const onKey = (e: React.KeyboardEvent, sq: string) => {
    const fi = files.indexOf(sq[0]), ri = ranks.indexOf(Number(sq[1]));
    const go = (dr: number, df: number) => {
      e.preventDefault();
      const n = `${files[Math.min(7, Math.max(0, fi + df))]}${ranks[Math.min(7, Math.max(0, ri + dr))]}`;
      setFocus(n); document.querySelector<HTMLButtonElement>(`[data-testid="chess-square-${n}"]`)?.focus();
    };
    if (e.key === 'ArrowUp') go(-1, 0);
    else if (e.key === 'ArrowDown') go(1, 0);
    else if (e.key === 'ArrowLeft') go(0, -1);
    else if (e.key === 'ArrowRight') go(0, 1);
    else if (e.key === 'Escape') { setSel(null); }
  };

  const start = async () => {
    if (busyRef.current || active) return;
    busyRef.current = true; setBusy('start'); setActErr('');
    try {
      const res = await chessStart(diff, color, reqId(`start:${diff}:${color}:${game?.id ?? ''}`));
      reqRef.current = null; adopt(res); setSel(null);
      notify(`New ${diff} game. You play ${color === 'w' ? 'white' : 'black'}.`, 'success');
    } catch (e) { await fail(e, 'Could not start a game.'); }
    finally { busyRef.current = false; setBusy(''); }
  };

  const resign = async () => {
    if (!game || busyRef.current) return;
    busyRef.current = true; setBusy('resign'); setActErr('');
    try {
      if (!st) throw new Error('Could not load the prepared Chess game.');
      const position = advanceOfflineChess(game.position, game.difficulty, game.color, undefined, true);
      const next: ChessState = {
        ...st,
        game: { ...game, position, finished_at: new Date().toISOString(), receipt: null },
      };
      setConfirmResign(false); setSel(null); adopt(next);
      await syncOfflineResult(next, true);
    } catch (e) {
      const message = playerErrorMessage(e, 'Could not resign.');
      setActErr(message); notify(message, 'error');
    }
    finally { busyRef.current = false; setBusy(''); }
  };

  const retry = () => {
    const mv = failedMove.current;
    if (mv && game && reqRef.current?.key.startsWith('move:')) void sendMove(mv);
    else void load();
  };

  const history = useMemo(() => {
    const m = pos?.moves ?? [];
    const rows: { n: number; w?: string; b?: string }[] = [];
    for (let i = 0; i < m.length; i += 2) rows.push({ n: i / 2 + 1, w: m[i], b: m[i + 1] });
    return rows;
  }, [pos]);
  const histRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { histRef.current?.scrollTo({ top: histRef.current.scrollHeight }); }, [history.length, showNotation]);

  const rewards = st?.rewards;
  const receipt = game?.finished_at ? game.receipt : null;
  const lastFrom = pos?.last_move?.from, lastTo = pos?.last_move?.to;
  const thinking = busy === 'move';
  const human = game?.color ?? color;
  const biome = beastdokuBiomeFor(game?.id, game?.biome_catalog_version ?? 3);

  return <div className={`page-wrap chs bdk bdk-biome-${biome.id}`} data-biome={biome.id} data-testid="page-chess">
    <GameBiomeBackdrop biome={biome} testId="chess-biome-vista" />
    <Link href="/minigames" className="chs-back" data-testid="link-chess-back"><ArrowLeft size={15} />Minigames</Link>
    <MinigameWeeklyLink game="chess" />
    <header className="chs-head">
      <div>
        <div className="eyebrow">Solo · versus the den bot</div>
        <h1>Den <span>Chess</span></h1>
        <p className="subhead">Sixty-four squares, three bots: Easy, Normal and Hard. Every move is checked and answered by the server, and your game is saved after each turn.</p>
      </div>
      {st && <div className="chs-recs"><dl className="chs-stats" aria-label="Chess record">
        <div><dt>Played</dt><dd>{st.stats.completed}</dd></div>
        <div><dt>Won</dt><dd>{st.stats.wins}</dd></div>
        <div><dt>Lost</dt><dd>{st.stats.losses}</dd></div>
        <div><dt>Drawn</dt><dd>{st.stats.draws}</dd></div>
      </dl>
      <dl className="chs-stats chs-bydiff" aria-label="Wins by bot">
        {(['easy', 'normal', 'hard'] as const).map((d) => { const r = st.stats.by_difficulty?.[d]; return <div key={d}><dt>{d} wins</dt>
          <dd data-testid={`text-chess-wins-${d}`}>{r?.wins ?? 0}</dd><small>of {r?.played ?? 0}</small></div>; })}
      </dl></div>}
    </header>

    {loading && !st && <div className="chs-layout" aria-busy="true"><div className="chs-skel" style={{ aspectRatio: '1' }} /><div className="chs-skel" style={{ height: 280 }} /></div>}
    {loadErr && <div className="notice error chs-err" role="alert" data-testid="status-chess-error">{loadErr}
      <button className="btn secondary" onClick={() => void load()} data-testid="button-chess-retry"><RefreshCw size={15} />Reconnect</button></div>}

    {st && <div className="chs-layout">
      <GameFullscreen game="chess" title="Chess" scope="chs"><section className="chs-boardcol" aria-label="Chess board">
        <div className="chs-bar">
          {game ? <span className="mono">Game {game.number} · {game.difficulty} · you play {human === 'w' ? 'white' : 'black'}</span> : <span>No game in progress</span>}
          {thinking ? <span className="chs-think" role="status" aria-live="polite" data-testid="status-chess-thinking">Bot thinking<b><span /><span /><span /></b></span>
            : active && pos ? <span className="chs-turn" aria-live="polite"><i className={pos.turn} />{myTurn ? 'Your move' : 'Bot to move'}{pos.check ? ' · check' : ''}</span>
              : pos ? <span>{OUTCOME[pos.outcome] ?? 'Finished'}</span> : null}
        </div>
        <div className="chs-frame" data-testid="chess-board-background" data-biome={biome.id}
          style={{ '--game-biome-image': `url("${GAME_BIOME_ART[biome.id]}")` } as CSSProperties}>
          <div className={`chs-board ${drag ? 'dragging' : ''}`} role="grid" aria-label={`Chess board, ${human === 'w' ? 'white' : 'black'} at the bottom`}
            onPointerMove={onPointerMove}>
            {ranks.map((r, ri) => <div key={r} role="row" style={{ display: 'contents' }}>
              {files.map((f, fi) => {
                const sq = `${f}${r}`; const p = board[sq];
                const dark = (FILES.indexOf(f) + r) % 2 === 0;
                const mine = canAct && legalFrom.has(sq);
                const tgt = targets.has(sq);
                const cls = ['chs-sq', dark ? 'dk' : '', sq === lastFrom || sq === lastTo ? 'last' : '', activeFrom === sq ? 'sel' : '', kingInCheck === sq ? 'chk' : '', mine ? 'mine' : '', tgt ? 'can' : '', drag?.moved && drag.over === sq && tgt ? 'hover' : ''].filter(Boolean).join(' ');
                return <button key={sq} type="button" role="gridcell" className={cls} data-square={sq} data-testid={`chess-square-${sq}`}
                  tabIndex={focus === sq ? 0 : -1}
                  aria-label={`${sqName(sq, p)}${tgt ? ', legal target' : ''}${activeFrom === sq ? ', selected' : ''}`}
                  aria-selected={activeFrom === sq}
                  onClick={(e) => { if (e.detail === 0) clickSquare(sq); }}
                  onPointerDown={(e) => onPointerDown(e, sq)}
                  onPointerUp={(e) => { if (drag) endDrag(e); else if (e.pointerType !== 'mouse' || e.button === 0) clickSquare(sq); }}
                  onPointerCancel={(e) => endDrag(e, true)}
                  onKeyDown={(e) => onKey(e, sq)} onFocus={() => setFocus(sq)}>
                  {showNotation && fi === 0 && <span className="chs-coord r" aria-hidden>{r}</span>}
                  {showNotation && ri === 7 && <span className="chs-coord f" aria-hidden>{f}</span>}
                  {p && <span className={`chs-pc ${drag?.moved && drag.from === sq ? 'ghosted' : ''} ${pending?.to === sq ? 'pending' : ''}`} data-testid={`chess-piece-${sq}`}><ChessPieceSvg code={p} /></span>}
                  {tgt && (p ? <span className="chs-ring" /> : <span className="chs-dot" />)}
                </button>;
              })}
            </div>)}
          </div>
          {promo && <div className="chs-overlay">
            <div className="chs-promo" role="dialog" aria-modal="true" aria-label="Choose promotion piece">
              <h3>Promote your pawn</h3>
              <div className="chs-promo-row">
                {(['q', 'r', 'b', 'n'] as Promo[]).map((k, i) => <button key={k} type="button" autoFocus={i === 0} data-testid={`button-chess-promotion-${k}`}
                  aria-label={`Promote to ${PIECE_NAME[k]}`} onClick={() => { const m = promo; setPromo(null); void sendMove({ ...m, promotion: k }); }}>
                  <ChessPieceSvg code={human === 'w' ? k.toUpperCase() : k} /><small>{PIECE_NAME[k]}</small>
                </button>)}
              </div>
              <button className="btn ghost" onClick={() => setPromo(null)} data-testid="button-chess-promotion-cancel"><ArrowLeft size={15} />Back</button>
            </div>
          </div>}
        </div>
        {game && pos && <CapturedPieces captures={pos.captures ?? []} human={human} />}
        <div className="chs-notation-pref">
          <label><input type="checkbox" checked={showNotation} onChange={(e) => setShowNotation(e.target.checked)} data-testid="toggle-chess-notation" />
            <span>Show chess notation</span></label>
          <small>Board coordinates and move list · remembered on this device</small>
        </div>
        {actErr && <div className="notice error chs-err" role="alert" data-testid="status-chess-error">{actErr}
          <button className="btn secondary" disabled={!!busy} onClick={retry} data-testid="button-chess-retry-action"><RefreshCw size={15} />{failedMove.current ? 'Retry move' : 'Reconnect'}</button></div>}
        {game && showNotation && <div className="chs-hist" ref={histRef} aria-label="Move history" data-testid="chess-move-history">
          {history.length ? <ol>{history.map((h, i) => <li key={h.n}><em>{h.n}.</em>
            <span className={i === history.length - 1 && !h.b ? 'latest' : ''}>{h.w}</span>
            <span className={i === history.length - 1 && h.b ? 'latest' : ''}>{h.b ?? ''}</span></li>)}</ol>
            : <p className="chs-hint">No moves yet.{human === 'w' ? ' White opens. Your move.' : ' Waiting on the bot opening.'}</p>}
        </div>}
      </section></GameFullscreen>

      <aside className="chs-side">
        {game?.finished_at && game.position.outcome !== 'resigned' && <CompletionBonus source="chess" id={game.id} refresh={refresh} />}
        {game?.finished_at && ['win', 'loss', 'draw'].includes(game.position.outcome)
          && <MinigameTreasureBonus game="chess" id={game.id} refresh={refresh} />}
        {game?.finished_at && game.position.outcome === 'win' && <MinigameWinCardReward game="chess" sourceId={game.id} />}
        {receipt && pos && <div className="chs-card chs-result" role="status" data-testid="status-chess-rewards">
          <div className="eyebrow"><Sparkles size={13} /> Result · rewards banked</div>
          <p className="big">{OUTCOME[pos.outcome] ?? 'Finished'}</p>
          {pos.reason && <p>{pos.reason}</p>}
          <strong>+{receipt.account_xp} XP · {receipt.coins > 0 ? <CoinTally value={receipt.coins} receiptKey={`chess:${game!.id}`} signed /> : `+${receipt.coins}`} coins</strong>
          {receipt.level_after > receipt.level_before ? <p className="chs-lvl">Account level {receipt.level_before} to {receipt.level_after}</p> : <p>Account level {receipt.level_after}</p>}
        </div>}

        {active && game && <div className="chs-card">
          <h2>Game in progress</h2>
          <p>Leave anytime; the board waits for you. To start fresh you must resign this game first.</p>
          {!confirmResign ? <button className="btn secondary" disabled={!!busy} onClick={() => setConfirmResign(true)} data-testid="button-chess-resign"><Flag size={15} />Resign</button>
            : <div role="alertdialog" aria-label="Confirm resignation" style={{ display: 'grid', gap: 10 }}>
              <p>Resign game {game.number}? It counts as a loss{rewards ? ` and pays ${rewards[game.difficulty].resigned.account_xp} XP, ${rewards[game.difficulty].resigned.coins} coins` : ''}.</p>
              <div className="chs-actions">
                <button className="btn danger" disabled={!!busy} onClick={() => void resign()} data-testid="button-chess-confirm-resign">{busy === 'resign' ? 'Resigning…' : 'Yes, resign'}</button>
                <button className="btn secondary" disabled={!!busy} onClick={() => setConfirmResign(false)} data-testid="button-chess-cancel-resign">Keep playing</button>
              </div>
            </div>}
        </div>}

        <div className="chs-card">
          <div className="eyebrow">{game ? 'Next game' : 'New game'}</div>
          <div className="chs-seg three" role="radiogroup" aria-label="Bot strength">
            {(['easy', 'normal', 'hard'] as const).map((d) => <button key={d} type="button" role="radio" aria-checked={diff === d} className={diff === d ? 'on' : ''} disabled={!!busy || active} onClick={() => setDiff(d)} data-testid={`button-chess-${d}`}>
              <b>{d === 'easy' ? 'Easy' : d === 'normal' ? 'Normal' : 'Hard'}</b>
              {rewards && <small>Win {rewards[d].win.account_xp} XP · {rewards[d].win.coins} coins</small>}
            </button>)}
          </div>
          <div className="chs-seg" role="radiogroup" aria-label="Your side">
            {(['w', 'b'] as const).map((c) => <button key={c} type="button" role="radio" aria-checked={color === c} className={color === c ? 'on' : ''} disabled={!!busy || active} onClick={() => setColor(c)} data-testid={`button-chess-${c === 'w' ? 'white' : 'black'}`}>
              <span className="side"><ChessPieceSvg code={c === 'w' ? 'K' : 'k'} /><b>{c === 'w' ? 'White' : 'Black'}</b></span>
              <small>{c === 'w' ? 'You move first' : 'Bot opens'}</small>
            </button>)}
          </div>
          <button className="btn" disabled={!!busy || active} onClick={() => void start()} data-testid="button-chess-start">
            <Swords size={15} />{busy === 'start' ? 'Setting the board…' : active ? 'Resign to start anew' : 'Start game'}
          </button>
          {rewards && <table className="chs-pay"><thead><tr><th>Payout</th><th>Win</th><th>Draw</th><th>Loss</th><th>Resign</th></tr></thead>
            <tbody>{(['easy', 'normal', 'hard'] as const).map((d) => <tr key={d}><td>{d}</td>
              {(['win', 'draw', 'loss', 'resigned'] as const).map((o) => <td key={o}>{rewards[d][o].coins}c/{rewards[d][o].account_xp}xp</td>)}</tr>)}</tbody></table>}
        </div>
        <p className="chs-hint">Drag a piece, or tap it then tap a highlighted square. Keyboard: arrows move focus, Enter selects and moves, Escape clears.</p>
      </aside>
    </div>}

    {drag?.moved && <div className="chs-drag" ref={ghostRef} style={{ width: drag.size, height: drag.size, transform: `translate(${drag.x - drag.size / 2}px, ${drag.y - drag.size / 2}px)` }}>
      <ChessPieceSvg code={drag.piece} />
    </div>}
  </div>;
}

export default ChessPage;
