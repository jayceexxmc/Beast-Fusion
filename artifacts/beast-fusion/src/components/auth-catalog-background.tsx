import { useEffect, useMemo, useState } from 'react';
import { useGetAuthShowcase } from '@workspace/api-client-react';
import type { AuthShowcaseCard } from '@workspace/api-client-react';
import { pickAuthShowcaseCards } from '@/lib/auth-catalog-background-cards';
import './auth-catalog-background.css';

function MiniCard({ card }: { card: AuthShowcaseCard }) {
  const elements = [card.element, card.secondary_element, card.tertiary_element].filter(Boolean).join(' / ');
  return <div className={`acb-card acb-${card.rarity}${card.category === 'Fusion' ? ' acb-fusion' : ''}`}>
    <div className="acb-art"><img src={card.image_url} alt="" loading="lazy" decoding="async" draggable={false} /></div>
    <div className="acb-copy">
      <span className="acb-name">{card.name}</span>
      <span className="acb-meta"><span>{card.category === 'Fusion' ? 'Fusion' : card.rarity}</span><b>{card.power}</b></span>
      <span className="acb-el">{card.rarity} · {elements}</span>
    </div>
  </div>;
}

export function AuthCatalogBackground() {
  const [columnCount, setColumnCount] = useState(() => window.matchMedia('(max-width: 420px)').matches ? 7 : 8);
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 420px)');
    const update = () => {
      setColumnCount(narrow.matches ? 7 : 8);
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    narrow.addEventListener('change', update);
    window.addEventListener('resize', update);
    return () => {
      narrow.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  const { data, isError, refetch, isFetching } = useGetAuthShowcase({ query: { queryKey: ['/api/beast/auth-showcase'], staleTime: 5 * 60_000, retry: 1, refetchOnWindowFocus: false } });
  const columns = useMemo(() => {
    const picked = pickAuthShowcaseCards(data?.cards ?? []);
    if (!picked.length) return [];
    const cols: AuthShowcaseCard[][] = Array.from({ length: columnCount }, () => []);
    picked.forEach((c, i) => cols[i % columnCount].push(c));
    return cols.filter((c) => c.length);
  }, [data, columnCount]);
  const cardWidth = viewport.width <= 420
    ? (viewport.width - 32) / 7
    : viewport.width <= 700
      ? (viewport.width - 54) / 8
      : viewport.width <= 860
        ? Math.min(100, (viewport.width - 120) / 8)
        : Math.min(172, viewport.width * 0.1);
  const copyHeight = viewport.width <= 420 ? 48 : viewport.width <= 700 ? 50 : viewport.width <= 860 ? 54 : 72;
  const cardGap = viewport.width <= 420 ? 9 : viewport.width <= 860 ? 12 : 18;

  return <>
    <div className="acb-layer" aria-hidden="true" data-testid="auth-catalog-background">
      {columns.map((col, ci) => {
        const trackHeight = Math.max(viewport.height * 1.6, col.length * (cardWidth + copyHeight + cardGap));
        const duration = Math.max(18, 18 * (trackHeight - viewport.height) / (viewport.height * 0.6)) + ci * 2;
        return <div key={ci} className={`acb-col acb-col-${ci}`}>
          <div className="acb-track" style={{ height: `${trackHeight}px`, animationDuration: `${duration}s` }}>
            {col.map((card) => <MiniCard key={card.id} card={card} />)}
          </div>
        </div>;
      })}
      <div className="acb-vignette" />
    </div>
    {isError && <button type="button" className="acb-retry" onClick={() => void refetch()} disabled={isFetching} data-testid="button-retry-auth-showcase">
      {isFetching ? 'Loading catalog…' : 'Catalog art unavailable · Retry'}
    </button>}
  </>;
}
