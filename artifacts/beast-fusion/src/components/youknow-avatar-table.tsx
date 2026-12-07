import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type CSSProperties } from 'react';
import { RotateCcw, RotateCw, Layers, Clock3 } from 'lucide-react';
import type { MiniCard, MiniSeat, PublicRoomState } from '@/lib/minigames-db';
import { nextSeat } from '@/components/youknow-direction';
import { shouldReduceMotion } from '@/lib/motion-preference';
import { YouKnowTurnArrow } from '@/components/youknow-turn-arrow';
import { PlayerAvatar } from '@/components/player-avatar';
import { newYouKnowPlays, YOUKNOW_SLIDE_MS, YOUKNOW_BOT_SLIDE_MS, YOUKNOW_DRAW_STAGGER_MS, reachedYouKnowDiscard, youKnowTablePoint, type TablePoint } from '@/lib/youknow-presentation';
import { chooseYouKnowHandGesture, youKnowHandScrollDelta } from '@/lib/youknow-hand-gesture';
import './youknow-avatar-table.css';

type CardViewProps = { card?: MiniCard | null; hidden?: boolean; small?: boolean; playable?: boolean; selected?: boolean; dimmed?: boolean; borderColor?: string; onClick?: () => void };
type Pos = 'bottom' | 'top' | 'left' | 'right';
type Motion = { key: string; kind: 'play' | 'draw'; seat: number; from: TablePoint; to: TablePoint; card?: MiniCard; borderColor?: string; delay: number; durationMs: number; bot: boolean };
const REASON: Record<string, string> = { skip: 'Skip card', draw2: 'Drew 2', draw4: 'Drew 4', reverse: 'Reverse' };

export type AvatarTableProps = {
  s: PublicRoomState; pausing: boolean; CardView: ComponentType<CardViewProps>;
  top?: MiniCard; activeColor: string; matchDeadline?: string | null; serverTime?: string; hand: MiniCard[]; drawnMode: boolean; ownTurn: boolean; locked: boolean; busy: boolean;
  spectator: boolean; finished: boolean; handState: string; badge: string; badgeSub: string; showTurnClock?: boolean;
  isOk: (c: MiniCard) => boolean; selectedId?: string; callOne: boolean; drawFourHint?: string;
  onToggleCall: () => void; onDraw: () => void; onPass: () => void; onTap: (c: MiniCard) => void;
};

function Avatar({ name, url, bot, borderKey, hatKey, reaction }: { name: string; url?: string | null; bot: boolean; borderKey?: string | null; hatKey?: string | null; reaction?: 'win' | 'loss' }) {
  return <PlayerAvatar name={name} imageUrl={url} borderKey={borderKey} hatKey={hatKey} reaction={reaction} size={48} className="ykat-av" decorative responsive bot={bot} previewable={!bot} />;
}

function useReducedMotion() {
  const [r, setR] = useState(shouldReduceMotion);
  useEffect(() => {
    const update = () => setR(shouldReduceMotion());
    window.addEventListener('beast-motion-preference-change', update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener('beast-motion-preference-change', update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return r;
}

function TurnClock({ deadline, serverTime, reviewUntil, active }: { deadline: string; serverTime?: string; reviewUntil?: string; active: boolean }) {
  const offset = useRef(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!serverTime) return;
    const serverMs = Date.parse(serverTime);
    if (Number.isFinite(serverMs)) offset.current = serverMs - Date.now();
  }, [serverTime]);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [active, deadline]);
  if (!active) return null;
  const until = Date.parse(deadline);
  if (!Number.isFinite(until)) return null;
  const moment = now + offset.current;
  const reviewMs = Math.max(0, (Date.parse(reviewUntil ?? '') || 0) - moment);
  const seconds = Math.max(0, Math.ceil((until - moment - reviewMs) / 1000));
  const tone = reviewMs > 0 ? '' : seconds <= 5 ? 'urgent' : seconds <= 10 ? 'soon' : '';
  return <div className={`ykat-turn-clock ${tone}`} role="timer" aria-live="off" aria-label={`${seconds} seconds left in this turn`} data-testid="text-youknow-turn-clock">
    <Clock3 size={16} aria-hidden="true" /><span>{reviewMs > 0 ? 'Review' : 'Turn'}</span><strong>{seconds}s</strong>
  </div>;
}

function MatchClock({ deadline, serverTime }: { deadline: string; serverTime?: string }) {
  const offset = useRef(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!serverTime) return;
    const serverMs = Date.parse(serverTime);
    if (Number.isFinite(serverMs)) offset.current = serverMs - Date.now();
  }, [serverTime]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const endsAt = Date.parse(deadline);
  if (!Number.isFinite(endsAt)) return null;
  const seconds = Math.max(0, Math.ceil((endsAt - now - offset.current) / 1000));
  const urgent = seconds <= 30;
  const label = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return <div className={`ykat-match-clock${urgent ? ' urgent' : ''}`} role="timer" aria-live="off"
    aria-label={`YouKnow match ends in ${Math.floor(seconds / 60)} minutes and ${seconds % 60} seconds`} data-testid="text-youknow-match-clock">
    <Clock3 size={14} aria-hidden="true" /><span>Match</span><strong>{label}</strong>
  </div>;
}

export type YouKnowTeammateHandContext = { teamNumber: number; teammateSeat: number };
export function getYouKnowTeammateHandContext(s: PublicRoomState): YouKnowTeammateHandContext | null {
  if (s.room.game !== 'youknow' || s.room.mode !== 'teams' || s.room.status !== 'active' || s.self_seat == null) return null;
  const ownSeat = s.seats.find((seat) => seat.seat === s.self_seat);
  if (!ownSeat || ownSeat.forfeited || ownSeat.team == null) return null;
  const team = ownSeat.team;
  const teammate = s.seats.find((seat) => seat.seat !== ownSeat.seat && seat.team === team);
  return teammate ? { teamNumber: team + 1, teammateSeat: teammate.seat } : null;
}

export function YouKnowAvatarTable(p: AvatarTableProps) {
  const { s, CardView } = p;
  const st = s.state!;
  const activeColorClass = p.activeColor.trim().toLowerCase() || 'none';
  const teams = s.room.mode === 'teams';
  const reduced = useReducedMotion();
  const dir = st.direction === -1 ? -1 : 1;
  const order = st.players.map((x) => x.seat);
  const done = p.finished || !!st.results?.length;
  const current = done ? null : st.current_seat;
  const upNext = done ? null : nextSeat(order, current, dir);
  const ev = st.turn_event ?? null;
  const skipped = ev && ev.skipped_seat != null && (ev.next_seat == null || ev.next_seat === st.current_seat) ? ev : null;
  const nameOf = (seat: number | null) => st.players.find((x) => x.seat === seat)?.name ?? (seat == null ? '' : `Seat ${seat}`);

  // Self (or first seat for spectators) anchors the bottom; others placed in play order.
  const anchor = s.self_seat != null && order.includes(s.self_seat) ? s.self_seat : order[0];
  const ai = Math.max(0, order.indexOf(anchor));
  const rotated = order.map((_, i) => order[(ai + i) % order.length]);
  const posOf = new Map<number, Pos>();
  const slots: Pos[] = rotated.length === 2 ? ['bottom', 'top'] : rotated.length === 3 ? ['bottom', 'left', 'right'] : ['bottom', 'left', 'top', 'right'];
  rotated.forEach((seat, i) => posOf.set(seat, slots[i] ?? 'top'));

  const boardRef = useRef<HTMLDivElement>(null);
  const drawRef = useRef<HTMLSpanElement>(null);
  const discardRef = useRef<HTMLDivElement>(null);
  const handRef = useRef<HTMLDivElement>(null);
  const seats = useRef(new Map<number, HTMLDivElement>());
  const cards = useRef(new Map<string, HTMLDivElement>());
  const cardOrigins = useRef(new Map<string, TablePoint>());
  const timers = useRef(new Set<number>());
  const handGesture = useRef<{
    id: number; x: number; y: number; scrollLeft: number; scrollAxis: 'x' | 'y'; scale: number;
    mode: 'pending' | 'scroll' | 'play'; cardId?: string; cardEl?: HTMLDivElement;
    cardStart?: TablePoint; canPlay: boolean;
  } | null>(null);
  const suppressHandClick = useRef(false);
  const [draggingCardId, setDraggingCardId] = useState<string | null>(null);
  const [motions, setMotions] = useState<Motion[]>([]);
  const [settledTop, setSettledTop] = useState(p.top);
  const latestTop = useRef(p.top); latestTop.current = p.top;
  const latestRoom = useRef(s.room.id); latestRoom.current = s.room.id;
  const centerOf = (element: HTMLElement | null | undefined): TablePoint | null => {
    const board = boardRef.current;
    if (!board || !element) return null;
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const rotated = !!board.closest('.gsf-expanded[data-yk-orient="landscape"]') && window.matchMedia('(orientation: portrait)').matches;
    return youKnowTablePoint({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, board.getBoundingClientRect(), { width: board.offsetWidth, height: board.offsetHeight }, rotated);
  };
  const handOf = (seat: number) => {
    if (seat === s.self_seat) return centerOf(handRef.current);
    const el = seats.current.get(seat);
    return centerOf(el?.querySelector<HTMLElement>('.ykat-backs')) ?? centerOf(el);
  };
  const clearHandDrag = (gesture: NonNullable<typeof handGesture.current>) => {
    gesture.cardEl?.classList.remove('is-dragging');
    gesture.cardEl?.style.removeProperty('--yk-drag-x');
    gesture.cardEl?.style.removeProperty('--yk-drag-y');
    discardRef.current?.classList.remove('is-swipe-ready');
    setDraggingCardId(null);
  };
  const resetHandGesture = () => {
    const gesture = handGesture.current;
    if (gesture) {
      clearHandDrag(gesture);
      const hand = handRef.current;
      try {
        if (hand?.hasPointerCapture(gesture.id)) hand.releasePointerCapture(gesture.id);
      } catch { /* The browser may already have released it while suspending the page. */ }
    }
    handGesture.current = null;
    suppressHandClick.current = false;
  };
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') resetHandGesture();
    };
    window.addEventListener('blur', resetHandGesture);
    window.addEventListener('pagehide', resetHandGesture);
    window.addEventListener('pageshow', resetHandGesture);
    window.addEventListener('orientationchange', resetHandGesture);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('blur', resetHandGesture);
      window.removeEventListener('pagehide', resetHandGesture);
      window.removeEventListener('pageshow', resetHandGesture);
      window.removeEventListener('orientationchange', resetHandGesture);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);
  const onHandPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const hand = event.currentTarget;
    const target = event.target instanceof Element ? event.target : null;
    const slot = target?.closest<HTMLDivElement>('.ykat-slot') ?? null;
    const cardId = slot?.dataset.cardId;
    const card = cardId ? p.hand.find((item) => item.id === cardId) : undefined;
    const rect = slot?.getBoundingClientRect();
    const cardStart = rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : undefined;
    handGesture.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY, scrollLeft: hand.scrollLeft,
      scrollAxis: !!hand.closest('.gsf-expanded[data-yk-orient="landscape"]') && window.matchMedia('(orientation: portrait)').matches ? 'y' : 'x',
      scale: hand.getBoundingClientRect().height / Math.max(1, hand.offsetWidth) || 1,
      mode: 'pending', cardId, cardEl: slot ?? undefined, cardStart,
      canPlay: !!card && p.isOk(card) && !p.locked && !p.spectator && !p.finished,
    };
    if (card && slot) {
      const tableOrigin = centerOf(slot);
      if (tableOrigin) cardOrigins.current.set(card.id, tableOrigin);
    }
    suppressHandClick.current = false;
  };
  const onHandPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = handGesture.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    const moved = Math.hypot(dx, dy);
    if (gesture.mode === 'pending' && moved >= 8) {
      const targetRect = discardRef.current?.getBoundingClientRect();
      let projected = 0, alignment = 0;
      if (gesture.cardStart && targetRect) {
        const targetX = (targetRect.left + targetRect.right) / 2 - gesture.cardStart.x;
        const targetY = (targetRect.top + targetRect.bottom) / 2 - gesture.cardStart.y;
        const targetLength = Math.hypot(targetX, targetY);
        projected = targetLength ? (dx * targetX + dy * targetY) / targetLength : 0;
        alignment = moved ? projected / moved : 0;
      }
      const hand = handRef.current;
      const scrollDelta = youKnowHandScrollDelta(gesture.scrollAxis, dx, dy, gesture.scale);
      gesture.mode = chooseYouKnowHandGesture({
        moved,
        canPlay: gesture.canPlay,
        projectedTowardDiscard: projected,
        alignmentWithDiscard: alignment,
        canScroll: !!hand && hand.scrollWidth > hand.clientWidth,
        scrollDelta,
      });
      if (gesture.mode === 'play') {
        gesture.cardEl?.classList.add('is-dragging');
        setDraggingCardId(gesture.cardId ?? null);
      }
      if (gesture.mode !== 'pending' && !event.currentTarget.hasPointerCapture(event.pointerId)) {
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Pointer was cancelled during a browser transition. */ }
      }
    }
    if (gesture.mode === 'play') {
      event.preventDefault();
      const rotated = !!handRef.current?.closest('.gsf-expanded[data-yk-orient="landscape"]') && window.matchMedia('(orientation: portrait)').matches;
      gesture.cardEl?.style.setProperty('--yk-drag-x', `${rotated ? dy : dx}px`);
      gesture.cardEl?.style.setProperty('--yk-drag-y', `${rotated ? -dx : dy}px`);
      const pile = discardRef.current?.getBoundingClientRect();
      const ready = !!pile && !!gesture.cardStart && reachedYouKnowDiscard(gesture.cardStart, { x: gesture.cardStart.x + dx, y: gesture.cardStart.y + dy }, pile);
      discardRef.current?.classList.toggle('is-swipe-ready', ready);
    } else if (gesture.mode === 'scroll') {
      event.preventDefault();
      const scrollDelta = youKnowHandScrollDelta(gesture.scrollAxis, dx, dy, gesture.scale);
      event.currentTarget.scrollLeft = gesture.scrollLeft - scrollDelta;
    }
  };
  const onHandPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = handGesture.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    if (gesture.mode === 'play' || gesture.mode === 'scroll') {
      event.preventDefault();
      suppressHandClick.current = true;
      window.setTimeout(() => { suppressHandClick.current = false; }, 0);
    }
    if (gesture.mode === 'play' && gesture.canPlay && gesture.cardId && gesture.cardStart) {
      const pile = discardRef.current?.getBoundingClientRect();
      const card = p.hand.find((item) => item.id === gesture.cardId);
      if (pile && card && !p.locked && !p.spectator && !p.finished && p.isOk(card)
        && reachedYouKnowDiscard(gesture.cardStart, { x: gesture.cardStart.x + event.clientX - gesture.x, y: gesture.cardStart.y + event.clientY - gesture.y }, pile)) p.onTap(card);
    }
    clearHandDrag(gesture);
    handGesture.current = null;
  };
  const onHandPointerCancel = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = handGesture.current;
    if (gesture?.id !== event.pointerId) return;
    clearHandDrag(gesture);
    handGesture.current = null;
    suppressHandClick.current = false;
  };
  const onHandClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!suppressHandClick.current || event.detail === 0) return;
    event.preventDefault();
    event.stopPropagation();
    suppressHandClick.current = false;
  };
  const later = (fn: () => void, ms: number) => {
    const timer = window.setTimeout(() => { timers.current.delete(timer); fn(); }, ms);
    timers.current.add(timer);
  };
  const queueMotions = (items: Motion[]) => {
    if (!items.length) return;
    setMotions((old) => [...old, ...items].slice(-16));
    for (const item of items) later(() => setMotions((old) => old.filter((x) => x.key !== item.key)), item.durationMs + item.delay + 160);
  };
  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);
  // Retain the last visible location after a played card leaves the DOM.
  useLayoutEffect(() => {
    for (const [id, element] of cards.current) {
      const point = centerOf(element);
      if (point) cardOrigins.current.set(id, point);
    }
    while (cardOrigins.current.size > 128) cardOrigins.current.delete(cardOrigins.current.keys().next().value!);
  });

  // Seed at mount/reconnect; don't replay old actions. Keep all new public plays.
  const seen = useRef<{ room: string; step: number; plays: Map<number, number> } | null>(null);
  const seenEv = useRef<number | null>(null);
  if (!seen.current) { seen.current = { room: s.room.id, step: st.step, plays: new Map(st.players.map((x) => [x.seat, x.last_played?.step ?? -1])) }; seenEv.current = ev?.step ?? null; }
  const [skipFx, setSkipFx] = useState<number | null>(null);
  const sig = st.players.map((x) => `${x.seat}:${x.last_played?.step ?? -1}`).join('|');
  useEffect(() => {
    const previous = seen.current!;
    const gap = st.step - previous.step;
    if (previous.room !== s.room.id || gap < 0 || gap > 3) {
      seen.current = { room: s.room.id, step: st.step, plays: new Map(st.players.map((x) => [x.seat, x.last_played?.step ?? -1])) };
      setMotions([]); setSettledTop(p.top); return;
    }
    const plays = newYouKnowPlays(st.players, previous.plays);
    previous.step = st.step;
    const to = centerOf(discardRef.current);
    const items: Motion[] = [];
    if (to) for (const { seat, play } of plays) {
      const from = (seat === s.self_seat ? cardOrigins.current.get(play.card.id) : null) ?? handOf(seat);
      if (from) items.push({
        key: `play-${seat}-${play.step}`, kind: 'play', seat, card: play.card,
        borderColor: play.card.color === 'wild' ? play.color : undefined,
        from, to, delay: items.length * 160,
        bot: st.players.find((player) => player.seat === seat)?.is_bot ?? false,
        durationMs: st.players.find((player) => player.seat === seat)?.is_bot ? YOUKNOW_BOT_SLIDE_MS : YOUKNOW_SLIDE_MS,
      });
    }
    if (!items.length) { setSettledTop(p.top); return; }
    queueMotions(items);
    const top = p.top, room = s.room.id;
    const lastMotionMs = Math.max(...items.map((item) => item.durationMs + item.delay));
    later(() => { if (latestRoom.current === room && latestTop.current?.id === top?.id) setSettledTop(top); }, lastMotionMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, st.step, p.top?.id, s.room.id, reduced]);
  useEffect(() => {
    if (!ev || ev.step === seenEv.current) return;
    seenEv.current = ev.step;
    if (ev.skipped_seat == null || reduced) return;
    setSkipFx(ev.skipped_seat);
    const t = window.setTimeout(() => setSkipFx(null), 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev?.step]);

  // Draw/deal cue: only from authoritative public count increases and new own-hand IDs. Backs only.
  const base = useRef<{ room: string; step: number; counts: Map<number, number>; plays: Map<number, number>; ids: Set<string> } | null>(null);
  const [freshIds, setFreshIds] = useState<Set<string>>(() => new Set());
  const countSig = st.players.map((x) => `${x.seat}:${x.count}`).join('|') + '#' + p.hand.map((c) => c.id).join(',');
  useEffect(() => {
    const counts = new Map(st.players.map((x) => [x.seat, x.count]));
    const ids = new Set(p.hand.map((c) => c.id));
    const prev = base.current;
    base.current = { room: s.room.id, step: st.step, counts, plays: new Map(st.players.map((x) => [x.seat, x.last_played?.step ?? -1])), ids };
    // Seed (mount / layout switch / new room / resync gap): never replay history.
    if (!prev || prev.room !== s.room.id || st.step < prev.step || st.step - prev.step > 3) return;
    const add: Motion[] = [];
    const from = centerOf(drawRef.current);
    for (const x of st.players) {
      // Account for a play plus a missed-call penalty in the same update.
      const played = (x.last_played?.step ?? -1) > (prev.plays.get(x.seat) ?? -1) ? 1 : 0;
      const d = x.count - (prev.counts.get(x.seat) ?? x.count) + played;
      const to = handOf(x.seat);
      const bot = x.is_bot;
      if (d > 0 && from && to) for (let i = 0; i < Math.min(d, 4); i++) {
        add.push({ key: `draw-${x.seat}-${st.step}-${x.count}-${i}`, kind: 'draw', seat: x.seat, from, to,
          delay: i * YOUKNOW_DRAW_STAGGER_MS, bot, durationMs: bot ? YOUKNOW_BOT_SLIDE_MS : YOUKNOW_SLIDE_MS });
      }
    }
    const fresh = p.hand.filter((c) => !prev.ids.has(c.id)).map((c) => c.id);
    queueMotions(add);
    if (fresh.length) {
      setFreshIds(new Set(fresh));
      const freshMotionMs = Math.max(0, ...add.filter((motion) => motion.seat === s.self_seat).map((motion) => motion.durationMs + motion.delay));
      later(() => setFreshIds(new Set()), Math.max(YOUKNOW_SLIDE_MS, freshMotionMs) + 400);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countSig, st.step, s.room.id]);

  const Wrap = dir < 0 ? RotateCcw : RotateCw;
  const teammateHand = !p.spectator && !done ? getYouKnowTeammateHandContext(s) : null;
  const teammateCards = teammateHand && s.teammate_hand?.seat === teammateHand.teammateSeat
    ? s.teammate_hand.cards : null;

  const seatEl = (seat: number) => {
    const pl = st.players.find((x) => x.seat === seat)!;
    const row = s.seats.find((x) => x.seat === seat) as (MiniSeat & { avatar_url?: string | null }) | undefined;
    const pos = posOf.get(seat)!;
    const me = seat === s.self_seat;
    const isNow = seat === current, isNext = !isNow && seat === upNext;
    const isSkip = !done && skipped?.skipped_seat === seat;
    const last = pl.last_played;
    const seatAppearance = s.seats.find((x) => x.seat === seat);
    const outcome = st.results?.find((result) => result.seat === seat)?.outcome;
    const reaction = outcome === 'win' ? 'win' : outcome === 'loss' ? 'loss' : undefined;
    const lastText = pl.last_action?.action === 'pass' && (!last || pl.last_action.step > last.step)
      ? 'Pass' : last ? (last.card.color === 'wild' ? `${last.card.label} to ${last.color}` : `${last.color} ${last.card.label}`) : 'none';
    const team = row?.team ?? (teams ? seat % 2 : null);
    const away = row?.forfeited ? 'Left' : row?.connected === false && !pl.is_bot ? 'Offline' : null;
    const label = `${pl.name}${me ? ' (you)' : ''}${pl.is_bot ? ', bot' : ''}, ${pl.count} cards${reaction === 'win' ? ', won' : reaction === 'loss' ? ', lost' : ''}${isNow ? (p.pausing ? ', due next' : ', playing now') : ''}${isNext ? ', up next' : ''}${isSkip ? ', skipped' : ''}. Last action ${lastText}`;
    return <div key={seat} ref={(el) => { if (el) seats.current.set(seat, el); else seats.current.delete(seat); }} className={`ykat-seat pos-${pos}${isNow ? ' now' : ''}${isNext ? ' next' : ''}${me ? ' me' : ''}${isSkip ? ' skip' : ''}${skipFx === seat ? ' skip-fx' : ''}${team != null ? ` team-${team}` : ''}`}
      aria-label={label} data-testid={`yk-avatar-seat-${seat}`}>
      <div className="ykat-av-wrap">
        <Avatar name={pl.name} url={pl.is_bot ? null : row?.avatar_url} bot={pl.is_bot} borderKey={seatAppearance?.avatar_border} hatKey={seatAppearance?.avatar_hat} reaction={reaction} />
        <span className="ykat-count mono" data-testid={`text-yk-count-${seat}`}>{pl.count}</span>
        {isNow && <span className="ykat-tag">{p.pausing ? 'Due' : 'Now'}</span>}
      </div>
      <div className="ykat-info">
        <span className="ykat-name" title={pl.name}>{pl.name}{me ? ' (you)' : ''}</span>
        <span className="ykat-meta">
          {pl.is_bot && <span className="ykat-chip">Bot</span>}
          {row?.level != null && <span className="ykat-chip">Lv {row.level}</span>}
          {teams && team != null && <span className={`ykat-chip team t${team}`}>Team {team + 1}</span>}
          {away && <span className="ykat-chip warn">{away}</span>}
        </span>
        {!me && <span className="ykat-backs" aria-hidden="true">{Array.from({ length: Math.min(pl.count, 7) }).map((_, i) => <i key={i} />)}</span>}
        <span className={`mg-last-play ykat-last ${last && lastText !== 'Pass' ? `c-${last.color}` : 'empty'}`} data-testid={`text-avatar-last-played-${seat}`} title={lastText === 'Pass' ? `Passed · turn ${pl.last_action?.step}` : last ? `${last.card.name} · turn ${last.step}` : 'No last played card recorded'}>
          <small>Last:</small><strong>{lastText}</strong>
        </span>
      </div>
      {teammateHand?.teammateSeat === seat && <div className="ykat-teammate-hand" role="group" aria-label={`Team ${teammateHand.teamNumber} teammate hand${teammateCards ? `, ${teammateCards.length} cards` : ''}`} data-testid="yk-teammate-hand-inline">
        <span className="ykat-teammate-hand-label">Hand · {teammateCards?.length ?? pl.count}</span>
        {teammateCards && teammateCards.length > 0
          ? <div className="ykat-teammate-hand-cards" role="list" aria-label={`${teammateCards.length} face-up teammate cards`}>
            {teammateCards.map((card) => <div key={card.id} className="ykat-teammate-hand-card" role="listitem" title={`${card.color ?? 'Wild'} ${card.label} · ${card.name}`}>
              <CardView card={card} small />
            </div>)}
          </div>
          : <span className="ykat-teammate-hand-status" role="status">{teammateCards ? 'No cards' : 'Hand unavailable'}</span>}
      </div>}
      {isSkip && <span className="ykat-skipped" aria-hidden="true">SKIPPED</span>}
    </div>;
  };

  const others = rotated.filter((x) => x !== anchor);
  const showCall = p.hand.length === 2;
  const canDraw = p.ownTurn && !p.locked && !p.drawnMode && !p.spectator && !p.finished;
  return <div ref={boardRef} className={`ykat n${rotated.length}`} data-testid="yk-avatar-table">
    {p.matchDeadline && !done && <MatchClock deadline={p.matchDeadline} serverTime={p.serverTime} />}
    <div className="ykat-landscape-meta" aria-label={`Current colour ${p.activeColor || 'none'}; ${dir < 0 ? 'reversed' : 'clockwise'} direction`}>
      <span className={`ykb-ac c-${activeColorClass}`}>Colour: <strong>{p.activeColor || 'none'}</strong></span>
      <span className="ykat-dir"><Wrap size={12} aria-hidden="true" />{dir < 0 ? 'Reversed' : 'Clockwise'}</span>
    </div>
    <div className="ykat-ring">
      {others.map(seatEl)}
      <div className={`ykat-center ac-${activeColorClass}`} data-testid="yk-avatar-field">
        <div className={`ykat-orbit${dir < 0 ? ' rev' : ''}`} aria-hidden="true" />
        <YouKnowTurnArrow from={current != null ? posOf.get(current) ?? null : null} to={upNext != null ? posOf.get(upNext) ?? null : null} dir={dir} pausing={p.pausing} fromSeat={current} toSeat={upNext} />
        <div className="ykat-piles">
          <button type="button" className={`ykat-deck${canDraw ? ' can-draw' : ''}`} disabled={p.locked || p.drawnMode || p.spectator || p.finished} onClick={p.onDraw} aria-label={`${canDraw ? 'Your turn: draw a card' : 'Draw a card'}. ${st.deck_count} in deck`} data-testid="button-avatar-draw-pile">
            <span ref={drawRef} className="ykat-deck-stack"><CardView hidden small /></span>
            <span className="ykat-deck-label"><Layers size={12} aria-hidden="true" />{p.drawnMode ? 'Drawn' : 'Draw'} · <span className="mono">{st.deck_count}</span></span>
          </button>
          <div ref={discardRef} className="ykat-discard" data-testid="yk-avatar-discard">
            <div className={`ykb-frame ac-${activeColorClass}`}>
              <CardView card={settledTop} borderColor={settledTop?.color === 'wild' ? p.activeColor : undefined} />
            </div>
          </div>
          {p.showTurnClock !== false && <TurnClock deadline={st.deadline} serverTime={st.server_time} reviewUntil={p.pausing ? st.reveal_until : undefined} active={current != null} />}
        </div>
        <div className="ykat-center-meta">
          <span className={`ykb-ac c-${activeColorClass}`} data-testid="text-avatar-active-color">Colour: <strong>{p.activeColor || 'none'}</strong></span>
          <span className="ykat-dir" data-testid="text-avatar-direction"><Wrap size={12} aria-hidden="true" />{dir < 0 ? 'Reversed' : 'Clockwise'}</span>
        </div>
        <div className="ykat-notice" role="status" aria-live="polite" data-testid="text-avatar-turn-notice">
          {done ? 'Game finished'
            : skipped ? `${nameOf(skipped.actor)} · ${REASON[skipped.reason ?? 'skip'] ?? 'Skip'}: ${nameOf(skipped.skipped_seat)} skipped`
            : current != null ? `${p.pausing ? 'Due' : 'Now'}: ${nameOf(current)}` : null}
        </div>
      </div>
    </div>
    <section className={`ykat-hand-panel is-${p.handState}`} data-testid={`yk-avatar-hand-${p.handState}`} aria-label={`Your hand: ${p.badge}`}>
      <div className="ykat-self">
        {seatEl(anchor)}
        <span className={`mg-turn-badge is-${p.handState}`} role="status" aria-live="polite" data-testid="badge-avatar-yk-turn"><span className="mg-turn-dot" aria-hidden="true" /><strong>{p.badge}</strong><small>{p.badgeSub}</small></span>
      </div>
      <div className="ykat-actions">
        {showCall && <button type="button" className={`mg-call ykat-call${p.callOne ? ' on' : ''}`} aria-pressed={p.callOne} disabled={p.busy || p.spectator || p.finished} onClick={p.onToggleCall} data-testid="button-avatar-call-youknow"><strong>{p.callOne ? 'YouKnow called' : 'Call YouKnow'}</strong><small>{p.callOne ? 'Tap again to cancel' : 'Before your last card, or draw 2'}</small></button>}
        {p.ownTurn && p.drawnMode && <button type="button" className="btn secondary ykat-pass" disabled={p.locked} onClick={p.onPass} data-testid="button-avatar-pass">Pass</button>}
      </div>
      <span className="ykat-swipe-hint" data-testid="text-youknow-swipe-hint">Tap a legal card, or swipe it toward discard and release on the pile or halfway there.</span>
      {p.drawFourHint && <span className="ykat-rule-hint" role="note" data-testid="text-youknow-draw-four-rule">{p.drawFourHint}</span>}
      <div
        ref={handRef}
        className="ykat-hand"
        role="list"
        aria-label={`Cards in hand, ${p.hand.length}`}
        onPointerDown={onHandPointerDown}
        onPointerMove={onHandPointerMove}
        onPointerUp={onHandPointerUp}
        onPointerCancel={onHandPointerCancel}
        onLostPointerCapture={onHandPointerCancel}
        onClickCapture={onHandClickCapture}
      >
        {p.hand.map((c) => {
          const ok = p.isOk(c) && !p.locked;
          const color = c.color === 'wild' ? 'Wild' : c.color ? c.color[0]!.toUpperCase() + c.color.slice(1) : 'Color unknown';
          return <div key={c.id} data-card-id={c.id} ref={(el) => { if (el) cards.current.set(c.id, el); else cards.current.delete(c.id); }} role="listitem" className={`ykat-slot ${ok ? 'is-playable' : 'is-unplayable'}${p.selectedId === c.id ? ' is-selected' : ''}${freshIds.has(c.id) ? ' fresh' : ''}${draggingCardId === c.id ? ' is-dragging' : ''}`}>
            <CardView card={c} small playable={ok} dimmed={false} selected={p.selectedId === c.id} onClick={ok ? () => { const point = centerOf(cards.current.get(c.id)); if (point) cardOrigins.current.set(c.id, point); p.onTap(c); } : undefined} />
            <span className={`ykat-card-color${c.color ? ` c-${c.color}` : ''}`} data-testid={`text-hand-card-color-${c.id}`}>{color}</span>
          </div>;
        })}
        {p.hand.length === 0 && <span className="ykat-empty">{p.spectator ? 'Watching this table' : 'No cards in hand'}</span>}
      </div>
    </section>
    <div className="ykat-motion-layer" aria-hidden="true">
      <svg className="ykat-flight-trails" viewBox={`0 0 ${Math.max(1, boardRef.current?.offsetWidth ?? 1)} ${Math.max(1, boardRef.current?.offsetHeight ?? 1)}`} preserveAspectRatio="none">
        <defs>{motions.map((motion) => <marker key={motion.key} id={`ykat-flight-tip-${motion.key}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10Z" /></marker>)}</defs>
        {motions.map((motion) => <path key={motion.key} className={`ykat-flight-trail is-${motion.kind}`} d={`M ${motion.from.x} ${motion.from.y} L ${motion.to.x} ${motion.to.y}`} markerEnd={`url(#ykat-flight-tip-${motion.key})`} style={{ animationDelay: `${motion.delay}ms` }} />)}
      </svg>
      {motions.map((motion) => <div key={motion.key} className={`ykat-moving-card is-${motion.kind}${motion.bot ? ' is-bot' : ''}`} data-testid={`fx-yk-${motion.kind}-${motion.seat}`}
        style={{ left: motion.from.x, top: motion.from.y, '--dx': `${motion.to.x - motion.from.x}px`, '--dy': `${motion.to.y - motion.from.y}px`, '--motion-ms': `${motion.durationMs}ms`, animationDelay: `${motion.delay}ms` } as CSSProperties}>
        <span className="ykat-motion-label">{motion.kind === 'play' ? 'PLAYED' : 'DRAWN'}</span>
        <CardView card={motion.card} borderColor={motion.borderColor} hidden={motion.kind === 'draw'} small />
      </div>)}
    </div>
  </div>;
}
