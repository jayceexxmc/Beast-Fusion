import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import './arena-hand.css';

/** A real scroll control: mobile browsers cannot auto-hide this hand indicator. */
export function ArenaHand({ children }: { children: ReactNode }) {
  const hand = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState({ position: 0, visible: 1, overflow: false });
  const [controlling, setControlling] = useState(false);
  const measure = useCallback(() => {
    const node = hand.current;
    if (!node) return;
    const max = Math.max(0, node.scrollWidth - node.clientWidth);
    const overflow = max > 1;
    const position = overflow ? Math.round(Math.max(0, Math.min(1, node.scrollLeft / max)) * 1000) : 0;
    const visible = overflow ? node.clientWidth / node.scrollWidth : 1;
    setMetrics(old => old.position === position && old.visible === visible && old.overflow === overflow
      ? old : { position, visible, overflow });
  }, []);
  useLayoutEffect(() => {
    const node = hand.current;
    if (!node) return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, [measure]);
  useLayoutEffect(measure, [children, measure]);
  return <div className="arena-hand-wrap">
    <div ref={hand} className="bt-hand" aria-label="Your cards; scroll horizontally for more" tabIndex={0} onScroll={measure}
      style={controlling ? { scrollSnapType: 'none' } : undefined}>{children}</div>
    <div className="arena-hand-meter" data-testid="arena-hand-meter">
      <span>{metrics.overflow ? 'Swipe cards or drag the bar to see your full hand' : 'Your full hand is visible'}</span>
      <input type="range" min={0} max={1000} step={1} value={metrics.position} disabled={!metrics.overflow}
        aria-label="Scroll battle hand" aria-valuetext={metrics.overflow ? `${Math.round(metrics.position / 10)}% through your hand` : 'All cards visible'}
        data-testid="slider-arena-hand" style={{ '--arena-hand-thumb': `${Math.max(7, metrics.visible * 100)}%` } as CSSProperties}
        onFocus={() => setControlling(true)} onBlur={() => setControlling(false)}
        onChange={event => {
          const node = hand.current;
          if (!node) return;
          node.scrollLeft = (node.scrollWidth - node.clientWidth) * Number(event.target.value) / 1000;
          measure();
        }} />
    </div>
  </div>;
}
