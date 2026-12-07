import { shouldReduceMotion } from '@/lib/motion-preference';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Clock3, Heart, Sparkles, Wifi } from 'lucide-react';
import { Link } from 'wouter';
import { SpecimenCard } from '@/components/specimen-card';
import {
  loadDailyFusionDiscoveries,
  setDailyFusionHeart,
  subscribeDailyFusionDiscoveries,
  type DailyFusionDiscovery,
} from '@/lib/daily-fusion-discoveries-db';
import './daily-fusion-discovery-banner.css';

function utcTime(value: string) {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short' }).format(new Date(value));
}

export function FusionDiscoveryTile({
  discovery,
  pending,
  onHeart,
}: {
  discovery: DailyFusionDiscovery;
  pending: boolean;
  onHeart: (discovery: DailyFusionDiscovery) => void;
}) {
  const artSeed = discovery.art_seed ?? [...discovery.id].reduce((seed, char) => Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0, 2166136261);
  return <div className="daily-fusion-tile" data-testid={`tile-daily-fusion-${discovery.id}`}>
    <SpecimenCard
      item={{
        id: discovery.id,
        name: discovery.name,
        element: discovery.element,
        secondary_element: discovery.secondary_element,
        rarity: discovery.rarity,
        category: 'Fusion',
        species: discovery.species || discovery.name,
        art_seed: artSeed,
        power: discovery.power,
        copies: 1,
        shared_image_path: discovery.shared_image_path,
      }}
      credits={<span>Discovered by <strong>{discovery.founder_username}</strong></span>}
      status={<span className="daily-fusion-time"><Clock3 size={12} />{utcTime(discovery.discovered_at)}</span>}
      artOverlay={<span className="daily-fusion-sparkle-overlay" aria-hidden="true"><i>✦</i><i>✧</i><i>✦</i><i>✧</i><i>✦</i></span>}
      artFit="cover"
      testId={`card-daily-fusion-${discovery.id}`}
    />
    <button
      className={`daily-fusion-heart${discovery.hearted_by_me ? ' is-active' : ''}`}
      type="button"
      aria-pressed={discovery.hearted_by_me}
      aria-label={`${discovery.hearted_by_me ? 'Unlike' : 'Heart'} ${discovery.name}. ${discovery.heart_count} ${discovery.heart_count === 1 ? 'heart' : 'hearts'}.`}
      disabled={pending}
      onClick={() => onHeart(discovery)}
      data-testid={`button-daily-fusion-heart-${discovery.id}`}
    >
      <Heart size={17} fill={discovery.hearted_by_me ? 'currentColor' : 'none'} />
      <span>{discovery.heart_count.toLocaleString()}</span>
    </button>
  </div>;
}

export function DailyFusionDiscoveryBanner({ userId }: { userId: string }) {
  const [items, setItems] = useState<DailyFusionDiscovery[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [connected, setConnected] = useState(false);
  const [paused, setPaused] = useState(false);
  const [pendingHearts, setPendingHearts] = useState<Set<string>>(() => new Set());
  const [reactionError, setReactionError] = useState(false);
  const pendingHeartIds = useRef(new Set<string>());
  const generation = useRef(0);
  const rail = useRef<HTMLDivElement>(null);
  const firstId = items[0]?.id;

  useEffect(() => {
    const currentGeneration = ++generation.current;
    let alive = true;
    let timer: number | undefined;
    setLoading(true);
    setError(false);
    setConnected(false);
    setItems([]);
    setPendingHearts(new Set());
    pendingHeartIds.current.clear();
    setReactionError(false);
    const load = async () => {
      try {
        const next = await loadDailyFusionDiscoveries();
        if (alive) { setItems(next); setError(false); }
      } catch {
        if (alive) setError(true);
      } finally {
        if (alive) setLoading(false);
      }
    };
    const scheduleLoad = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { void load(); }, 250);
    };
    let unsubscribe: () => void = () => {};
    try {
      unsubscribe = subscribeDailyFusionDiscoveries(scheduleLoad, (active) => { if (alive) setConnected(active); });
    } catch {
      setConnected(false);
    }
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30_000);
    const onFocus = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('focus', onFocus);
    void load();
    return () => {
      alive = false;
      if (generation.current === currentGeneration) generation.current++;
      window.clearInterval(poll);
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('focus', onFocus);
      unsubscribe();
    };
  }, [userId]);

  useEffect(() => {
    if (firstId) rail.current?.scrollTo({ left: 0, behavior: 'smooth' });
  }, [firstId]);

  useEffect(() => {
    if (paused || items.length < 2 || shouldReduceMotion()) return;
    const interval = window.setInterval(() => {
      const node = rail.current;
      const first = node?.firstElementChild as HTMLElement | null;
      if (!node || !first || node.scrollWidth <= node.clientWidth + 4) return;
      const step = first.getBoundingClientRect().width + 14;
      if (node.scrollLeft + node.clientWidth >= node.scrollWidth - 8) node.scrollTo({ left: 0, behavior: 'smooth' });
      else node.scrollBy({ left: step, behavior: 'smooth' });
    }, 5_200);
    return () => window.clearInterval(interval);
  }, [items.length, paused]);

  const scroll = (direction: -1 | 1) => {
    const node = rail.current;
    const first = node?.firstElementChild as HTMLElement | null;
    if (node && first) node.scrollBy({ left: direction * (first.getBoundingClientRect().width + 14), behavior: 'smooth' });
  };

  const toggleHeart = async (discovery: DailyFusionDiscovery) => {
    if (pendingHeartIds.current.has(discovery.id)) return;
    const currentGeneration = generation.current;
    const active = !discovery.hearted_by_me;
    pendingHeartIds.current.add(discovery.id);
    setPendingHearts(new Set(pendingHeartIds.current));
    setReactionError(false);
    setItems(current => current.map(item => item.id === discovery.id ? {
      ...item,
      hearted_by_me: active,
      heart_count: Math.max(0, item.heart_count + (active ? 1 : -1)),
    } : item));
    try {
      const result = await setDailyFusionHeart(discovery.id, active);
      if (generation.current !== currentGeneration) return;
      setItems(current => current.map(item => item.id === discovery.id ? {
        ...item,
        hearted_by_me: result.hearted_by_me,
        heart_count: result.heart_count,
      } : item));
    } catch {
      if (generation.current !== currentGeneration) return;
      setReactionError(true);
      setItems(current => current.map(item => item.id === discovery.id ? {
        ...item,
        hearted_by_me: discovery.hearted_by_me,
        heart_count: discovery.heart_count,
      } : item));
      void loadDailyFusionDiscoveries().then(next => {
        if (generation.current === currentGeneration) setItems(next);
      }).catch(() => undefined);
    } finally {
      if (generation.current === currentGeneration) {
        pendingHeartIds.current.delete(discovery.id);
        setPendingHearts(new Set(pendingHeartIds.current));
      }
    }
  };

  const dateLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'America/New_York' }).format(new Date());
  return <section className="panel daily-fusion-banner" aria-labelledby="daily-fusions-heading" data-testid="panel-daily-fusion-discoveries">
    <div className="daily-fusion-header">
      <div>
        <div className="eyebrow"><Sparkles size={13} /> Discoveries · {dateLabel} Eastern</div>
        <h2 id="daily-fusions-heading">Today’s new fusions</h2>
        <p className="row-sub">The first fusion discoveries made today, shared across Beast Fusion.</p>
      </div>
      <div className="daily-fusion-controls">
        <span className={`daily-fusion-live ${connected ? 'is-live' : ''}`} aria-live="polite">
          <Wifi size={13} />{connected ? 'Live' : 'Connecting'}
        </span>
        <button className="icon-btn" type="button" aria-label="Scroll discoveries left" onClick={() => scroll(-1)} disabled={items.length < 2} data-testid="button-daily-fusions-prev"><ArrowLeft size={16} /></button>
        <button className="icon-btn" type="button" aria-label="Scroll discoveries right" onClick={() => scroll(1)} disabled={items.length < 2} data-testid="button-daily-fusions-next"><ArrowRight size={16} /></button>
      </div>
    </div>
    {error ? <div className="daily-fusion-empty" role="status">
      <p>The live discovery feed is temporarily unavailable.</p>
      <button className="btn secondary" type="button" onClick={() => void loadDailyFusionDiscoveries().then(setItems).then(() => setError(false)).catch(() => setError(true))}>Retry</button>
    </div> : loading ? <div className="daily-fusion-empty" aria-busy="true">Loading today’s discoveries…</div>
      : items.length ? <div className="daily-fusion-rail home-recent-card-rail" ref={rail} aria-label="Today’s fusion discoveries" aria-live="polite" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocusCapture={() => setPaused(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false); }} onTouchStart={() => setPaused(true)} onTouchEnd={() => setPaused(false)}>
        {items.map((item) => <FusionDiscoveryTile key={item.id} discovery={item} pending={pendingHearts.has(item.id)} onHeart={(discovery) => void toggleHeart(discovery)} />)}
      </div> : <div className="daily-fusion-empty" data-testid="text-no-daily-fusions">
        <Sparkles size={17} /><span>No fusion discoveries yet today. Your next creation could be the first.</span>
      </div>}
    <div className="daily-fusion-footer"><span>{reactionError ? <span role="status">Heart wasn’t saved. Try again.</span> : <>{items.length} {items.length === 1 ? 'discovery' : 'discoveries'} today</>}</span><Link href="/bestiary">Browse the Bestiary <ArrowRight size={13} /></Link></div>
  </section>;
}
