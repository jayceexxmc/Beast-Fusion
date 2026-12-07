import { useEffect, useRef, useState } from 'react';

export type ArrowPos = 'bottom' | 'top' | 'left' | 'right';
const ANGLE: Record<ArrowPos, number> = { right: 0, bottom: 90, left: 180, top: 270 };

/** Arc from the current seat's side of the table to the next seat's side, sweeping in actual play direction. */
export function YouKnowTurnArrow({ from, to, dir, pausing, fromSeat, toSeat }: { from: ArrowPos | null; to: ArrowPos | null; dir: 1 | -1; pausing: boolean; fromSeat: number | null; toSeat: number | null }) {
  const box = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current?.parentElement; if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { w, h } = size;
  let path = '', head = '';
  if (from && to && w > 40 && h > 40) {
    const cx = w / 2, cy = h / 2, rx = w / 2 - 7, ry = h / 2 - 7;
    const a0 = ANGLE[from];
    let span = (((ANGLE[to] - a0) * dir) % 360 + 360) % 360;
    if (span === 0) span = 330; // same seat plays again (two-player special turn)
    const pad = Math.min(16, span / 5);
    const start = a0 + dir * pad, sweep = span - pad * 2;
    const pt = (deg: number) => { const r = (deg * Math.PI) / 180; return [cx + rx * Math.cos(r), cy + ry * Math.sin(r)] as const; };
    const steps = Math.max(8, Math.round(sweep / 4));
    const pts: (readonly [number, number])[] = [];
    for (let i = 0; i <= steps; i++) pts.push(pt(start + dir * (sweep * i) / steps));
    path = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
    const [ex, ey] = pts[pts.length - 1], [px, py] = pts[pts.length - 2];
    const len = Math.hypot(ex - px, ey - py) || 1, ux = (ex - px) / len, uy = (ey - py) / len;
    const s = 13;
    const tip = [ex + ux * s * 0.6, ey + uy * s * 0.6];
    const l = [ex - ux * s * 0.6 - uy * s * 0.7, ey - uy * s * 0.6 + ux * s * 0.7];
    const r = [ex - ux * s * 0.6 + uy * s * 0.7, ey - uy * s * 0.6 - ux * s * 0.7];
    head = `M${tip[0]} ${tip[1]} L${l[0]} ${l[1]} L${r[0]} ${r[1]} Z`;
  }
  return <svg ref={box} className={`ykat-arrow${pausing ? ' due' : ''}${dir < 0 ? ' rev' : ''}`} width={w || 1} height={h || 1} viewBox={`0 0 ${w || 1} ${h || 1}`}
    aria-hidden="true" data-testid="yk-avatar-direction-arrow" data-from={from ?? ''} data-to={to ?? ''} data-dir={dir < 0 ? 'reversed' : 'clockwise'} data-from-seat={fromSeat ?? ''} data-next-seat={toSeat ?? ''} data-pausing={pausing ? 'true' : 'false'}>
    {path && <><path className="ykat-arrow-shadow" d={path} /><path className="ykat-arrow-line" d={path} /><path className="ykat-arrow-head" d={head} /></>}
  </svg>;
}
