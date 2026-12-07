import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'wouter';
import { ArrowLeft, Search } from 'lucide-react';
import type { CosmeticsState, CosmeticKind } from '@/lib/cosmetics-db';
import { CosmeticSwatch, KIND_LABEL, isAnimatedStyle } from './cosmetics';
import './cosmetic-style-gallery.css';

const kinds: CosmeticKind[] = ['border', 'sticker', 'name_color', 'name_outline', 'footer_color', 'particle'];
const kindPlural: Record<CosmeticKind, string> = {
  border: 'Borders', sticker: 'Stickers', name_color: 'Name colors',
  name_outline: 'Name outlines', footer_color: 'Card footer colors', particle: 'Particle effects',
};

/** Read-only catalog: no equip or inventory mutations from this gallery. */
export function CosmeticStyleGallery({ state, close }: { state: CosmeticsState; close: () => void }) {
  const [kind, setKind] = useState<CosmeticKind | 'all' | 'animated'>('all');
  const [search, setSearch] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const owned = useMemo(() => new Set([
    ...state.items.map(i => i.key),
    ...state.free_name_outlines.map(i => i.key),
  ]), [state.items, state.free_name_outlines]);
  const free = useMemo(() => new Set(state.free_name_outlines.map(i => i.key)), [state.free_name_outlines]);
  const styles = useMemo(() => state.catalog.filter(s =>
    (kind === 'all' || (kind === 'animated' ? isAnimatedStyle(s.kind, s.key) : s.kind === kind)) && s.name.toLowerCase().includes(search.trim().toLowerCase())
  ).sort((a,b) => kinds.indexOf(a.kind)-kinds.indexOf(b.kind) || a.name.localeCompare(b.name)), [state.catalog, kind, search]);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if (e.key !== 'Tab') return;
      const controls = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input,a[href]');
      if (!controls?.length) return;
      const first = controls[0], last = controls[controls.length-1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', onKey); if (opener?.isConnected) opener.focus(); };
  }, [close]);
  return createPortal(<div className="cz-gallery-overlay" onClick={close}>
    <div ref={panel} className="panel cz-style-gallery" role="dialog" aria-modal="true" aria-labelledby="cz-gallery-title" onClick={e => e.stopPropagation()} data-testid="dialog-all-styles">
      <div className="cz-gallery-head"><div><div className="eyebrow">Collectible cosmetics</div><h2 id="cz-gallery-title">All available styles</h2></div>
        <button ref={closeButton} type="button" className="btn secondary" onClick={close} aria-label="Back to collection" data-testid="button-close-all-styles"><ArrowLeft size={16} />Back</button>
      </div>
       <p className="row-sub">Preview every border, sticker, name style, footer color, and particle effect, including styles you haven't found. This gallery does not change your card or unlock items.</p>
       <p className="row-sub">Find styles through <Link href="/minigames/care" onClick={close} className="text-link">Care Den exploration</Link>. Longer trips have better cosmetic chances; see the <Link href="/odds" onClick={close} className="text-link">reward odds</Link>. Black and white name outlines are free and reusable on every card.</p>
      <div className="cz-filters" role="group" aria-label="Style category">
        {(['all', ...kinds, 'animated'] as const).map(k => <button key={k} type="button" className={`cz-filter ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)} data-testid={`filter-gallery-${k}`}>
            {k === 'all' ? 'All styles' : k === 'animated' ? 'Animated' : kindPlural[k]} · {state.catalog.filter(s => k === 'all' || (k === 'animated' ? isAnimatedStyle(s.kind, s.key) : s.kind === k)).length}
        </button>)}
      </div>
      <label className="cz-gallery-search"><Search size={16} /><input className="input" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search available styles" placeholder="Search styles…" data-testid="input-gallery-search" /></label>
      <p className="row-sub" role="status" data-testid="text-gallery-count">{styles.length} shown · {owned.size}/{state.catalog.length} styles owned</p>
      {styles.length ? <div className="cz-gallery-grid">{styles.map(s => <article key={s.key} className="cz-style-tile" data-testid={`style-gallery-${s.key}`}>
        <CosmeticSwatch kind={s.kind} styleKey={s.key} />
        <strong>{s.name}</strong><span className="row-sub">{KIND_LABEL[s.kind]}{isAnimatedStyle(s.kind, s.key) ? ' · Animated' : ''}</span>
         <span className={`cz-style-status ${owned.has(s.key) ? 'owned' : ''}`} data-testid={`style-status-${s.key}`}>{free.has(s.key) ? 'Free · unlimited' : owned.has(s.key) ? 'Owned' : 'Not found yet'}</span>
      </article>)}</div> : <div className="empty-state">No styles match this search.</div>}
    </div>
  </div>, document.body);
}
