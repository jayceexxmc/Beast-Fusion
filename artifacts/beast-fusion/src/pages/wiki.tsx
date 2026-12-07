import { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { BookOpen, ChevronDown, Link2, Search, X } from 'lucide-react';
import { WIKI_ENTRIES, WIKI_CATEGORIES, type WikiEntry } from '@/lib/wiki-guide';
import { sortWikiCategories, sortWikiEntries } from '@/lib/wiki-order';
import './wiki.css';

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
const haystack = (e: WikiEntry) => norm([
  e.name, ...e.aliases, e.category, e.description,
  ...e.obtain.flatMap((o) => [o.place, o.details]),
  ...e.use.flatMap((u) => [u.place, u.details]),
  ...e.notes,
  ...(e.sections?.flatMap((section) => [section.title, ...section.items]) ?? []),
].join(' \n '));
const readHash = () => {
  try { return typeof window === 'undefined' ? '' : decodeURIComponent(window.location.hash.replace(/^#/, '')); }
  catch { return ''; }
};

export function WikiPage() {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('all');
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [target, setTarget] = useState('');
  const [copied, setCopied] = useState('');

  const indexed = useMemo(() => sortWikiEntries(WIKI_ENTRIES).map((e) => ({ e, h: haystack(e) })), []);
  const categories = useMemo(() => sortWikiCategories(WIKI_CATEGORIES), []);
  const catLabel = useMemo(() => Object.fromEntries(WIKI_CATEGORIES.map((c) => [c.id, c.label])), []);
  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const e of WIKI_ENTRIES) m[e.category] = (m[e.category] ?? 0) + 1;
    return m;
  }, []);

  const terms = norm(query).split(/\s+/).filter(Boolean);
  const results = indexed.filter(({ e, h }) => (cat === 'all' || e.category === cat) && terms.every((t) => h.includes(t))).map((x) => x.e);
  const searching = terms.length > 0;

  // Hash deep-link: reveal and scroll, even when filters would hide it.
  useEffect(() => {
    const go = () => {
      const id = readHash();
      if (!id || !WIKI_ENTRIES.some((e) => e.id === id)) return;
      setQuery(''); setCat('all'); setTarget(id);
      setOpen((s) => new Set(s).add(id));
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const el = document.getElementById(id);
        if (el) { el.scrollIntoView({ block: 'start' }); el.focus({ preventScroll: true }); }
      }));
    };
    go();
    window.addEventListener('hashchange', go);
    return () => window.removeEventListener('hashchange', go);
  }, []);

  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const reset = () => { setQuery(''); setCat('all'); };
  const share = async (id: string) => {
    const url = `${window.location.origin}${window.location.pathname}#${id}`;
    history.replaceState(null, '', `#${id}`);
    setTarget(id);
    try { await navigator.clipboard.writeText(url); setCopied(id); window.setTimeout(() => setCopied((c) => (c === id ? '' : c)), 1800); } catch { setCopied(''); }
  };

  return <div className="page-wrap wk-page">
    <header className="wk-hero">
      <div className="eyebrow"><BookOpen size={12} /> Field guide · {WIKI_ENTRIES.length} entries</div>
      <h1>The Beast Fusion Wiki</h1>
      <p className="subhead">Find resources, cosmetics, all current minigames, and guides to Complex Mode and Roguelite runs.</p>
      <p className="subhead">Possible rewards are not guaranteed drops. Current prize previews show the amounts and availability; admins can change configured rewards.</p>
      <div className="wk-search" role="search">
        <Search size={17} aria-hidden="true" />
        <label htmlFor="wk-q" className="wk-sr">Search the wiki</label>
        <input id="wk-q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search names, aliases, sources, uses, notes" autoComplete="off" data-testid="input-wiki-search" />
        {query && <button type="button" className="wk-clear" onClick={() => setQuery('')} aria-label="Clear search" data-testid="button-wiki-clear-search"><X size={15} /></button>}
      </div>
    </header>

    <nav className="wk-cats" aria-label="Wiki categories">
      {[{ id: 'all', label: 'All categories' }, ...categories].map((c) => <button key={c.id} type="button" aria-pressed={cat === c.id} className={`wk-cat ${cat === c.id ? 'on' : ''}`} onClick={() => setCat(c.id)} data-testid={`button-wiki-category-${c.id}`}>
        {c.label}<span>{c.id === 'all' ? WIKI_ENTRIES.length : counts[c.id] ?? 0}</span>
      </button>)}
    </nav>

    <p className="wk-count" role="status" aria-live="polite" data-testid="text-wiki-result-count">
      {results.length} {results.length === 1 ? 'entry' : 'entries'}{cat !== 'all' ? ` in ${catLabel[cat] ?? cat}` : ''}{searching ? ` matching "${query.trim()}"` : ''}
    </p>

    {results.length === 0 ? <div className="wk-empty" data-testid="wiki-empty">
      <h2>Nothing in the guide matches that.</h2>
      <p className="row-sub">Try a shorter word, a different spelling, or search across all categories.</p>
      <button type="button" className="btn secondary" onClick={reset} data-testid="button-wiki-reset">Reset search and filters</button>
    </div> : <ul className="wk-list">
      {results.map((e) => {
        const isOpen = searching || open.has(e.id);
        return <li key={e.id} id={e.id} tabIndex={-1} className={`wk-entry ${target === e.id ? 'target' : ''}`} data-testid={`wiki-entry-${e.id}`}>
          <div className="wk-head">
            <button type="button" className="wk-toggle" aria-expanded={isOpen} aria-controls={`${e.id}-body`} onClick={() => toggle(e.id)} data-testid={`button-wiki-toggle-${e.id}`}>
              <span className="wk-name">{e.name}</span>
              <span className="wk-tag">{catLabel[e.category] ?? e.category}</span>
              <ChevronDown size={16} className="wk-chev" aria-hidden="true" />
            </button>
            <button type="button" className="wk-share" onClick={() => void share(e.id)} aria-label={`Copy link to ${e.name}`} data-testid={`button-wiki-share-${e.id}`}>
              <Link2 size={14} /> <span>{copied === e.id ? 'Copied' : 'Link'}</span>
            </button>
          </div>
          <p className="wk-desc">{e.description}</p>
          {isOpen && <div className="wk-body" id={`${e.id}-body`}>
            {e.aliases.length > 0 && <p className="wk-alias"><b>Also called</b> {e.aliases.join(', ')}</p>}
            {e.image && <div className="wk-artwork"><img src={e.image.src} alt={e.image.alt} loading="lazy" /></div>}
            <div className="wk-cols">
              <Ways title="How to get it" items={e.obtain} kind="obtain" id={e.id} />
              <Ways title="How to use it" items={e.use} kind="use" id={e.id} />
            </div>
            {e.notes.length > 0 && <div className="wk-notes"><h3>Notes</h3><ul>{e.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></div>}
            {e.sections?.map((section) => <div className="wk-notes" key={section.title}>
              <h3>{section.title}</h3>
              <ul>{section.items.map((item, i) => <li key={`${section.title}-${i}`}>{item}</li>)}</ul>
            </div>)}
          </div>}
        </li>;
      })}
    </ul>}
  </div>;
}

function Ways({ title, items, kind, id }: { title: string; items: WikiEntry['obtain']; kind: string; id: string }) {
  return <section className={`wk-ways wk-${kind}`}>
    <h3>{title}</h3>
    {items.length === 0 ? <p className="row-sub">No listed {kind === 'use' ? 'uses' : 'sources'}.</p> : <ul>
      {items.map((w, i) => <li key={i}>
        <Link href={w.href} className="wk-place" data-testid={`link-wiki-${kind}-${id}-${i}`}>{w.place}</Link>
        <span>{w.details}</span>
      </li>)}
    </ul>}
  </section>;
}
