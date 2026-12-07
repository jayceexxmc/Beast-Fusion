import { shouldReduceMotion } from '@/lib/motion-preference';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PlayerAvatar } from '@/components/player-avatar';
import type { PublicRoomState } from '@/lib/minigames-db';
import './youknow-victory.css';

type Phase = 'review' | 'celebrate' | 'leaving';
const REVIEW_MS = 900, CELEBRATE_MS = 3500, LEAVE_MS = 450;
const REDUCED_REVIEW_MS = 700, REDUCED_CELEBRATE_MS = 2600;
const CONFETTI = ['#f4c430', '#e8a317', '#fff1b8', '#cf3e38', '#308e62', '#317abf', '#f7dc6f'];

function prefersReduced() {
  return shouldReduceMotion();
}

/** Truthful winner from authoritative results + final public state. */
export function deriveVictory(s: PublicRoomState) {
  const st = s.state;
  if (!st) return { headline: 'Game over', sub: '', won: false, winners: [] };
  const results = st.results ?? [];
  const teams = s.room.mode === 'teams';
  const finisher = st.players.find((p) => p.count === 0)
    ?? [...st.players].filter((p) => p.last_played).sort((a, b) => (b.last_played!.step) - (a.last_played!.step))[0];
  const winRes = results.filter((r) => r.outcome === 'win');
  const firstRes = results.find((r) => r.place === 1);
  const finisherWon = finisher && (finisher.count === 0) && (!results.length || winRes.some((r) => r.seat === finisher.seat) || firstRes?.seat === finisher.seat);
  const seat = finisherWon ? finisher!.seat : firstRes?.seat ?? (winRes.length === 1 ? winRes[0].seat : null);
  const player = seat != null ? st.players.find((p) => p.seat === seat) : undefined;
  if (!player) return { headline: 'Game over', sub: 'The final card is down. Results are ready.', won: false, winners: [] };
  const name = player.name.replace(/\s*\(Left · Bot\)$/, '');
  const me = seat === s.self_seat;
  const team = teams
    ? (results.find((r) => r.seat === seat)?.team ?? s.seats.find((x) => x.seat === seat)?.team ?? seat! % 2)
    : null;
  const myTeamWon = teams && s.self_seat != null && team === s.self_seat % 2;
  const sub = teams
    ? `Team ${team! + 1} wins${me ? ' · you went out first' : myTeamWon ? ' · your team takes it' : ''}`
    : me ? 'You emptied your hand first' : `${player.is_bot ? 'Bot ' : ''}emptied their hand first`;
  const winnerSeats = teams && team != null
    ? s.seats.filter((x) => (x.team ?? x.seat % 2) === team && !x.forfeited).map((x) => x.seat)
    : [seat!];
  const winners = winnerSeats.flatMap((winnerSeat) => {
    const winner = st.players.find((x) => x.seat === winnerSeat);
    if (!winner) return [];
    const profile = s.seats.find((x) => x.seat === winnerSeat);
    return [{
      seat: winnerSeat,
      name: winner.name.replace(/\s*\(Left · Bot\)$/, ''),
      isBot: winner.is_bot,
      avatarUrl: profile?.avatar_url ?? null,
      avatarBorder: profile?.avatar_border ?? null,
      avatarHat: profile?.avatar_hat ?? null,
    }];
  });
  return { headline: `${name} Won!`, sub, won: true, winners };
}

export function YouKnowVictory({ s, onDone }: { s: PublicRoomState; onDone: () => void }) {
  const doneRef = useRef(onDone); doneRef.current = onDone;
  const [reduced] = useState(prefersReduced);
  const [phase, setPhase] = useState<Phase>('review');
  const sentinel = useRef<HTMLSpanElement>(null);
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const continueBtn = useRef<HTMLButtonElement>(null);
  const timers = useRef<number[]>([]);
  const finished = useRef(false);
  const complete = () => { if (finished.current) return; finished.current = true; doneRef.current(); };
  // Freeze the message at first render: duplicate snapshots never restart or alter it.
  const [v] = useState(() => deriveVictory(s));

  // Inside native/virtual fullscreen: mount in the (possibly rotated) frame. Otherwise: body, outside animated page.
  useLayoutEffect(() => {
    const find = () => {
      const frame = sentinel.current?.closest('.gsf-expanded')?.querySelector<HTMLElement>(':scope > .gsf-frame') ?? null;
      setContainer((c) => (c === (frame ?? document.body) ? c : frame ?? document.body));
    };
    find();
    const host = sentinel.current?.closest('.gsf-shell');
    if (!host) return;
    const mo = new MutationObserver(find);
    mo.observe(host, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    const review = reduced ? REDUCED_REVIEW_MS : REVIEW_MS;
    const show = reduced ? REDUCED_CELEBRATE_MS : CELEBRATE_MS;
    timers.current.push(window.setTimeout(() => setPhase('celebrate'), review));
    timers.current.push(window.setTimeout(() => setPhase('leaving'), review + show));
    timers.current.push(window.setTimeout(complete, review + show + (reduced ? 0 : LEAVE_MS)));
    return () => { timers.current.forEach((t) => window.clearTimeout(t)); timers.current = []; };
  }, [reduced]);

  const pieces = useMemo(() => Array.from({ length: 42 }, (_, i) => {
    const r = (n: number) => ((Math.sin((i + 1) * n) + 1) / 2);
    return { left: `${(r(12.9898) * 100).toFixed(1)}%`, delay: `${(r(78.233) * 1.4).toFixed(2)}s`, dur: `${(2.4 + r(3.7) * 1.6).toFixed(2)}s`,
      drift: `${Math.round((r(9.1) - .5) * 120)}px`, spin: `${Math.round(360 + r(5.3) * 540)}deg`, color: CONFETTI[i % CONFETTI.length], wide: i % 3 === 0 };
  }), []);

  const skip = () => { if (phase === 'leaving') return; setPhase('leaving'); timers.current.push(window.setTimeout(complete, reduced ? 0 : 250)); };
  useEffect(() => { if (phase === 'celebrate') continueBtn.current?.focus({ preventScroll: true }); }, [phase]);

  const overlay = phase === 'review'
    ? <div className="ykv-review" role="status" aria-live="polite" data-testid="yk-victory-final-discard">Final card played</div>
    : <div className={`ykv ${phase === 'leaving' ? 'out' : ''} ${reduced ? 'reduced' : ''} ${container && container !== document.body ? 'in-frame' : ''}`} data-testid="yk-victory-overlay">
      {v.won && !reduced && <div className="ykv-confetti" aria-hidden="true" data-testid="yk-victory-confetti">
        {pieces.map((p, i) => <i key={i} className={p.wide ? 'w' : ''} style={{ left: p.left, background: p.color, animationDelay: p.delay, animationDuration: p.dur, ['--drift' as string]: p.drift, ['--spin' as string]: p.spin }} />)}
      </div>}
      <div className="ykv-card" role="status" aria-live="assertive">
        {v.won && v.winners.length > 0 && <div className="ykv-winners" role="list" aria-label="Winning players" data-testid="yk-victory-winners">
          {v.winners.map((winner) => <div className="ykv-winner" role="listitem" key={winner.seat} data-testid={`yk-victory-winner-${winner.seat}`}>
            <PlayerAvatar
              name={winner.name}
              imageUrl={winner.avatarUrl}
              borderKey={winner.avatarBorder}
              hatKey={winner.avatarHat}
              reaction="win"
              size={68}
              className="ykv-winner-avatar"
              bot={winner.isBot}
              responsive
              eagerImage
            />
            <span className="ykv-winner-name">{winner.name}</span>
          </div>)}
        </div>}
        <h2 className={`ykv-title${v.won ? '' : ' plain'}`} data-testid="text-yk-victory">{v.headline}</h2>
        {v.sub && <p className="ykv-sub" data-testid="text-yk-victory-sub">{v.sub}</p>}
        <button ref={continueBtn} type="button" disabled={phase === 'leaving'} className="ykv-continue" onClick={skip} data-testid="button-yk-victory-continue">View results</button>
      </div>
    </div>;

  return <>
    <span ref={sentinel} hidden />
    {container && createPortal(overlay, container)}
  </>;
}
