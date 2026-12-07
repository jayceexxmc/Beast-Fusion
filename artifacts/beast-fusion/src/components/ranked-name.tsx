import { useEffect, useState } from 'react';
import './ranked-name.css';

export function RankedName({ name, effect, temporaryEffect, temporaryUntil }: {
  name: string; effect?: string | null; temporaryEffect?: string | null; temporaryUntil?: string | null;
}) {
  const [clock, setClock] = useState(() => Date.now());
  const expiry = temporaryUntil ? Date.parse(temporaryUntil) : Number.NaN;
  useEffect(() => {
    if (!temporaryEffect || !Number.isFinite(expiry) || expiry <= Date.now()) return;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, expiry - Date.now() + 20));
    return () => window.clearTimeout(timer);
  }, [temporaryEffect, expiry]);
  const useTemporary = Boolean(temporaryEffect && Number.isFinite(expiry) && expiry > clock);
  const shownEffect = useTemporary ? temporaryEffect : effect;
  if (!shownEffect) return <span>{name}</span>;
  const cls = ['shimmer', 'pulse', 'wave'].find((key) => shownEffect.toLowerCase().includes(key)) ?? 'default';
  const hue = [...shownEffect].reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 0);
  const title = useTemporary && temporaryUntil
    ? `Temporary username effect until ${new Date(temporaryUntil).toLocaleDateString()}`
    : `Username effect: ${shownEffect}`;
  return <span className={`rk-name rk-fx-${cls}`} style={{ filter: `hue-rotate(${hue % 360}deg)`, animationDuration: `${2 + hue % 300 / 100}s` }} title={title}>{name}</span>;
}
