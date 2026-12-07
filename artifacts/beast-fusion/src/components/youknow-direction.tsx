import { ArrowRight, Bot, RotateCcw, RotateCw } from 'lucide-react';
import type { PublicRoomState } from '@/lib/minigames-db';

const REASON: Record<string, string> = { skip: 'Skip card', draw2: 'Drew 2', draw4: 'Drew 4', reverse: 'Reverse (2 players)' };

/** Next seat after `from` following state.players order and direction, with wrap. */
export function nextSeat(order: number[], from: number | null, dir: number): number | null {
  if (from == null || order.length === 0) return null;
  const i = order.indexOf(from);
  if (i < 0) return null;
  return order[(i + (dir < 0 ? -1 : 1) + order.length) % order.length];
}

export function YouKnowDirection({ s, pausing }: { s: PublicRoomState; pausing: boolean }) {
  const st = s.state!;
  const dir = st.direction === -1 ? -1 : 1;
  const ev = st.turn_event ?? null;
  const finished = s.room.status !== 'active' || !!st.results?.length;
  const order = st.players.map((p) => p.seat);
  const current = finished ? null : st.current_seat;
  const upNext = finished ? null : nextSeat(order, current, dir);
  // Only show the skip that belongs to the latest action, never as a future rule.
  const skipped = ev && ev.skipped_seat != null && (ev.next_seat == null || ev.next_seat === st.current_seat) ? ev : null;
  // Visual order: rotate so the list starts at the actor (or current) and flows in play direction.
  const startSeat = skipped?.actor ?? current ?? order[0];
  const flow: number[] = [];
  let cur: number | null = startSeat ?? null;
  for (let k = 0; k < order.length && cur != null; k++) { flow.push(cur); cur = nextSeat(order, cur, dir); }
  const Wrap = dir < 0 ? RotateCcw : RotateCw;
  const nameOf = (seat: number | null) => st.players.find((p) => p.seat === seat)?.name ?? (seat == null ? '' : `Seat ${seat}`);
  const teamOf = (seat: number) => s.seats.find((x) => x.seat === seat)?.team;
  return <section className={`ykd${dir < 0 ? ' rev' : ''}`} aria-label="Turn order" data-testid="yk-direction">
    <div className="ykd-head">
      <span className="ykd-dir" data-testid="text-yk-direction"><Wrap size={13} aria-hidden="true" />{dir < 0 ? 'Reversed' : 'Clockwise'}</span>
      {finished ? <span className="ykd-note">Game finished</span>
        : skipped ? <span className="ykd-note" data-testid="text-yk-skip-reason">{nameOf(skipped.actor)} · {REASON[skipped.reason ?? 'skip'] ?? 'Skip'}: {nameOf(skipped.skipped_seat)} skipped</span>
        : pausing && current != null ? <span className="ykd-note">Review · {nameOf(current)} due</span> : null}
    </div>
    <ol className="ykd-flow" role="list" style={{ gridTemplateColumns: `repeat(${flow.length}, minmax(0, 1fr))` }}>
      {flow.map((seat, i) => {
        const p = st.players.find((x) => x.seat === seat)!;
        const isNow = seat === current;
        const isNext = !isNow && seat === upNext;
        const isSkip = !finished && skipped?.skipped_seat === seat;
        const team = teamOf(seat);
        return <li key={seat} className="ykd-item">
          <div className={`ykd-chip${isNow ? ' now' : ''}${isNext ? ' next' : ''}${isSkip ? ' skip' : ''}${seat === s.self_seat ? ' me' : ''}`} data-testid={`yk-dir-seat-${seat}`}
            aria-label={`${p.name}${seat === s.self_seat ? ' (you)' : ''}${isNow ? (pausing ? ', due next' : ', now') : ''}${isNext ? ', up next' : ''}${isSkip ? ', skipped' : ''}`}>
         <span className="ykd-tag">{isNow ? (pausing ? 'Due' : 'Now') : '\u00a0'}</span>
            <span className="ykd-name">{p.name}{seat === s.self_seat ? ' (you)' : ''}</span>
            <span className="ykd-meta">{p.is_bot && <Bot size={10} aria-hidden="true" />}{team != null && <span className={`ykd-team t${team}`}>T{team + 1}</span>}<span className="mono">{p.count}</span></span>
            {isSkip && <span className="ykd-skipped" aria-hidden="true">SKIPPED</span>}
          </div>
          {i < flow.length - 1 ? <ArrowRight className="ykd-arrow" size={16} aria-hidden="true" />
            : <span className="ykd-wrap" title={`Back to ${nameOf(flow[0])}`}><Wrap size={13} aria-hidden="true" /><small>{nameOf(flow[0])}</small></span>}
        </li>;
      })}
    </ol>
  </section>;
}
