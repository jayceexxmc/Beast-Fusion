import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useGameVictory } from '@/components/game-audio';
import { Link, useLocation } from 'wouter';
import { useEconomy } from '@/components/economy-provider';
import { playerErrorMessage } from '@/lib/player-message';
import { ArrowLeft, Check, Eraser, Lightbulb, PencilLine, RefreshCw, Sparkles } from 'lucide-react';
import {
  beastdokuComplete, beastdokuHint, beastdokuSave, beastdokuStart, beastdokuState, BeastdokuError,
  type BeastdokuDifficulty, type BeastdokuReceipt, type BeastdokuState,
} from '../lib/beastdoku-db';
import { beastdokuVariantProgress } from '@/lib/beastdoku-variant-progress';
import { supabase } from '@/lib/beast-db';
import {
  listPendingOfflineCompletions,
  listOfflineSessions,
  markOfflineCompletionSynced,
  queueOfflineCompletion,
  removeSyncedOfflineCompletion,
  saveOfflineSession,
  type OfflineCompletion,
  type OfflineSession,
} from '@/lib/offline-minigame-store';
import './beastdoku.css';
import { beastdokuBiomeFor } from '@/lib/beastdoku-biomes';
import { GAME_BIOME_ART as BIOME_ART } from '@/lib/game-biome-art';
import { CompletionBonus } from '@/components/completion-bonus';
import { MinigameTreasureBonus } from '@/components/minigame-treasure-bonus';
import { MinigameWinCardReward } from '@/components/minigame-win-card-reward';
import { CoinTally } from '@/components/coin-tally';
import { GameFullscreen } from '@/components/game-fullscreen';
import { MinigameWeeklyLink } from '@/components/minigame-weekly-link';
import { VariantAwardPreview } from '@/components/variant-award-preview';

type Notify = (text: string, tone?: 'error' | 'success') => void;
type Props = { refresh: () => void; notify: Notify };
type SaveStatus = 'saved' | 'pending' | 'saving' | 'error' | 'conflict';
type CellNotes = Record<number, number[]>;

const rid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const notesKey = (puzzleId: string) => `beastdoku-notes:${puzzleId}`;
type BeastdokuLocalState = { board: number[] };
type BeastdokuOfflineResult = { puzzle_id: string; version: number; board: number[] };

async function signedInUserId(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

function levelUpCoinBonus(receipt: { level_before: number; level_after: number }): number {
  // The server awards the configured 100-coin level bonus once for each level gained.
  return Math.max(0, receipt.level_after - receipt.level_before) * 100;
}

function BeastdokuVariantMilestone({ milestone }: { milestone: NonNullable<BeastdokuReceipt['variant_milestone']> }) {
  const mode = milestone.difficulty === 'easiest' ? 'Easy' : milestone.difficulty === 'easy' ? 'Normal' : 'Hard';
  const variant = milestone.variant;
  return <section className="bdk-variant-milestone" data-testid="status-beastdoku-variant-milestone">
    {variant && <VariantAwardPreview
      variantId={variant.id}
      label={variant.label}
      testId={`beastdoku-variant-${milestone.difficulty}`}
    />}
    <div className="bdk-variant-milestone-copy">
      <div className="eyebrow"><Sparkles size={13} /> Beastdoku variant · {mode} · {milestone.win_count} wins</div>
      {variant
        ? <strong>Exclusive variant earned: {variant.parent_name ? `${variant.parent_name} · ` : ''}{variant.label}</strong>
        : <p>No unowned Beastdoku variant was available for this milestone. Future milestones can award newly eligible variants.</p>}
      {variant && <Link href="/collection" className="text-link">View your collection</Link>}
    </div>
  </section>;
}

async function persistBeastdokuSession(
  userId: string,
  state: BeastdokuState,
  board: number[],
): Promise<void> {
  const puzzle = state.puzzle;
  if (!puzzle) return;
  const now = new Date();
  const createdAt = now.toISOString();
  await saveOfflineSession<BeastdokuState, BeastdokuLocalState>({
    id: puzzle.id,
    userId,
    game: 'beastdoku',
    mode: puzzle.difficulty,
    payload: { ...state, puzzle: {
      ...puzzle,
      hinted_cells: puzzle.hinted_cells.filter(index => board[index] === puzzle.board[index]),
      checked_cells: puzzle.checked_cells?.filter(index => board[index] === puzzle.board[index]) ?? [],
    } },
    state: { board: [...board] },
    status: puzzle.completed_at ? 'completed' : 'active',
    createdAt,
    expiresAt: new Date(now.getTime() + 30 * 86400_000).toISOString(),
  });
}

async function syncBeastdokuOutbox(userId: string): Promise<BeastdokuState[]> {
  if (!navigator.onLine) return [];
  const pending = await listPendingOfflineCompletions<BeastdokuOfflineResult>(userId);
  const synced: BeastdokuState[] = [];
  for (const completion of pending.filter((entry) => entry.game === 'beastdoku')) {
    const result = completion.result;
    try {
      const response = await beastdokuComplete(result.puzzle_id, result.version, result.board);
      if (!response.puzzle?.completed_at) continue;
      await markOfflineCompletionSynced(userId, completion.id, completion.sessionId, response);
      await removeSyncedOfflineCompletion(userId, completion.id);
      synced.push(response);
    } catch {
      // Keep the outbox entry; the next online event or page visit retries it.
    }
  }
  return synced;
}

function readCellNotes(puzzleId: string | null): CellNotes {
  if (!puzzleId) return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(notesKey(puzzleId)) || '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).flatMap(([key, value]) => {
      const cell = Number(key);
      if (!Number.isInteger(cell) || cell < 0 || cell >= 81 || !Array.isArray(value)) return [];
      const digits = [...new Set(value.filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= 9))].sort();
      return digits.length ? [[cell, digits]] : [];
    }));
  } catch { return {}; }
}
function persistCellNotes(puzzleId: string | null, notes: CellNotes) {
  if (!puzzleId) return;
  try {
    if (Object.keys(notes).length) localStorage.setItem(notesKey(puzzleId), JSON.stringify(notes));
    else localStorage.removeItem(notesKey(puzzleId));
  } catch { /* Notes remain usable in memory if browser storage is unavailable. */ }
}

function conflictsOf(board: number[], size: number): Set<number> {
  const out = new Set<number>();
  const groups: number[][] = [];
  const boxRows = size === 6 ? 2 : 3;
  const boxCols = size / boxRows;
  for (let i = 0; i < size; i++) {
    groups.push(Array.from({ length: size }, (_, c) => i * size + c));
    groups.push(Array.from({ length: size }, (_, r) => r * size + i));
  }
  for (let br = 0; br < size; br += boxRows) {
    for (let bc = 0; bc < size; bc += boxCols) {
      groups.push(Array.from({ length: size }, (_, k) =>
        (br + Math.floor(k / boxCols)) * size + bc + (k % boxCols)));
    }
  }
  for (const g of groups) {
    const seen = new Map<number, number[]>();
    for (const idx of g) { const v = board[idx]; if (v) seen.set(v, [...(seen.get(v) ?? []), idx]); }
    seen.forEach((list) => { if (list.length > 1) list.forEach((x) => out.add(x)); });
  }
  return out;
}

export function BeastdokuPage({ refresh, notify }: Props) {
  const [, navigate] = useLocation();
  const economy = useEconomy();
  const [st, setSt] = useState<BeastdokuState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState('');
  const [board, setBoard] = useState<number[]>([]);
  const [notes, setNotes] = useState<CellNotes>({});
  const [notesMode, setNotesMode] = useState(false);
  const [sel, setSel] = useState<number | null>(null);
  const [diff, setDiff] = useState<BeastdokuDifficulty>('easy');
  const [busy, setBusy] = useState<'' | 'start' | 'switch' | 'complete' | 'hint' | 'leaving'>('');
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [hintMessage, setHintMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [saveErr, setSaveErr] = useState('');
  const [receipt, setReceipt] = useState<BeastdokuReceipt | null>(null);

  const boardRef = useRef<number[]>([]);
  const idRef = useRef<string | null>(null);
  const versionRef = useRef(0);
  const editSeq = useRef(0);
  const savedSeq = useRef(0);
  const inflight = useRef<Promise<void> | null>(null);
  const timer = useRef<number | null>(null);
  const startReq = useRef<{ key: string; id: string } | null>(null);
  const hintReq = useRef<{ puzzleId: string; id: string } | null>(null);
  const completeInFlight = useRef(false);

  const adopt = useCallback((s: BeastdokuState) => {
    setSt(s);
    const p = s.puzzle;
    idRef.current = p?.id ?? null;
    versionRef.current = p?.version ?? 0;
    boardRef.current = p ? [...p.board] : [];
    setNotes(readCellNotes(p?.id ?? null));
    setNotesMode(false);
    editSeq.current = 0; savedSeq.current = 0;
    setBoard(boardRef.current);
    setReceipt(p?.receipt ?? null);
    if (p) setDiff(p.difficulty);
    setSaveStatus('saved'); setSaveErr('');
    if (p) {
      void signedInUserId().then((userId) => userId
        ? persistBeastdokuSession(userId, s, [...p.board])
        : undefined).catch(() => undefined);
    }
  }, []);

  const load = useCallback(async (requestedDifficulty?: BeastdokuDifficulty) => {
    setLoading(true); setLoadErr('');
    let userId: string | null = null;
    try {
      userId = await signedInUserId();
      if (!navigator.onLine) {
        if (!userId) throw new Error('Sign in while online before playing Beastdoku offline.');
        const sessions = await listOfflineSessions<BeastdokuState, BeastdokuLocalState>(userId, 'beastdoku');
        const local = sessions.filter((session) => session.status !== 'synced'
          && (!requestedDifficulty || session.payload.puzzle?.difficulty === requestedDifficulty)
          && (!requestedDifficulty || !idRef.current || session.id === idRef.current))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
        if (!local?.payload.puzzle) throw new Error('No Beastdoku puzzle is saved on this device. Start one while online first.');
        adopt({
          ...local.payload,
          puzzle: { ...local.payload.puzzle, board: [...(local.state?.board ?? local.payload.puzzle.board)] },
        });
        return;
      }

      let serverState = await beastdokuState(requestedDifficulty);
      const synced = userId ? await syncBeastdokuOutbox(userId) : [];
      const newestSynced = synced.at(-1);
      if (newestSynced && (!requestedDifficulty || newestSynced.puzzle?.difficulty === requestedDifficulty)) {
        adopt(newestSynced);
        return;
      }
      if (requestedDifficulty && newestSynced) serverState = await beastdokuState(requestedDifficulty);
      if (userId && serverState.puzzle) {
        const local = await listOfflineSessions<BeastdokuState, BeastdokuLocalState>(userId, 'beastdoku');
        const draft = local.find((session) => session.id === serverState.puzzle?.id && session.status !== 'synced');
        if (draft?.state?.board) {
          const draftBoard = draft.state.board, checkedBoard = serverState.puzzle.board;
          serverState.puzzle = {
            ...serverState.puzzle, board: [...draftBoard],
            hinted_cells: serverState.puzzle.hinted_cells.filter(index => draftBoard[index] === checkedBoard[index]),
          };
        }
      }
      adopt(serverState);
    }
    catch (e) {
      if (userId) {
        try {
          const sessions = await listOfflineSessions<BeastdokuState, BeastdokuLocalState>(userId, 'beastdoku');
          const local = sessions.filter((session) => session.status !== 'synced'
            && (!requestedDifficulty || session.payload.puzzle?.difficulty === requestedDifficulty)
            && (!requestedDifficulty || !idRef.current || session.id === idRef.current))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
          if (local?.payload.puzzle) {
            adopt({
              ...local.payload,
              puzzle: { ...local.payload.puzzle, board: [...(local.state?.board ?? local.payload.puzzle.board)] },
            });
            setLoadErr('');
            setSaveErr('Offline copy loaded. Progress is saved on this device.');
            return;
          }
        } catch { /* Preserve the original network error below. */ }
      }
      setLoadErr(playerErrorMessage(e, 'Could not load Beastdoku.'));
    }
    finally { setLoading(false); }
  }, [adopt]);

  useEffect(() => { void load(); }, [load]);

  const syncOfflineProgress = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const userId = await signedInUserId();
      if (!userId) return;
      const synced = await syncBeastdokuOutbox(userId);
      const latest = synced.at(-1);
      if (latest) {
        adopt(latest);
        refresh();
        void economy.reload();
      }
    } catch {
      // The persisted outbox is retried on the next connection or visit.
    }
  }, [adopt, economy.reload, refresh]);

  useEffect(() => {
    window.addEventListener('online', syncOfflineProgress);
    void syncOfflineProgress();
    return () => window.removeEventListener('online', syncOfflineProgress);
  }, [syncOfflineProgress]);

  const doSave = useCallback(async (): Promise<void> => {
    const id = idRef.current;
    if (!id || savedSeq.current === editSeq.current) return;
    const seq = editSeq.current;
    const snapshot = [...boardRef.current];
    setSaveStatus('saving');
    try {
      const userId = await signedInUserId();
      const current = st;
      if (!userId || !current?.puzzle || current.puzzle.id !== id) {
        throw new Error('Sign in to save this puzzle on this device.');
      }
      await persistBeastdokuSession(userId, current, snapshot);
      if (idRef.current !== id) return;
      savedSeq.current = Math.max(savedSeq.current, seq);
      setSaveErr('');
      setSaveStatus(savedSeq.current === editSeq.current ? 'saved' : 'pending');
    } catch (e) {
      if (e instanceof BeastdokuError && e.status === 409) {
        setSaveStatus('conflict');
        notify('This puzzle changed in another tab or device. Loaded the latest saved board.', 'error');
        try { adopt(await beastdokuState(latestState.current?.puzzle?.difficulty)); } catch {
          setSaveStatus('error');
          setSaveErr('Could not reload the latest board. Retry when your connection returns.');
        }
        throw e;
      }
      setSaveStatus('error');
      setSaveErr(playerErrorMessage(e, 'Save failed.'));
      throw e;
    }
  }, [adopt, notify, st]);

  const runSave = useCallback((): Promise<void> => {
    if (inflight.current) return inflight.current;
    const p = (async () => {
      try {
        while (idRef.current && savedSeq.current !== editSeq.current) await doSave();
      } finally { inflight.current = null; }
    })();
    inflight.current = p;
    return p;
  }, [doSave]);

  const flush = useCallback(async () => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    if (inflight.current) await inflight.current;
    if (savedSeq.current !== editSeq.current) await runSave();
  }, [runSave]);

  const schedule = useCallback(() => {
    setSaveStatus('pending');
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { timer.current = null; runSave().catch(() => {}); }, 650);
  }, [runSave]);

  const latestState = useRef(st);
  latestState.current = st;
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
    // Persist the latest board locally; do not send a database write per edit.
    const current = latestState.current;
    if (idRef.current && savedSeq.current !== editSeq.current && !inflight.current && current?.puzzle) {
      void signedInUserId().then((userId) => userId
        ? persistBeastdokuSession(userId, current, [...boardRef.current])
        : undefined).catch(() => undefined);
    }
  }, []);
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (savedSeq.current !== editSeq.current) { e.preventDefault(); } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, []);

  const puzzle = st?.puzzle ?? null;
  const done = !!puzzle?.completed_at;
  useGameVictory(puzzle?.id ? `beastdoku:${puzzle.id}` : undefined, done, !!puzzle && !done);
  const givens = puzzle?.givens ?? [];
  const size = puzzle?.difficulty === 'easiest' || (!puzzle && diff === 'easiest') ? 6 : 9;
  const totalCells = size * size;
  const boxRows = size === 6 ? 2 : 3;
  const boxCols = size / boxRows;
  const conflicts = useMemo(() => conflictsOf(board, size), [board, size]);
  const digitCounts = useMemo(() => {
    const counts = Array<number>(size + 1).fill(0);
    for (const value of board) if (value >= 1 && value <= size) counts[value] += 1;
    return counts;
  }, [board, size]);
  const filled = board.filter(Boolean).length;
  const unfinished = !!puzzle && !done;
  const canEdit = unfinished && !busy && saveStatus !== 'conflict';

  const setCell = useCallback((idx: number, v: number) => {
    if (!canEdit || givens[idx]) return;
    if (boardRef.current[idx] === v) return;
    // Use the latest board so rapid taps and keyboard input cannot add a tenth copy.
    if (v > 0 && boardRef.current.filter(value => value === v).length >= size) return;
    const next = [...boardRef.current]; next[idx] = v;
    boardRef.current = next; editSeq.current += 1; hintReq.current = null;
    setNotes(current => {
      if (!current[idx]) return current;
      const updated = { ...current }; delete updated[idx];
      persistCellNotes(idRef.current, updated);
      return updated;
    });
    setBoard(next); setHintMessage('');
    setSt((previous) => previous?.puzzle ? { ...previous, puzzle: {
      ...previous.puzzle,
      hinted_cells: previous.puzzle.hinted_cells.filter(cell => cell !== idx),
      checked_cells: previous.puzzle.checked_cells?.filter(cell => cell !== idx),
    } } : previous);
    schedule();
  }, [canEdit, givens, schedule, size]);

  const toggleNote = (idx: number, value: number) => {
    if (!canEdit || givens[idx] || boardRef.current[idx]) return;
    setNotes(current => {
      const next = { ...current };
      const values = new Set(current[idx] ?? []);
      if (values.has(value)) values.delete(value); else values.add(value);
      if (values.size) next[idx] = [...values].sort((a, b) => a - b);
      else delete next[idx];
      persistCellNotes(idRef.current, next);
      return next;
    });
  };
  const eraseCellNotes = () => {
    if (sel === null || !notes[sel]) return;
    setNotes(current => {
      const next = { ...current }; delete next[sel];
      persistCellNotes(idRef.current, next);
      return next;
    });
  };

  const onKey = (e: React.KeyboardEvent, idx: number) => {
    const r = Math.floor(idx / size), c = idx % size;
    const move = (nr: number, nc: number) => {
      e.preventDefault();
      const n = ((nr + size) % size) * size + ((nc + size) % size);
      setSel(n); document.querySelector<HTMLButtonElement>(`[data-testid="beastdoku-cell-${n}"]`)?.focus();
    };
    if (e.key === 'ArrowUp') return move(r - 1, c);
    if (e.key === 'ArrowDown') return move(r + 1, c);
    if (e.key === 'ArrowLeft') return move(r, c - 1);
    if (e.key === 'ArrowRight') return move(r, c + 1);
    if (/^[1-9]$/.test(e.key)) {
      e.preventDefault();
      const value = Number(e.key);
      if (value <= size) notesMode ? toggleNote(idx, value) : setCell(idx, value);
    }
    if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') { e.preventDefault(); setCell(idx, 0); }
  };

  const start = async (replace: boolean) => {
    setBusy('start');
    try {
      if (replace) await flush();
      const replaceId = replace ? idRef.current ?? undefined : undefined;
      const key = `${diff}:${replaceId ?? ''}`;
      if (!startReq.current || startReq.current.key !== key) startReq.current = { key, id: rid() };
      const res = await beastdokuStart(diff, startReq.current.id, replaceId);
      startReq.current = null;
      hintReq.current = null; setHintMessage('');
      adopt(res); setSel(null); setConfirmReplace(false);
    } catch (e) {
      if (e instanceof BeastdokuError && e.status === 409) { startReq.current = null; await load(diff); }
      notify(playerErrorMessage(e, 'Could not start a puzzle.'), 'error');
    } finally { setBusy(''); }
  };

  const onNew = () => { if (unfinished) setConfirmReplace(true); else void start(false); };

  const switchDifficulty = async (next: BeastdokuDifficulty) => {
    if (next === diff || busy) return;
    setBusy('switch');
    setLoadErr('');
    try {
      if (!navigator.onLine) {
        await flush();
        throw new Error('Reconnect to switch modes. Your current puzzle is still saved on this device.');
      }
      if (puzzle && !done) {
        await flush();
        const currentPuzzle = latestState.current?.puzzle;
        const savedBoard = [...boardRef.current];
        if (currentPuzzle?.id === puzzle.id
          && savedBoard.some((value, index) => value !== currentPuzzle.board[index])) {
          const savedState = await beastdokuSave(puzzle.id, versionRef.current, savedBoard);
          if (savedState.puzzle?.id !== puzzle.id) throw new Error('Could not confirm the saved puzzle before switching.');
          adopt(savedState);
        }
      }
      const nextState = await beastdokuState(next);
      const userId = await signedInUserId();
      if (userId && nextState.puzzle) {
        const savedLocally = await listOfflineSessions<BeastdokuState, BeastdokuLocalState>(userId, 'beastdoku');
        const draft = savedLocally.find((session) => session.id === nextState.puzzle?.id && session.status !== 'synced');
        if (draft?.state?.board) {
          const localBoard = [...draft.state.board];
          nextState.puzzle = {
            ...nextState.puzzle,
            board: localBoard,
            hinted_cells: nextState.puzzle.hinted_cells.filter(index => localBoard[index] === nextState.puzzle?.board[index]),
          };
        }
      }
      adopt(nextState);
      setDiff(next);
      setSel(null);
      setConfirmReplace(false);
    } catch (error) {
      notify(playerErrorMessage(error, 'Could not load that difficulty. Your current puzzle is still saved.'), 'error');
    } finally {
      setBusy('');
    }
  };

  const complete = async () => {
    if (!puzzle || completeInFlight.current) return;
    completeInFlight.current = true;
    setBusy('complete');
    let completion: OfflineCompletion<BeastdokuOfflineResult> | null = null;
    let userId: string | null = null;
    try {
      await flush();
      const board = [...boardRef.current];
      userId = await signedInUserId();
      if (!userId) throw new Error('Sign in while online before claiming this puzzle reward.');
      completion = {
        id: rid(), userId, game: 'beastdoku', sessionId: puzzle.id,
        result: { puzzle_id: puzzle.id, version: versionRef.current, board },
        queuedAt: new Date().toISOString(),
      };
      if (st) await persistBeastdokuSession(userId, st, board);
      if (!navigator.onLine) {
        await queueOfflineCompletion(completion);
        const localResult: BeastdokuState = {
          ...st!,
          puzzle: { ...puzzle, board, completed_at: completion.queuedAt, receipt: null },
        };
        adopt(localResult);
        setSaveErr('Solved on this device. Rewards will be added to your account when you reconnect.');
        notify('Puzzle saved on this device. Its reward will be added to your account when you reconnect.', 'success');
        return;
      }
      const res = await beastdokuComplete(puzzle.id, versionRef.current, board);
      adopt(res);
      await persistBeastdokuSession(userId, res, board);
      const r = res.puzzle?.receipt;
      if (r) {
        const levelBonus = levelUpCoinBonus(r);
        const walletIncrease = r.coins + levelBonus;
        notify(
          `Beastdoku reward: +${r.account_xp} account XP and +${r.coins} puzzle coins${levelBonus > 0
            ? `, plus +${levelBonus} level-up coins (total wallet increase +${walletIncrease} coins).`
            : '.'}`,
          'success',
        );
      }
      refresh();
      void economy.reload();
    } catch (e) {
      if (e instanceof BeastdokuError && e.status === 409) await load();
      const transient = !(e instanceof BeastdokuError) || e.status >= 500;
      if (transient && userId && completion) {
        try {
          await queueOfflineCompletion(completion);
          const localResult: BeastdokuState = {
            ...st!,
            puzzle: { ...puzzle, board: [...boardRef.current], completed_at: completion.queuedAt, receipt: null },
          };
          adopt(localResult);
          setSaveErr('Solved on this device. Rewards will be added to your account when you reconnect.');
          notify('Puzzle saved on this device. Its reward will be added to your account when you reconnect.', 'success');
          return;
        } catch {
          // Keep the validation/service error visible if local persistence also fails.
        }
      }
      notify(playerErrorMessage(e, 'Could not verify the puzzle.'), 'error');
    } finally {
      completeInFlight.current = false;
      setBusy('');
    }
  };

  const retrySave = () => { runSave().catch(() => {}); };
  const requestHint = async () => {
    if (!puzzle || puzzle.hints_remaining <= 0 || busy) return;
    if (!navigator.onLine) {
      setHintMessage('Hints need an internet connection. Your puzzle progress is saved on this device.');
      return;
    }
    setBusy('hint'); setHintMessage('');
    if (!hintReq.current || hintReq.current.puzzleId !== puzzle.id) {
      hintReq.current = { puzzleId: puzzle.id, id: rid() };
    }
    try {
      await flush();
      // Edits normally stay on-device. A requested check must evaluate these
      // exact entries, not adopt an older board from the server.
      const snapshot = [...boardRef.current];
      const saved = await beastdokuSave(puzzle.id, puzzle.version, snapshot);
      if (saved.puzzle?.id !== puzzle.id) throw new BeastdokuError('This puzzle changed. Reload before checking entries.', 409);
      if (idRef.current !== puzzle.id) return;
      setSt(saved);
      const userId = await signedInUserId();
      if (userId) await persistBeastdokuSession(userId, saved, snapshot);
      const res = await beastdokuHint(puzzle.id, hintReq.current.id);
      hintReq.current = null;
      if (idRef.current !== puzzle.id) return;
      if (res.puzzle?.id !== puzzle.id || res.puzzle.version !== saved.puzzle.version ||
          res.puzzle.board.length !== snapshot.length || res.puzzle.board.some((value, index) => value !== snapshot[index])) {
        throw new BeastdokuError('This puzzle changed in another tab or device. Your entries were kept; reload before checking again.', 409);
      }
      // Update check metadata without resetting the board, selection or notes.
      setSt(res);
      if (userId) await persistBeastdokuSession(userId, res, snapshot);
      const cells = res.puzzle?.hinted_cells ?? [];
      const remaining = res.puzzle?.hints_remaining ?? 0;
      setHintMessage(remaining === 0 && cells.length === 0
        ? 'No hints remain for this puzzle.'
        : cells.length
          ? `${cells.length} incorrect ${cells.length === 1 ? 'entry is' : 'entries are'} highlighted. ${remaining} hints left.`
          : `No incorrect entries found. ${remaining} hints left.`);
      if (snapshot.length === totalCells && snapshot.every((value) => value > 0) && cells.length === 0) {
        await complete();
      }
    } catch (error) {
      if (error instanceof BeastdokuError && error.status < 500) hintReq.current = null;
      notify(playerErrorMessage(error, 'Could not check this puzzle.'), 'error');
    } finally { setBusy(''); }
  };

  const statusText: Record<SaveStatus, string> = {
    saved: 'Saved on this device', pending: 'Saving on this device…', saving: 'Saving on this device…',
    error: saveErr || 'Save failed', conflict: 'Loaded your latest board',
  };
  const rewards = st?.rewards;
  const receiptLevelBonus = receipt ? levelUpCoinBonus(receipt) : 0;
  const selVal = sel !== null ? board[sel] : 0;
  const difficulties: BeastdokuDifficulty[] = rewards?.easiest ? ['easiest', 'easy', 'normal'] : ['easy', 'normal'];
  const difficultyName = (value: BeastdokuDifficulty) =>
    value === 'easiest' ? 'Easy' : value === 'easy' ? 'Normal' : 'Hard';

  const biome = beastdokuBiomeFor(puzzle?.id, puzzle?.biome_catalog_version ?? 1);
  return <div className={`page-wrap bdk bdk-biome-${biome.id}`} data-biome={biome.id} data-testid="page-beastdoku">
    <div className="bdk-habitat" aria-hidden="true">
      <img key={biome.id} src={BIOME_ART[biome.id]} alt="" decoding="async" />
    </div>
    <figure className="bdk-vista" aria-hidden="true">
      <img key={biome.id} src={BIOME_ART[biome.id]} alt="" decoding="async" />
      <figcaption><b>{biome.name}</b><span>{biome.tagline}</span></figcaption>
    </figure>
    <MinigameWeeklyLink game="beastdoku" />
    <Link href="/minigames" className="bdk-back" data-testid="link-beastdoku-back" onClick={(event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      if (busy) return;
      setBusy('leaving');
      void flush().then(() => navigate('/minigames')).catch((error: unknown) => {
        notify(playerErrorMessage(error, 'Save failed. Please retry before leaving.'), 'error');
      }).finally(() => setBusy(''));
    }}><ArrowLeft size={15} />Minigames</Link>
    <header className="bdk-head">
      <div>
        <div className="eyebrow">Solo · calm break</div>
        <div className="bdk-biome-tag" data-testid="text-beastdoku-biome"><span className="bdk-biome-dot" aria-hidden="true" /><b>{biome.name}</b><small>{biome.tagline}</small></div>
        <h1>Beast<span>doku</span></h1>
        <p className="subhead">Fill each row, column and box with every number once. Easy uses a 6×6 grid; Normal and Hard use 9×9. Normal starts with at least four clues in each 3×3 block; Hard starts with 30 clues. Each difficulty keeps its own saved puzzle, so you can switch and return anytime.</p>
      </div>
      {st && <section className="bdk-cleared" aria-label="Lifetime levels cleared">
        <div className="eyebrow">Levels cleared</div>
        <dl className="bdk-stats">
          {st.stats.easiest_completed !== undefined && <div><dt>Easy</dt><dd data-testid="text-beastdoku-easiest-cleared">{st.stats.easiest_completed.toLocaleString()}</dd></div>}
          <div><dt>Normal</dt><dd data-testid="text-beastdoku-easy-cleared">{st.stats.easy_completed.toLocaleString()}</dd></div>
          <div><dt>Hard</dt><dd data-testid="text-beastdoku-normal-cleared">{st.stats.normal_completed.toLocaleString()}</dd></div>
          <div><dt>Total</dt><dd data-testid="text-beastdoku-total-cleared">{st.stats.completed.toLocaleString()}</dd></div>
        </dl>
      </section>}
    </header>

    {st && <section className="bdk-variant-tracker" aria-label="Progress toward Beastdoku variant rewards" data-testid="beastdoku-variant-tracker">
      <div className="bdk-variant-tracker-heading">
        <div><div className="eyebrow">Variant reward progress</div><p>Milestones may award an eligible, unowned Beastdoku variant.</p></div>
        <Sparkles size={19} aria-hidden="true" />
      </div>
      <div className="bdk-variant-progress-grid">
        {beastdokuVariantProgress(st.stats).map((milestone) => (
          <div className="bdk-variant-progress-item" key={milestone.difficulty} data-testid={`meter-beastdoku-variant-${milestone.difficulty}`}>
            <div className="bdk-variant-progress-label"><b>{milestone.title}</b><span>
              {milestone.milestoneJustReached ? 'Milestone reached' : `${milestone.progress} / ${milestone.winsNeeded} wins`}
            </span></div>
            <progress max={milestone.winsNeeded} value={milestone.progress} aria-label={`${milestone.title} variant reward progress`} />
            <small>Every {milestone.winsNeeded} wins</small>
          </div>
        ))}
      </div>
    </section>}

    {loading && !st && <div className="bdk-layout" aria-busy="true"><div className="bdk-skel-grid" /><div className="bdk-skel-side" /></div>}
    {loadErr && <div className="notice error bdk-err" role="alert">{loadErr}<button className="btn secondary" onClick={() => void load(puzzle?.difficulty)} data-testid="button-beastdoku-retry"><RefreshCw size={15} />Retry</button></div>}

    {st && <div className="bdk-layout">
      <GameFullscreen game="beastdoku" title="Beastdoku" scope={`bdk bdk-biome-${biome.id}`} autoExpandOnMobile><section className="bdk-board-wrap" aria-label="Puzzle board">
        <div className="bdk-fs-scene" aria-hidden="true"><img key={biome.id} src={BIOME_ART[biome.id]} alt="" decoding="async" /></div>
        {puzzle ? <>
          <div className="bdk-board-top">
            <span className="mono">No. {puzzle.number} · {difficultyName(puzzle.difficulty)} · {size}×{size}</span>
            <span className={`bdk-save s-${saveStatus}`} role="status" aria-live="polite" data-testid="status-beastdoku-save">
              {done ? 'Completed' : statusText[saveStatus]}
              {saveStatus === 'error' && <button onClick={retrySave} data-testid="button-beastdoku-retry-save">Retry</button>}
            </span>
          </div>
          <div className={`bdk-grid ${size === 6 ? 'size-6' : 'size-9'} ${done ? 'is-done' : ''}`} role="grid" aria-label={`Sudoku grid, ${size} by ${size}`}>
            {board.map((v, i) => {
              const r = Math.floor(i / size), c = i % size;
              const given = !!givens[i];
              const peer = sel !== null && (Math.floor(sel / size) === r || sel % size === c ||
                (Math.floor(Math.floor(sel / size) / boxRows) === Math.floor(r / boxRows) &&
                 Math.floor((sel % size) / boxCols) === Math.floor(c / boxCols)));
              const cls = [
                'bdk-cell', given ? 'given' : 'free', sel === i ? 'sel' : '', peer ? 'peer' : '',
                v && selVal === v ? 'same' : '', conflicts.has(i) ? 'bad' : '',
                puzzle.checked_cells?.includes(i) && !puzzle.hinted_cells.includes(i) ? 'checked-correct' : '',
                puzzle.hinted_cells.includes(i) ? 'hinted' : '',
                c % boxCols === boxCols - 1 && c < size - 1 ? 'br' : '',
                r % boxRows === boxRows - 1 && r < size - 1 ? 'bb' : '',
                c === size - 1 ? 'edge-right' : '', r === size - 1 ? 'edge-bottom' : '',
                (Math.floor(r / boxRows) + Math.floor(c / boxCols)) % 2 ? 'alt' : '',
              ].filter(Boolean).join(' ');
              return <button key={i} type="button" role="gridcell" className={cls} tabIndex={sel === i || (sel === null && i === 0) ? 0 : -1}
                aria-label={`Row ${r + 1} column ${c + 1}, ${v ? v : 'empty'}${notes[i]?.length ? `, notes ${notes[i].join(', ')}` : ''}${given ? ', given' : ''}${conflicts.has(i) ? ', conflict' : ''}`}
                aria-selected={sel === i} aria-readonly={given || done}
                onClick={() => setSel(i)} onFocus={() => setSel(i)} onKeyDown={(e) => onKey(e, i)} data-testid={`beastdoku-cell-${i}`}>{v || (!v && notes[i]?.length ? <span className="bdk-cell-notes" aria-hidden="true">{Array.from({ length: size }, (_, n) => <i key={n}>{notes[i]?.includes(n + 1) ? n + 1 : ''}</i>)}</span> : '')}</button>;
            })}
          </div>
          <div className={`bdk-pad ${size === 6 ? 'size-6' : 'size-9'}`} aria-label="Number pad">
            {Array.from({ length: size }, (_, k) => k + 1).map((n) => <button key={n} type="button" className={`${digitCounts[n] >= size && !notesMode ? 'exhausted' : ''} ${notesMode && sel !== null && notes[sel]?.includes(n) ? 'note-on' : ''}`} disabled={(!notesMode && digitCounts[n] >= size) || !canEdit || sel === null || !!givens[sel] || !!board[sel]} onClick={() => sel !== null && (notesMode ? toggleNote(sel, n) : setCell(sel, n))} data-testid={`beastdoku-number-${n}`} aria-label={notesMode ? `Toggle note ${n}` : digitCounts[n] >= size ? `${n}: all ${size} copies placed` : `Enter ${n}`} title={notesMode ? 'Toggle this pencil mark' : `${digitCounts[n]} of ${size} placed`}>{n}</button>)}
            <button type="button" className="erase" disabled={!canEdit || sel === null || !!givens[sel] || (!board[sel] && !notes[sel]?.length)} onClick={() => sel !== null && setCell(sel, 0)} data-testid="button-beastdoku-erase"><Eraser size={16} /><span>Erase</span></button>
          </div>
          <div className="bdk-note-tools" aria-label="Pencil notes">
            <button type="button" className={`btn secondary ${notesMode ? 'on' : ''}`} disabled={!canEdit} aria-pressed={notesMode} onClick={() => setNotesMode(value => !value)} data-testid="button-beastdoku-notes"><PencilLine size={15} />{notesMode ? 'Notes on' : 'Add notes'}</button>
            <button type="button" className="btn ghost" disabled={!canEdit || sel === null || !notes[sel]?.length} onClick={eraseCellNotes} data-testid="button-beastdoku-erase-notes"><Eraser size={15} />Erase notes</button>
            <span className="row-sub">Notes stay on this device and never count as answers.</span>
          </div>
          {puzzle && !done && <div className="bdk-hints">
            <div className="bdk-hint-control">
              <button type="button" className="btn secondary" disabled={!canEdit || puzzle.hints_remaining <= 0}
                onClick={() => void requestHint()} data-testid="button-beastdoku-hint">
                <Lightbulb size={16} />{busy === 'hint' ? 'Checking…' : `Check entries · ${puzzle.hints_remaining} left`}
              </button>
              <span className="bdk-hint-copy">Checks only highlight correct answers in green and incorrect answers in red; they never reveal the solution.</span>
            </div>
            <span className="bdk-hint-result" role="status" aria-live="polite" data-testid="text-beastdoku-hint-result">{hintMessage}</span>
          </div>}
        </> : <div className="bdk-empty">
          <div className="bdk-empty-mark" aria-hidden>{size}</div>
          <h2>No puzzle on the table</h2>
          <p>Pick a pace and deal a fresh grid. Every puzzle is new.</p>
        </div>}
        {puzzle?.completed_at && <>
          <CompletionBonus source="beastdoku" id={puzzle.id} refresh={refresh} />
          <MinigameTreasureBonus game="beastdoku" id={puzzle.id} refresh={refresh} />
          <MinigameWinCardReward game="beastdoku" sourceId={puzzle.id} />
        </>}
        {receipt && <div className="bdk-receipt" role="status" data-testid="status-beastdoku-rewards">
          <Sparkles size={18} />
          <div><div className="eyebrow">Solved · rewards banked</div>
            <strong>+{receipt.account_xp} Account XP · Puzzle reward {receipt.coins > 0
              ? <><CoinTally value={receipt.coins} receiptKey={`beastdoku:${puzzle?.id ?? receipt.coins}`} signed mode="count" /> coins</>
              : `+${receipt.coins} coins`}</strong>
            {receipt.level_after > receipt.level_before && <p className="bdk-lvl">
              Account level {receipt.level_before} to {receipt.level_after} · Level-up bonus +{receiptLevelBonus} coins · Total wallet increase +{receipt.coins + receiptLevelBonus} coins
            </p>}
          </div>
          {receipt.variant_milestone && <BeastdokuVariantMilestone milestone={receipt.variant_milestone} />}
        </div>}

        {puzzle && !done && <div className="bdk-progress">
          <div className="bdk-bar"><i style={{ transform: `scaleX(${filled / totalCells})` }} /></div>
          <span className="mono">{filled}/{totalCells} filled{conflicts.size ? ` · ${conflicts.size} clashing` : ''}</span>
          <button className="btn" disabled={filled < totalCells || conflicts.size > 0 || !!busy || saveStatus === 'conflict'} onClick={() => void complete()} data-testid="button-beastdoku-complete">
            <Check size={15} />{busy === 'complete' ? 'Verifying…' : 'Submit solution'}
          </button>
        </div>}
        {puzzle && <div className="bdk-fullscreen-footer" data-testid="panel-beastdoku-fullscreen-footer">
          <button type="button" className="btn secondary" disabled={!!busy} onClick={onNew} data-testid="button-beastdoku-new-fullscreen">
            <RefreshCw size={15} />{busy === 'start' ? 'Dealing…' : 'New puzzle'}
          </button>
          <div className="bdk-fullscreen-biome" data-testid="panel-beastdoku-fullscreen-biome">
            <img src={BIOME_ART[biome.id]} alt="" aria-hidden="true" />
            <span>{biome.name}</span>
          </div>
        </div>}

      </section></GameFullscreen>

      <aside className="bdk-side">
        <div className="bdk-choose">
          <div className="eyebrow">Switch difficulty · puzzles save separately</div>
          <div className="mg-seg bdk-seg" role="radiogroup" aria-label="Difficulty">
            {difficulties.map((d) => <button key={d} type="button" role="radio" aria-checked={diff === d} className={diff === d ? 'on' : ''} disabled={!!busy} onClick={() => void switchDifficulty(d)} data-testid={`button-beastdoku-${d}`}>
              <b>{difficultyName(d)} · {d === 'easiest' ? '6×6' : '9×9'}</b>
              {rewards?.[d] && <small>{rewards[d]!.account_xp} XP · {rewards[d]!.coins} coins</small>}
            </button>)}
          </div>
          {busy === 'switch' && <p className="row-sub" role="status" aria-live="polite">Saving this puzzle and loading the selected difficulty…</p>}
          <p className="row-sub">Exclusive variants can be awarded every 20 Easy wins, 10 Normal wins, or 3 Hard wins. Duplicate variants are avoided.</p>
          <button className="btn secondary bdk-new" disabled={!!busy} onClick={onNew} data-testid="button-beastdoku-new">
            <RefreshCw size={15} />{busy === 'start' ? 'Dealing…' : puzzle ? 'New puzzle' : 'Deal puzzle'}
          </button>
          {confirmReplace && <div className="bdk-confirm" role="alertdialog" aria-label="Replace unfinished puzzle">
            <p>Replace puzzle No. {puzzle?.number} in {difficultyName(diff)}? Only this difficulty is replaced; its unsolved progress is lost.</p>
            <div className="mg-actions">
              <button className="btn danger" disabled={!!busy} onClick={() => void start(true)} data-testid="button-beastdoku-confirm-replace">Replace it</button>
              <button className="btn secondary" disabled={!!busy} onClick={() => setConfirmReplace(false)} data-testid="button-beastdoku-cancel-replace">Keep playing</button>
            </div>
          </div>}
        </div>
        <p className="row-sub bdk-hint">Keyboard: arrows move, 1-{size} enter, Backspace erases. Clashing numbers are marked; the answer is never shown.</p>
      </aside>
    </div>}
  </div>;
}

export default BeastdokuPage;
