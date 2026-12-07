import { Link } from 'wouter';
import { RefreshCw } from 'lucide-react';
import { RaidArt } from './raid-art';
import { fmtLeft, useNow, useRaidState } from '@/lib/raid-ui';
import '@/pages/raid.css';

export function RaidHomePreview() {
  const { state, error, loading, offset, reload } = useRaidState(null, 0);
  const now = useNow(offset);
  const ev = state?.event ?? null;
  if (loading && !state) return <div className="hero-visual raid-home" data-testid="home-raid-preview" aria-busy="true"><div className="raid-home-inner"><div className="eyebrow">Weekly raid</div><div className="loading-shimmer" style={{ height: 40, opacity: .4 }} /></div></div>;
  if (error && !state) return <div className="hero-visual raid-home" data-testid="home-raid-preview"><div className="raid-home-inner" role="alert" data-testid="error-home-raid"><div className="eyebrow">Weekly raid</div><h3>Raid board unavailable</h3><p style={{ margin: 0, fontSize: 12, opacity: .8 }}>{error}</p><div className="raid-home-meta"><button className="btn secondary" onClick={() => void reload()} data-testid="button-home-raid-retry"><RefreshCw size={14} />Retry</button><Link href="/raid" className="raid-tag" data-testid="link-home-raid">Open raid page</Link></div></div></div>;
  if (!ev) return <Link href="/raid" className="hero-visual raid-home" data-testid="home-raid-preview" aria-label="Weekly raid. No event running. Open raid page"><div className="raid-home-inner"><div className="eyebrow">Weekly raid</div><h3>{state?.upcoming ? 'Next raid approaching' : 'No raid this week'}</h3><div className="raid-home-meta"><span className="raid-tag raid-home-status" data-testid="text-home-raid-status">{state?.upcoming ? `Starts in ${fmtLeft(new Date(state.upcoming.starts_at).getTime() - now)}` : 'Check back Monday midnight Eastern'}</span></div></div></Link>;
  const start = new Date(ev.starts_at).getTime(), end = new Date(ev.ends_at).getTime();
  const status = ev.status === 'settled' ? 'Settled' : now < start ? `Starts in ${fmtLeft(start - now)}` : now >= end ? 'Closing, settling rewards' : `${fmtLeft(end - now)} left`;
  return <Link href="/raid" className={`hero-visual raid-home${ev.status !== 'settled' ? ' raid-home-burning' : ''}`} data-testid="home-raid-preview" aria-label={`Weekly raid: ${ev.boss.name}. ${ev.total_damage.toLocaleString()} total damage. ${status}. Open raid page`}>
    <div className="raid-home-art" aria-hidden="true"><RaidArt path={ev.boss.image_path} label={ev.boss.name} fit="height" /></div>
    {ev.status !== 'settled' && <span className="raid-home-fire-border" aria-hidden="true" />}
    <div className="raid-home-inner">
      <div className="eyebrow">Weekly raid</div>
      <h3 data-testid="text-home-raid-boss">{ev.boss.name}</h3>
       <div className="raid-home-meta"><span className="raid-tag" data-testid="text-home-raid-damage">{ev.total_damage.toLocaleString()} dmg</span><span className="raid-tag raid-home-status" data-testid="text-home-raid-status">{status}</span>{ev.boosted_element && <span className="raid-tag boost">{ev.boosted_element} x2</span>}</div>
    </div>
  </Link>;
}
