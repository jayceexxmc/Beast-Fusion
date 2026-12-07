import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearch } from 'wouter';
import { ArrowLeft, ArrowRight, ImagePlus, Layers, Pencil, Plus, RefreshCw, Search, Shield, Trash2, X } from 'lucide-react';
import { lockPageScroll } from '@/lib/page-scroll-lock';
import { supabase, cardImageUrl, SHARED_ART_PREFIX, type ElementType, type Rarity } from '@/lib/beast-db';
import { ADMIN_PAGE_SIZE, ART_TYPES, adminApplyCommonsArt, adminCatalogFiltered, invalidateAdminCatalog, adminCommonsArtCatalog, adminCreateAnimal, adminRename, adminSetArt, adminUpdateAnimal, adminUpdateCard, adminRetireCard, discardFreshUpload, downloadCatalogArtForCrop, uploadSharedArt, useAdminStatus, validateArt, type AdminCatalogEntry, type AdminKind, type CommonsArtEntry, type CommonsAttribution } from '@/lib/admin-db';
import { reloadServerMemoryCatalog } from '@/lib/catalog-memory-api';
import { RarityBadge } from '@/components/card-traits';
import { AdminPlayerSupport } from '@/components/admin-player-support';
import { AdminRaffleGifts } from '@/components/admin-raffle-gifts';
import { AdminMessaging } from '@/components/admin-messaging';
import { AdminTrophyCatalog } from '@/components/admin-trophy-catalog';
import { AdminBackgrounds } from '@/components/admin-backgrounds';
import { AdminCatalogPresentation } from '@/components/admin-catalog-presentation';
import { AdminCrateEditor } from '@/components/admin-crate-editor';
import { AdminArtReviews, AdminVariantCatalogTab, AdminVariantManager, useAdminPendingArt } from '@/components/discovery-art';
import { RankedAdminPanel } from './ranked';
import { AdminRaid } from '@/components/admin-raid';
import { AdminRaidCatalog } from '@/components/admin-raid-catalog';
import { AdminCatalogArtSourcePicker, AdminCommonsArtImporter } from '@/components/admin-commons-art';
import { AdminFakimalCatalogTab } from '@/components/admin-fakimal-catalog';
import { BrushFrameIcon, QuickArtDialog } from '@/components/admin-quick-art';
import { AdminAvatarHats } from '@/components/admin-avatar-hats';
import { AdminCardStickers } from '@/components/admin-card-stickers';
import { AdminCardParticles } from '@/components/admin-card-particles';
import { AdminDevotionals } from '@/components/admin-devotionals';
import { AdminHealthPanel } from '@/components/admin-health-panel';
import { AdminBfaCropHistory } from '@/components/admin-bfa-crop-history';
import { AdminCommunityGoal } from '@/components/admin-community-goal';
import { ComplexAbilityPicker } from '@/components/complex-ability-picker';
import { COMPLEX_ABILITIES, type ComplexCardAbilityId } from '@/lib/complex-mode/rules';
import { AdminTreasureCatalog } from '@/components/treasures-ui';
import { AdminCardArtReports } from '@/components/admin-card-art-reports';
import { AdminLoginFeatures } from '@/components/admin-login-features';

type Notify = (text: string, tone?: 'error' | 'success') => void;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const KINDS: { id: AdminKind; label: string; note: string }[] = [
  { id: 'animal', label: 'Animals', note: 'Shared catalog species' },
  { id: 'fusion', label: 'Fusion recipes', note: 'Global recipe defaults' },
  { id: 'starter', label: 'Starter cards', note: 'The 12 system starters' },
];
const ELEMENTS: ElementType[] = ['Air', 'Water', 'Earth'];
const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'];
function catalogAbilityId(id?: string | null): ComplexCardAbilityId {
  if (id === 'none') return 'none';
  return COMPLEX_ABILITIES.find((ability) => ability.id === id)?.id ?? COMPLEX_ABILITIES[0].id;
}

function useUserId() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => { supabase?.auth.getUser().then(({ data }) => setId(data.user?.id ?? null)); }, []);
  return id;
}

export function AdminPage({ notify, onChanged }: { notify: Notify; onChanged: () => void }) {
  const userId = useUserId();
  const { admin, loading, error } = useAdminStatus(userId);
  if (!userId || loading) return <div className="page-wrap"><div className="loading-shimmer" /><p className="eyebrow" style={{ marginTop: 14 }}>Checking admin access...</p></div>;
  if (!admin) return <div className="page-wrap"><div className="empty-state" style={{ marginTop: 60 }}><div className="empty-mark"><Shield size={23} /></div><h3>Admin access required</h3><p>{error || 'Unlock admin tools from Settings with the admin password.'}</p><Link href="/settings" className="btn" data-testid="link-admin-settings">Go to Settings</Link></div></div>;
  return <AdminShell notify={notify} onChanged={onChanged} userId={userId} />;
}

function AdminShell({ notify, onChanged, userId }: { notify: Notify; onChanged: () => void; userId: string }) {
  const reviewId = new URLSearchParams(useSearch()).get('review');
  const artReportId = new URLSearchParams(useSearch()).get('art-report');
  const [area, setArea] = useState<'catalog' | 'fusion-catalog' | 'starter-catalog' | 'crates' | 'trophies' | 'treasures' | 'presentation' | 'commons-art' | 'avatar-hats' | 'card-stickers' | 'card-particles' | 'players' | 'gifting' | 'messaging' | 'backgrounds' | 'art' | 'art-reports' | 'ranked' | 'raid' | 'health' | 'devotionals' | 'community-goal' | 'login-features'>(artReportId ? 'art-reports' : reviewId ? 'art' : 'catalog');
  useEffect(() => { if (reviewId) setArea('art'); }, [reviewId]);
  useEffect(() => { if (artReportId) setArea('art-reports'); }, [artReportId]);
  const art = useAdminPendingArt();
  return <>
    <div className="ol-tabs" role="tablist" aria-label="Admin area" style={{ maxWidth: 1240, margin: '0 auto 16px' }}>
      <button role="tab" aria-selected={area === 'ranked'} className={`ol-tab ${area === 'ranked' ? 'on' : ''}`} onClick={() => setArea('ranked')} data-testid="admin-tab-ranked">Ranked prizes</button>
      <button role="tab" aria-selected={area === 'health'} className={`ol-tab ${area === 'health' ? 'on' : ''}`} onClick={() => setArea('health')} data-testid="admin-tab-health">System status</button>
      <button role="tab" aria-selected={area === 'login-features'} className={`ol-tab ${area === 'login-features' ? 'on' : ''}`} onClick={() => setArea('login-features')} data-testid="admin-tab-login-features">Login features</button>
      <button role="tab" aria-selected={area === 'community-goal'} className={`ol-tab ${area === 'community-goal' ? 'on' : ''}`} onClick={() => setArea('community-goal')} data-testid="admin-tab-community-goal">Community goal</button>
      <button role="tab" aria-selected={area === 'fusion-catalog'} className={`ol-tab ${area === 'fusion-catalog' ? 'on' : ''}`} onClick={() => setArea('fusion-catalog')} data-testid="admin-tab-fusion-catalog">Fusion recipes</button>
      <button role="tab" aria-selected={area === 'starter-catalog'} className={`ol-tab ${area === 'starter-catalog' ? 'on' : ''}`} onClick={() => setArea('starter-catalog')} data-testid="admin-tab-starter-catalog">Starter cards</button>
      <button role="tab" aria-selected={area === 'crates'} className={`ol-tab ${area === 'crates' ? 'on' : ''}`} onClick={() => setArea('crates')} data-testid="admin-tab-crates">Crate catalog</button>
      <button role="tab" aria-selected={area === 'trophies'} className={`ol-tab ${area === 'trophies' ? 'on' : ''}`} onClick={() => setArea('trophies')} data-testid="admin-tab-trophies">Trophy catalog</button>
      <button role="tab" aria-selected={area === 'treasures'} className={`ol-tab ${area === 'treasures' ? 'on' : ''}`} onClick={() => setArea('treasures')} data-testid="admin-tab-treasures">Treasure catalog</button>
      <button role="tab" aria-selected={area === 'presentation'} className={`ol-tab ${area === 'presentation' ? 'on' : ''}`} onClick={() => setArea('presentation')} data-testid="admin-tab-presentation">Catalog display</button>
      <button role="tab" aria-selected={area === 'commons-art'} className={`ol-tab admin-art-importer-tab ${area === 'commons-art' ? 'on' : ''}`} onClick={() => setArea('commons-art')} data-testid="admin-tab-commons-art">Art importer</button>
      <button role="tab" aria-selected={area === 'catalog'} className={`ol-tab ${area === 'catalog' ? 'on' : ''}`} onClick={() => setArea('catalog')} data-testid="admin-tab-catalog">Animal catalog</button>
      <button role="tab" aria-selected={area === 'avatar-hats'} className={`ol-tab ${area === 'avatar-hats' ? 'on' : ''}`} onClick={() => setArea('avatar-hats')} data-testid="admin-tab-avatar-hats">Avatar hats</button>
      <button role="tab" aria-selected={area === 'card-stickers'} className={`ol-tab ${area === 'card-stickers' ? 'on' : ''}`} onClick={() => setArea('card-stickers')} data-testid="admin-tab-card-stickers">Card stickers</button>
      <button role="tab" aria-selected={area === 'card-particles'} className={`ol-tab ${area === 'card-particles' ? 'on' : ''}`} onClick={() => setArea('card-particles')} data-testid="admin-tab-card-particles">Particle effects</button>
      <button role="tab" aria-selected={area === 'devotionals'} className={`ol-tab ${area === 'devotionals' ? 'on' : ''}`} onClick={() => setArea('devotionals')} data-testid="admin-tab-devotionals">Devotionals</button>
      <button role="tab" aria-selected={area === 'raid'} className={`ol-tab ${area === 'raid' ? 'on' : ''}`} onClick={() => setArea('raid')} data-testid="admin-tab-raid">Boss raid</button>
      <button role="tab" aria-selected={area === 'players'} className={`ol-tab ${area === 'players' ? 'on' : ''}`} onClick={() => setArea('players')} data-testid="admin-tab-players">Player support</button>
      <button role="tab" aria-selected={area === 'gifting'} className={`ol-tab ${area === 'gifting' ? 'on' : ''}`} onClick={() => setArea('gifting')} data-testid="admin-tab-gifting">Gifting users</button>
      <button role="tab" aria-selected={area === 'messaging'} className={`ol-tab ${area === 'messaging' ? 'on' : ''}`} onClick={() => setArea('messaging')} data-testid="admin-tab-messaging">Messaging</button>
      <button role="tab" aria-selected={area === 'backgrounds'} className={`ol-tab ${area === 'backgrounds' ? 'on' : ''}`} onClick={() => setArea('backgrounds')} data-testid="admin-tab-backgrounds">Backgrounds</button>
      <button role="tab" aria-selected={area === 'art-reports'} className={`ol-tab ${area === 'art-reports' ? 'on' : ''}`} onClick={() => setArea('art-reports')} data-testid="admin-tab-art-reports">Reported art</button>
      <button role="tab" aria-selected={area === 'art'} className={`ol-tab ${area === 'art' ? 'on' : ''}`} onClick={() => setArea('art')} data-testid="admin-tab-art">Art reviews{art.pending ? <span className="da-alert" data-testid="badge-admin-art-pending">{art.pending}</span> : null}</button>
    </div>
     {area === 'login-features' ? <AdminLoginFeatures userId={userId} notify={notify} /> : area === 'art-reports' ? <AdminCardArtReports notify={notify} focusId={artReportId} /> : area === 'treasures' ? <AdminTreasureCatalog userId={userId} notify={notify} /> : area === 'community-goal' ? <AdminCommunityGoal notify={notify} onOpenCatalog={catalog => setArea(catalog === 'trophy' ? 'trophies' : 'catalog')} /> : area === 'devotionals' ? <AdminDevotionals notify={notify} /> : area === 'health' ? <AdminHealthPanel /> : area === 'ranked' ? <RankedAdminPanel notify={notify} /> : area === 'crates' ? <AdminCrateEditor notify={notify} /> : area === 'trophies' ? <AdminTrophyCatalog notify={notify} onMessagePlayers={() => setArea('messaging')} /> : area === 'presentation' ? <AdminCatalogPresentation version={0} notify={notify} onChanged={onChanged} /> : area === 'commons-art' ? <AdminCommonsArtImporter notify={notify} onChanged={onChanged} /> : area === 'raid' ? <><AdminRaidCatalog notify={notify} /><AdminRaid notify={notify} /></> : area === 'art' ? <AdminArtReviews notify={notify} focusId={reviewId} onCount={() => void art.load()} onChanged={onChanged} /> : area === 'backgrounds' ? <AdminBackgrounds notify={notify} /> : area === 'messaging' ? <AdminMessaging notify={notify} /> : area === 'avatar-hats' ? <AdminAvatarHats userId={userId} notify={notify} /> : area === 'card-stickers' ? <AdminCardStickers userId={userId} notify={notify} /> : area === 'card-particles' ? <AdminCardParticles notify={notify} /> : area === 'catalog' ? <AdminConsole kind="animal" notify={notify} onChanged={onChanged} onManageRaid={() => setArea('raid')} /> : area === 'fusion-catalog' ? <AdminConsole kind="fusion" notify={notify} onChanged={onChanged} /> : area === 'starter-catalog' ? <AdminConsole kind="starter" notify={notify} onChanged={onChanged} /> : area === 'gifting' ? <AdminRaffleGifts notify={notify} /> :
      <div className="page-wrap"><div className="page-heading"><div><div className="eyebrow">Admin · player support</div><h1>Player support</h1><p className="subhead">Look up an explorer, review balances and collection, and make audited, reasoned grants. Every change is confirmed before it applies and can only apply once.</p></div><Link href="/settings" className="btn ghost" data-testid="link-admin-back-players"><ArrowLeft size={15} />Settings</Link></div><AdminPlayerSupport notify={notify} onChanged={onChanged} currentUserId={userId} /></div>}
  </>;
}

function AdminConsole({ kind, notify, onChanged, onManageRaid }: { kind: AdminKind; notify: Notify; onChanged: () => void; onManageRaid?: () => void }) {
  const [catalogTab, setCatalogTab] = useState<'animals' | 'variants' | 'fakimals'>('animals');
  const [sortBy, setSortBy] = useState<'name' | 'newest' | 'newest_art'>('name');
  const [removed, setRemoved] = useState(false);
  const [query, setQuery] = useState(''); const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageDraft, setPageDraft] = useState('1');
  const [elementFilter, setElementFilter] = useState<ElementType | ''>('');
  const [rarityFilter, setRarityFilter] = useState<Rarity | ''>('');
  const [entries, setEntries] = useState<AdminCatalogEntry[]>([]); const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const [editing, setEditing] = useState<AdminCatalogEntry | null>(null);
  const [creating, setCreating] = useState(false);
  const [variantsFor, setVariantsFor] = useState<AdminCatalogEntry | null>(null);
  const [standaloneVariantsOpen, setStandaloneVariantsOpen] = useState(false);
  const [deleting, setDeleting] = useState<AdminCatalogEntry | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const reqId = useRef(0);
  const artInput = useRef<HTMLInputElement>(null);
  const artTarget = useRef<AdminCatalogEntry | null>(null);
  const [quickArt, setQuickArt] = useState<{ entry: AdminCatalogEntry; file: File } | null>(null);
  const pickArt = (e: AdminCatalogEntry) => { artTarget.current = e; const el = artInput.current; if (el) { el.value = ''; el.click(); } };
  const onArtFile = (f?: File) => { const t = artTarget.current; if (!f || !t) return; const v = validateArt(f); if (v) { notify(v, 'error'); return; } setQuickArt({ entry: t, file: f }); };
  const load = useCallback(async () => {
    const my = ++reqId.current; setLoading(true); setError('');
    try { const res = await adminCatalogFiltered(kind, search, page, removed, kind === 'animal' ? elementFilter || null : null, kind === 'animal' ? rarityFilter || null : null, kind === 'animal' ? sortBy : 'name'); if (my !== reqId.current) return; setEntries(res?.entries ?? []); setTotal(res?.total ?? 0); }
    catch (e) { if (my === reqId.current) setError(errText(e)); }
    finally { if (my === reqId.current) setLoading(false); }
  }, [kind, search, page, removed, elementFilter, rarityFilter, sortBy]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const t = window.setTimeout(() => { setSearch(query.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [query]);
  const pages = Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE));
  useEffect(() => { if (!loading && page > pages) setPage(pages); }, [page, pages, loading]);
  useEffect(() => { setPageDraft(String(page)); }, [page]);
  const jumpToPage = (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(pageDraft);
    if (!Number.isInteger(target)) return;
    setPage(Math.max(1, Math.min(pages, target)));
  };
  const changed = (msg: string) => { invalidateAdminCatalog(); notify(msg, 'success'); void load(); onChanged(); };
  const reloadServerCatalog = async () => {
    setLoading(true);
    try { await reloadServerMemoryCatalog(); invalidateAdminCatalog(); await load(); }
    catch (e) { setError(errText(e)); setLoading(false); }
  };
  const catalogTitle = kind === 'animal' ? 'Animal catalog' : kind === 'fusion' ? 'Fusion recipe catalog' : 'Starter card catalog';
  const catalogDescription = kind === 'animal'
    ? "Names and art set here are global defaults for every player. A player's own uploaded art takes precedence. Original card names remain stored, while shared names appear throughout the game. Earlier shared art is kept for match history."
    : kind === 'fusion'
      ? 'Manage the shared defaults used by Fusion Lab recipes. Changes here apply to new fusions while preserving existing player cards and match history.'
      : 'Manage the 12 system starter cards new explorers receive. They can be renamed and given shared art, but are not part of the crate catalog.';
  const confirmDelete = async () => {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true); setDeleteError('');
    try { await adminRetireCard(deleting.identity, true); changed(`${deleting.name} deleted from the Bestiary and crate drops. Owned copies are preserved.`); setDeleting(null); }
    catch (e) { setDeleteError(errText(e)); }
    finally { setDeleteBusy(false); }
  };
  return <div className="page-wrap">
     <div className="page-heading"><div><div className="eyebrow">Admin · shared defaults</div><h1>{catalogTitle}</h1><p className="subhead">{catalogDescription}</p></div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><Link href="/settings" className="btn ghost" data-testid="link-admin-back"><ArrowLeft size={15} />Settings</Link>{kind === 'animal' && catalogTab === 'animals' && <><button className="btn secondary" onClick={() => setStandaloneVariantsOpen(true)} data-testid="button-admin-standalone-variants"><Layers size={15} />Standalone variants</button><button className="btn" onClick={() => setCreating(true)} data-testid="button-admin-create"><Plus size={15} />New animal</button></>}</div></div>
     {kind === 'animal' && <div className="ol-tabs" role="tablist" aria-label="Animal catalog content" style={{ marginBottom: 14 }}>
       <button role="tab" aria-selected={catalogTab === 'animals'} className={`ol-tab ${catalogTab === 'animals' ? 'on' : ''}`} onClick={() => setCatalogTab('animals')} data-testid="admin-catalog-tab-animals">Animals</button>
       <button role="tab" aria-selected={catalogTab === 'variants'} className={`ol-tab ${catalogTab === 'variants' ? 'on' : ''}`} onClick={() => setCatalogTab('variants')} data-testid="admin-catalog-tab-variants">Variant cards</button>
        <button role="tab" aria-selected={catalogTab === 'fakimals'} className={`ol-tab ${catalogTab === 'fakimals' ? 'on' : ''}`} onClick={() => setCatalogTab('fakimals')} data-testid="admin-catalog-tab-fakimals">Fakimals</button>
     </div>}
     {kind === 'animal' && catalogTab === 'variants'
       ? <AdminVariantCatalogTab notify={notify} onChanged={onChanged} onManageRaid={onManageRaid} />
        : kind === 'animal' && catalogTab === 'fakimals'
          ? <AdminFakimalCatalogTab notify={notify} onChanged={onChanged} />
       : <>
    <label className="ol-toggle" style={{ marginBottom: 14 }}><input type="checkbox" checked={removed} onChange={(e) => { setRemoved(e.target.checked); setPage(1); }} data-testid="toggle-admin-removed" /><span>Show removed cards (restore them here)</span></label>
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
      <label className="field" style={{ flex: '1 1 240px', margin: 0 }}><span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Search size={13} />Search {KINDS.find((k) => k.id === kind)?.note.toLowerCase()}</span><input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or identity" data-testid="input-admin-search" /></label>
      {kind === 'animal' && <>
        <label className="field" style={{ flex: '0 1 150px', margin: 0 }}><span>Element</span><select className="input" value={elementFilter} onChange={(e) => { setElementFilter(e.target.value as ElementType | ''); setPage(1); }} data-testid="select-admin-filter-element"><option value="">All elements</option>{ELEMENTS.map((element) => <option key={element} value={element}>{element}</option>)}</select></label>
        <label className="field" style={{ flex: '0 1 160px', margin: 0 }}><span>Rarity</span><select className="input" value={rarityFilter} onChange={(e) => { setRarityFilter(e.target.value as Rarity | ''); setPage(1); }} data-testid="select-admin-filter-rarity"><option value="">All rarities</option>{RARITIES.map((rarity) => <option key={rarity} value={rarity}>{rarity === 'mythical' ? 'Mythical' : rarity[0].toUpperCase() + rarity.slice(1)}</option>)}</select></label>
         <label className="field" style={{ flex: '0 1 160px', margin: 0 }}><span>Sort by</span><select className="input" value={sortBy} onChange={(e) => { setSortBy(e.target.value as 'name' | 'newest' | 'newest_art'); setPage(1); }} data-testid="select-admin-sort"><option value="name">Name (A–Z)</option><option value="newest">Newest card</option><option value="newest_art">Newest Art</option></select></label>
      </>}
      <span className="pill" data-testid="text-admin-total">{total.toLocaleString()} entries</span>
      <button type="button" className="btn secondary" disabled={loading} onClick={() => { void reloadServerCatalog(); }} data-testid="button-admin-reload-catalog"><RefreshCw size={15} />Reload catalog</button>
    </div>
     {pages > 1 && <nav aria-label="Catalog page selection" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
       <button type="button" className="icon-btn" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)} aria-label="Previous catalog page" data-testid="button-admin-top-prev"><ArrowLeft size={15} /></button>
       <label style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}><span className="row-sub">Jump to page</span><select className="select" value={page} disabled={loading} onChange={(event) => setPage(Number(event.target.value))} aria-label="Select catalog page" style={{ width: 'auto', minWidth: 100 }} data-testid="select-admin-page">
         {Array.from({ length: pages }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1} of {pages}</option>)}
       </select></label>
       <button type="button" className="icon-btn" disabled={page >= pages || loading} onClick={() => setPage(page + 1)} aria-label="Next catalog page" data-testid="button-admin-top-next"><ArrowRight size={15} /></button>
     </nav>}
    {kind === 'starter' && <div className="notice" style={{ marginBottom: 12 }}>Starter cards are the 12 system cards new explorers receive. They can be renamed and given shared art, but are not part of the crate catalog.</div>}
    {error ? <div className="notice error" role="alert" data-testid="error-admin-catalog"><strong>Could not load the catalog</strong><br />{error}<div style={{ marginTop: 10 }}><button className="btn secondary" onClick={() => void load()} data-testid="button-admin-retry"><RefreshCw size={15} />Retry</button></div></div>
      : loading ? <div className="grid">{[0, 1, 2, 3].map((i) => <div key={i} className="loading-shimmer" style={{ height: 64 }} />)}</div>
       : !entries.length ? <div className="empty-state"><div className="empty-mark"><Search size={22} /></div><h3>Nothing matches</h3><p>Try a different name or remove the filters.</p></div>
      : <div className="panel" style={{ padding: 6 }}>{entries.map((e) => <EntryRow key={e.identity} entry={e} onEdit={() => setEditing(e)} onVariants={() => setVariantsFor(e)} onDelete={() => { setDeleteError(''); setDeleting(e); }} onArt={() => pickArt(e)} />)}</div>}
    {pages > 1 && <form onSubmit={jumpToPage} style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
      <button type="button" className="icon-btn" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)} aria-label="Previous page" data-testid="button-admin-prev"><ArrowLeft size={15} /></button>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span className="row-sub">Page</span><input type="number" min={1} max={pages} step={1} value={pageDraft} onChange={(e) => setPageDraft(e.target.value)} aria-label={`Jump to page, 1 to ${pages}`} style={{ width: 72, textAlign: 'center' }} data-testid="input-admin-page-jump" /><span className="row-sub">of {pages}</span></label>
      <button type="submit" className="btn secondary" disabled={loading || !pageDraft} data-testid="button-admin-page-jump">Go</button>
      <button type="button" className="icon-btn" disabled={page >= pages || loading} onClick={() => setPage(page + 1)} aria-label="Next page" data-testid="button-admin-next"><ArrowRight size={15} /></button>
    </form>}
    {editing && <EditDialog entry={editing} close={() => setEditing(null)} done={(m) => { setEditing(null); changed(m); }} notify={notify} onChanged={onChanged} />}
    {variantsFor && <AdminVariantManager parentIdentity={variantsFor.identity} parentName={variantsFor.name} close={() => setVariantsFor(null)} notify={notify} onChanged={onChanged} />}
    {standaloneVariantsOpen && <AdminVariantManager parentIdentity={null} parentName="Standalone card variants" close={() => setStandaloneVariantsOpen(false)} notify={notify} onChanged={onChanged} />}
    {deleting && <Modal title={`Delete ${deleting.name} from the Bestiary?`} eyebrow="Catalog removal" close={() => { if (!deleteBusy) setDeleting(null); }}>
      <p>This card will disappear from the public Bestiary and crate drops, including new variants of this parent. Players keep their existing cards, decks, artwork, Care Den progress and history.</p>
      <p className="row-sub">You can restore it using “Show removed cards.”</p>
      {deleteError && <div className="notice error" role="alert">{deleteError}</div>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" className="btn secondary" disabled={deleteBusy} onClick={() => setDeleting(null)} data-testid="button-cancel-catalog-delete">Cancel</button>
        <button type="button" className="btn" disabled={deleteBusy} onClick={() => void confirmDelete()} data-testid="button-confirm-catalog-delete"><Trash2 size={16} />{deleteBusy ? 'Deleting…' : 'Delete from Bestiary'}</button>
      </div>
    </Modal>}
    <input ref={artInput} type="file" accept={ART_TYPES.join(',')} hidden tabIndex={-1} aria-hidden="true" onChange={(ev) => { onArtFile(ev.target.files?.[0]); ev.target.value = ''; }} data-testid="input-admin-quick-art-file" />
    {quickArt && <QuickArtDialog entry={quickArt.entry} file={quickArt.file} close={() => setQuickArt(null)} done={(m) => { setQuickArt(null); changed(m); }} />}
    {creating && <CreateDialog close={() => setCreating(false)} done={(m) => { setCreating(false); changed(m); }} />}
     </>}
  </div>;
}

function Thumb({ path, label, identity }: { path: string | null; label: string; identity: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  useEffect(() => { let a = true; setSrc(null); if (path) cardImageUrl(SHARED_ART_PREFIX + path).then((u) => { if (a) setSrc(u); }).catch(() => undefined); return () => { a = false; }; }, [path]);
  useEffect(() => { setPreviewError(false); }, [src]);
  return <>
    <button
      type="button"
      className="avatar"
      style={{ width: 48, height: 48, borderRadius: 12, flex: 'none', padding: 0, border: 0, cursor: path ? 'zoom-in' : 'default' }}
      onClick={() => { if (path) setPreviewOpen(true); }}
      disabled={!path}
      aria-label={path ? `Enlarge ${label} artwork` : `${label} has no shared artwork`}
      title={path ? 'Tap to enlarge artwork' : 'No shared artwork'}
      data-testid={`button-admin-preview-art-${identity}`}
    >
      {src ? <img src={src} alt="" /> : label.slice(0, 2).toUpperCase()}
    </button>
    {previewOpen && <Modal title={label} eyebrow="Animal artwork" close={() => setPreviewOpen(false)}>
      {src && !previewError
        ? <img
            src={src}
            alt={`${label} artwork`}
            onError={() => setPreviewError(true)}
            style={{ display: 'block', width: '100%', height: 'min(65dvh, 640px)', objectFit: 'contain', background: '#fff', borderRadius: 12 }}
            data-testid={`image-admin-preview-art-${identity}`}
          />
        : <p className="row-sub" role="status">{previewError ? 'Could not load this artwork.' : 'Loading artwork…'}</p>}
    </Modal>}
  </>;
}

function EntryRow({ entry, onEdit, onVariants, onDelete, onArt }: { entry: AdminCatalogEntry; onEdit: () => void; onVariants: () => void; onDelete: () => void; onArt: () => void }) {
  return <div className="match-row" data-testid={`row-admin-${entry.identity}`}>
    <Thumb path={entry.shared_image_path} label={entry.name} identity={entry.identity} />
    <div className="row-main" style={{ minWidth: 0 }}>
      <div className="row-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.name}</div>
      {entry.retired && <span className="pill">Removed from catalog</span>}
       {entry.exclusive && <span className="pill" title="Excluded from random rewards; available only through explicit admin rewards">Exclusive reward-only</span>}
      <div className="row-sub" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={entry.art_uploaded_at ? `Art uploaded ${new Date(entry.art_uploaded_at).toLocaleString()}` : undefined}>{[entry.element, entry.secondary_element].filter(Boolean).join('/')} · power {entry.power} · {entry.shared_image_path ? 'shared art' : 'procedural art'}{entry.art_uploaded_at ? ` · art uploaded ${new Date(entry.art_uploaded_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''} · <code style={{ fontSize: 10 }}>{entry.identity.length > 34 ? `${entry.identity.slice(0, 34)}...` : entry.identity}</code></div>
    </div>
    <RarityBadge rarity={entry.rarity as Rarity} compact />
    <button type="button" className="qa-trigger" onClick={onArt} aria-label={`Upload and crop shared art for ${entry.name}`} title="Upload shared art" data-testid={`button-admin-quick-art-${entry.identity}`}><BrushFrameIcon size={20} /></button>
    <button className="icon-btn" onClick={onVariants} aria-label={`Variants for ${entry.name}`} title="Cosmetic variants" data-testid={`button-admin-variants-${entry.identity}`}><Layers size={15} /></button>
    <button className="icon-btn" onClick={onEdit} aria-label={`Edit ${entry.name}`} data-testid={`button-admin-edit-${entry.identity}`}><Pencil size={15} /></button>
    {!entry.retired && <button type="button" className="icon-btn" onClick={onDelete} aria-label={`Delete ${entry.name} from Bestiary`} title="Delete from Bestiary" data-testid={`button-admin-delete-${entry.identity}`}><Trash2 size={15} /></button>}
  </div>;
}

function Modal({ title, eyebrow, close, children }: { title: string; eyebrow: string; close: () => void; children: React.ReactNode }) {
  useEffect(() => lockPageScroll(), []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [close]);
  return createPortal(<div role="dialog" aria-modal="true" aria-label={title} onClick={close} style={{ position: 'fixed', inset: 0, zIndex: 80, background: '#1a2b2499', display: 'grid', placeItems: 'center', padding: 14, overflowY: 'auto' }}>
    <div className="panel" onClick={(e) => e.stopPropagation()} style={{ width: 'min(520px,100%)', maxHeight: '92dvh', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 10 }}><div><div className="eyebrow">{eyebrow}</div><h2 style={{ margin: '6px 0 14px' }}>{title}</h2></div><button type="button" className="btn secondary" onClick={close} aria-label="Back to catalog" data-testid="button-admin-close"><ArrowLeft size={15} />Back</button></div>
      {children}
    </div>
  </div>, document.body);
}

function EditDialog({ entry, close, done, notify, onChanged }: { entry: AdminCatalogEntry; close: () => void; done: (msg: string) => void; notify: Notify; onChanged: () => void }) {
  const [managingVariants, setManagingVariants] = useState(false);
  const [name, setName] = useState(entry.name);
  const [element, setElement] = useState<ElementType>(entry.element);
  const [power, setPower] = useState(String(entry.power));
  const [rarity, setRarity] = useState<Rarity>(entry.rarity as Rarity);
  const [complexAbilityId, setComplexAbilityId] = useState<ComplexCardAbilityId>(catalogAbilityId(entry.complex_ability_id));
  const [exclusive, setExclusive] = useState(!!entry.exclusive);
  const isAnimal = entry.identity.startsWith('animal:');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [file, setFile] = useState<File | null>(null); const [preview, setPreview] = useState<string | null>(null);
  const [cropSource, setCropSource] = useState<File | null>(null);
  const [openingCurrentCrop, setOpeningCurrentCrop] = useState(false);
  const [sourceAttribution, setSourceAttribution] = useState<Omit<CommonsAttribution, 'imported_at'> | null>(null);
  const [pendingSourceAttribution, setPendingSourceAttribution] = useState<Omit<CommonsAttribution, 'imported_at'> | null>(null);
  const pendingSourceUpload = useRef<{ file: File; path: string; sourcePageUrl: string } | null>(null);
  const [current, setCurrent] = useState<string | null>(null); const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => { let a = true; if (entry.shared_image_path) cardImageUrl(SHARED_ART_PREFIX + entry.shared_image_path).then((u) => { if (a) setCurrent(u); }).catch(() => undefined); return () => { a = false; }; }, [entry.shared_image_path]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const choose = (f?: File) => { if (!f) return; const v = validateArt(f); if (v) { setError(v); return; } setError(''); setSourceAttribution(null); setPendingSourceAttribution(null); setCropSource(f); };
  const reframeCurrentArt = async () => {
    if (!entry.shared_image_path || openingCurrentCrop || busy) return;
    setOpeningCurrentCrop(true);
    setError('');
    try {
      const existingImage = await downloadCatalogArtForCrop(entry.shared_image_path, entry.name);
      setSourceAttribution(null);
      setPendingSourceAttribution(null);
      setCropSource(existingImage);
    } catch (cause) {
      setError(errText(cause));
    } finally {
      setOpeningCurrentCrop(false);
    }
  };
  const sourceEntry: CommonsArtEntry | null = isAnimal && !entry.retired ? {
    id: entry.id,
    identity: entry.identity,
    name: entry.name,
    species: entry.species || entry.name,
    scientific_name: entry.scientific_name ?? null,
    element: entry.element,
    rarity: entry.rarity,
    power: entry.power,
    shared_image_path: entry.shared_image_path,
    attribution: null,
    complex_ability_id: entry.complex_ability_id ?? null,
    exclusive: entry.exclusive ?? false,
  } : null;
  const trimmed = name.trim();
  const statsDirty = element !== entry.element || Number(power) !== entry.power || rarity !== entry.rarity;
  const exclusiveDirty = isAnimal && exclusive !== !!entry.exclusive;
  const abilityDirty = isAnimal && complexAbilityId !== entry.complex_ability_id;
  const dirty = (trimmed && trimmed !== entry.name) || file || (remove && entry.shared_image_path) || statsDirty || exclusiveDirty || abilityDirty;
  const save = async () => {
    if (!trimmed) { setError('Name cannot be empty.'); return; }
    if (!power.trim() || !Number.isInteger(Number(power)) || Number(power) < 0 || Number(power) > 10) { setError('Power must be an integer from 0 to 10.'); return; }
    setBusy(true); setError('');
    let uploaded: string | null = null;
    try {
      if (isAnimal && (statsDirty || exclusiveDirty || abilityDirty)) {
        await adminUpdateAnimal(entry.identity, {
          element: statsDirty ? element : null,
          power: statsDirty ? Number(power) : null,
          rarity: statsDirty ? rarity : null,
          exclusive,
          updateStats: statsDirty,
          complexAbilityId,
        });
      } else if (statsDirty) await adminUpdateCard(entry.identity, element, Number(power), rarity);
      if (trimmed !== entry.name) await adminRename(entry.identity, trimmed);
       if (file && sourceAttribution) {
         const pending = pendingSourceUpload.current;
         uploaded = pending?.file === file && pending.sourcePageUrl === sourceAttribution.source_page_url
           ? pending.path
           : await uploadSharedArt(file);
         pendingSourceUpload.current = { file, path: uploaded, sourcePageUrl: sourceAttribution.source_page_url };
         try {
           await adminApplyCommonsArt(entry.identity, uploaded, { ...sourceAttribution, replace_existing: true });
           uploaded = null;
           pendingSourceUpload.current = null;
         } catch (cause) {
           try {
             const status = await adminCommonsArtCatalog(entry.identity, 1, false);
             const currentEntry = status.entries.find((item) => item.identity === entry.identity);
             if (currentEntry?.shared_image_path === uploaded && currentEntry.attribution?.source_page_url === sourceAttribution.source_page_url) {
               uploaded = null;
               pendingSourceUpload.current = null;
             }
           } catch {
             // Keep the upload for a safe retry if the RPC outcome cannot be checked.
           }
           if (uploaded) throw new Error('The source image save could not be confirmed. Retry Save shared default with the same crop; the upload will be reused.');
         }
       } else if (file) { uploaded = await uploadSharedArt(file); await adminSetArt(entry.identity, uploaded); uploaded = null; }
      else if (remove && entry.shared_image_path) await adminSetArt(entry.identity, null);
      done(`${trimmed} updated for all players.`);
    } catch (e) {
       if (uploaded && !sourceAttribution) await discardFreshUpload(uploaded);
      setError(errText(e));
    } finally { setBusy(false); }
  };
  const shown = remove ? null : preview || current;
  const retire = async (value: boolean) => {
    setBusy(true); setError('');
    try { await adminRetireCard(entry.identity, value); done(value ? `${entry.name} removed from the Bestiary and crate drops. Players keep their copies.` : `${entry.name} restored to the catalog.`); }
    catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  };
  if (managingVariants) return <AdminVariantManager parentIdentity={entry.identity} parentName={entry.name} close={() => setManagingVariants(false)} notify={notify} onChanged={onChanged} backToCard />;
  return <>
     <Modal title={`Edit ${entry.name}`} eyebrow={`Shared default · ${entry.category}`} close={() => { if (cropSource) { setCropSource(null); setPendingSourceAttribution(null); } else close(); }}>
    <label className="field"><span>Global name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} data-testid="input-admin-name" /></label>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 12 }}>
      <label className="field"><span>Element</span><select className="input" value={element} onChange={(e) => setElement(e.target.value as ElementType)} data-testid="input-admin-element">{['Air','Water','Earth'].map((e) => <option key={e}>{e}</option>)}</select></label>
      <label className="field"><span>Power (0–10)</span><input className="input" type="number" min="0" max="10" step="1" inputMode="numeric" value={power} onChange={(e) => setPower(e.target.value)} data-testid="input-admin-power" /></label>
    </div>
    <label className="field"><span>Rarity</span><select className="input" value={rarity} onChange={(e) => setRarity(e.target.value as Rarity)} data-testid="input-admin-rarity">{RARITIES.map((r) => <option key={r} value={r}>{r === 'mythical' ? 'Mythical' : r[0].toUpperCase() + r.slice(1)}</option>)}</select></label>
    {isAnimal && <ComplexAbilityPicker label="Complex Mode ability" value={complexAbilityId} onChange={setComplexAbilityId} disabled={busy} testId="select-admin-complex-ability" />}
    <p className="row-sub">Stat edits update existing copies for all players. IDs, copy counts, card-care progress, recipes, personal art and cosmetics are kept. Active and past matches retain their snapshots. Triple-element copies must remain Mythical.</p>
    {isAnimal && <label className="soft-panel" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, margin: '12px 0' }} data-testid="toggle-admin-animal-exclusive">
      <input type="checkbox" checked={exclusive} onChange={(e) => setExclusive(e.target.checked)} />
      <span><strong>Exclusive reward-only animal</strong><span className="row-sub" style={{ display: 'block' }}>Excluded from random rewards and crate pulls. Admins can still select it as a specific crate or Room Raid reward.</span></span>
    </label>}
    <div className="soft-panel" style={{ margin: '14px 0' }}>
      <div className="row-title">Card variants</div>
      <p className="row-sub">Create a named cosmetic variant of this card and add its own artwork. Variants keep the parent card's Power and elements. Unsaved card edits are kept when you return.</p>
      <button type="button" className="btn secondary" disabled={busy} onClick={() => setManagingVariants(true)} data-testid="button-admin-create-card-variant"><Layers size={16} />Create variant</button>
    </div>
    <div className="field"><span>Shared art</span>
      <div style={{ aspectRatio: '1', width: 'min(100%, 300px)', borderRadius: 14, overflow: 'hidden', background: '#e8ecdc', display: 'grid', placeItems: 'center', border: '1px solid #d2d9c6' }}>{shown ? <img src={shown} alt="Shared art preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} data-testid="img-admin-preview" /> : <span className="row-sub">{remove ? 'Shared art will be cleared' : 'No shared art. Procedural art is used.'}</span>}</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <label className="btn secondary" style={{ cursor: 'pointer' }} data-testid="button-admin-upload"><ImagePlus size={15} />{shown ? 'Replace art' : 'Add art'}<input type="file" accept={ART_TYPES.join(',')} hidden onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} data-testid="input-admin-file" /></label>
         {entry.shared_image_path && !remove && !file && <button type="button" className="btn ghost" disabled={busy || openingCurrentCrop} onClick={() => void reframeCurrentArt()} data-testid="button-admin-reframe-current-art">
           {openingCurrentCrop ? 'Loading photo…' : 'Reframe current photo'}
         </button>}
        {(file || (entry.shared_image_path && !remove)) && <button type="button" className="btn ghost" onClick={() => { setFile(null); setPreview(null); setSourceAttribution(null); setPendingSourceAttribution(null); setRemove(!!entry.shared_image_path); }} data-testid="button-admin-remove-art"><Trash2 size={15} />Remove</button>}
      </div>
      {sourceEntry && <AdminCatalogArtSourcePicker entry={sourceEntry} onChoose={(selectedFile, attribution) => {
        setError('');
        setPendingSourceAttribution(attribution);
        setCropSource(selectedFile);
      }} />}
      <p className="row-sub" style={{ marginTop: 8 }}>PNG, JPEG or WebP up to 8 MB. Drag to reposition and zoom before applying the square crop. Players who uploaded their own art keep it.</p>
    </div>
    {isAnimal && <AdminBfaCropHistory identity={entry.identity} cardName={entry.name} />}
    {error && <div className="notice error" role="alert" data-testid="error-admin-edit">{error}</div>}
    <div className="soft-panel" style={{ margin: '12px 0' }}>
      {entry.retired ? <><p className="row-sub">This card is removed from the public catalog and crate drops. Owned copies are still usable.</p><button className="btn secondary" disabled={busy} onClick={() => void retire(false)} data-testid="button-admin-restore">Restore to Bestiary</button></> : confirmRemove ? <div data-testid="confirm-admin-remove"><strong>Remove {entry.name} from the Bestiary?</strong><p className="row-sub">It will no longer appear in the Bestiary or crate drops, including new variant drops for this parent. Players keep their cards, decks, artwork and history. You can restore it in Show removed cards.</p><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button className="btn secondary" disabled={busy} onClick={() => setConfirmRemove(false)} data-testid="button-admin-keep">Keep card</button><button className="btn" disabled={busy} onClick={() => void retire(true)} data-testid="button-admin-confirm-remove">Confirm removal</button></div></div> : <button className="btn secondary" disabled={busy} onClick={() => setConfirmRemove(true)} data-testid="button-admin-remove-catalog"><Trash2 size={15} />Remove from Bestiary</button>}
    </div>
    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}><button className="btn ghost" onClick={close}>Cancel</button><button className="btn" disabled={busy || !dirty} onClick={() => void save()} data-testid="button-admin-save">{busy ? 'Saving...' : 'Save shared default'}</button></div>
    </Modal>
    {cropSource && <QuickArtDialog
      entry={entry}
      file={cropSource}
      outputFormat="image/webp"
      contextLabel="Reframe current photo"
      dialogTitle={`Reframe current photo for ${entry.name}`}
       close={() => { setCropSource(null); setPendingSourceAttribution(null); }}
      done={() => setCropSource(null)}
      onSave={async (cropped) => {
        const invalid = validateArt(cropped);
        if (invalid) throw new Error(invalid);
        setFile(cropped);
        setPreview(URL.createObjectURL(cropped));
         if (pendingSourceAttribution) setSourceAttribution(pendingSourceAttribution);
         setPendingSourceAttribution(null);
        setRemove(false);
      }}
      saveLabel="Use this framing"
      footerNote="This framing is staged here. Click Save shared default to apply it to the catalog."
      successMessage="Framing ready to apply."
    />}
  </>;
}

function CreateDialog({ close, done }: { close: () => void; done: (msg: string) => void }) {
  const [name, setName] = useState(''); const [species, setSpecies] = useState('');
  const [element, setElement] = useState<ElementType>('Air'); const [power, setPower] = useState(5); const [rarity, setRarity] = useState<Rarity>('common');
  const [complexAbilityId, setComplexAbilityId] = useState<ComplexCardAbilityId>(COMPLEX_ABILITIES[0].id);
  const [exclusive, setExclusive] = useState(false);
  const [file, setFile] = useState<File | null>(null); const [preview, setPreview] = useState<string | null>(null);
  const [cropSource, setCropSource] = useState<File | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const choose = (f?: File) => { if (!f) return; const v = validateArt(f); if (v) { setError(v); return; } setError(''); setCropSource(f); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim(); if (!n) { setError('Give the animal a name.'); return; }
    const p = Math.min(10, Math.max(0, Math.round(Number(power) || 0)));
    setBusy(true); setError('');
    let uploaded: string | null = null;
    try {
      const res = await adminCreateAnimal({ name: n, element, power: p, rarity, exclusive, complex_ability_id: complexAbilityId, ...(species.trim() ? { species: species.trim() } : {}) });
      if (file && res?.identity) {
        const fresh = await uploadSharedArt(file);
        try { await adminSetArt(res.identity, fresh); }
        catch (artErr) { await discardFreshUpload(fresh); done(`${n} created, but art failed: ${errText(artErr)}`); return; }
      }
      done(`${n} added to the shared catalog.`);
    } catch (err) {
      if (uploaded) await discardFreshUpload(uploaded);
      setError(errText(err));
    } finally { setBusy(false); }
  };
  return <>
    <Modal title="New catalog animal" eyebrow="Shared catalog" close={() => { if (cropSource) setCropSource(null); else close(); }}>
    <form onSubmit={submit}>
      <label className="field"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required data-testid="input-admin-new-name" /></label>
      <label className="field"><span>Species (optional, drives procedural art)</span><input className="input" value={species} onChange={(e) => setSpecies(e.target.value)} maxLength={60} data-testid="input-admin-new-species" /></label>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 10 }}>
        <label className="field"><span>Element</span><select className="select" value={element} onChange={(e) => setElement(e.target.value as ElementType)} data-testid="select-admin-element">{ELEMENTS.map((x) => <option key={x}>{x}</option>)}</select></label>
        <label className="field"><span>Power 0-10</span><input className="input" type="number" min={0} max={10} inputMode="numeric" value={power} onChange={(e) => setPower(Number(e.target.value))} required data-testid="input-admin-power" /></label>
        <label className="field"><span>Rarity</span><select className="select" value={rarity} onChange={(e) => setRarity(e.target.value as Rarity)} data-testid="select-admin-rarity">{RARITIES.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
      </div>
      <ComplexAbilityPicker label="Complex Mode ability" value={complexAbilityId} onChange={setComplexAbilityId} disabled={busy} testId="select-admin-new-complex-ability" />
      <label className="soft-panel" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, margin: '12px 0' }} data-testid="toggle-admin-new-animal-exclusive">
        <input type="checkbox" checked={exclusive} onChange={(e) => setExclusive(e.target.checked)} />
        <span><strong>Exclusive reward-only animal</strong><span className="row-sub" style={{ display: 'block' }}>Not eligible for random rewards or crate pulls. Admins may add it as a specific crate or Room Raid reward.</span></span>
      </label>
      <div className="field"><span>Shared art (optional)</span>
        {preview && <img src={preview} alt="New art preview" style={{ width: 'min(100%, 300px)', aspectRatio: '1', objectFit: 'cover', borderRadius: 14 }} />}
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <label className="btn secondary" style={{ cursor: 'pointer' }}><ImagePlus size={15} />{file ? 'Replace art' : 'Add art'}<input type="file" accept={ART_TYPES.join(',')} hidden onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} data-testid="input-admin-new-file" /></label>
          {file && <button type="button" className="btn ghost" onClick={() => { setFile(null); setPreview(null); }}><Trash2 size={15} />Remove</button>}
        </div>
      </div>
      <p className="row-sub" style={{ marginTop: 8 }}>Position and zoom your image in the square cropper before adding the animal.</p>
      {error && <div className="notice error" role="alert" data-testid="error-admin-create">{error}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}><button type="button" className="btn ghost" onClick={close}>Cancel</button><button className="btn" type="submit" disabled={busy} data-testid="button-admin-create-submit">{busy ? 'Creating...' : 'Create animal'}</button></div>
    </form>
    </Modal>
    {cropSource && <QuickArtDialog
      entry={{ name: name.trim() || 'New catalog animal', category: 'Animal' }}
      file={cropSource}
      close={() => setCropSource(null)}
      done={() => setCropSource(null)}
      onSave={async (cropped) => {
        const invalid = validateArt(cropped);
        if (invalid) throw new Error(invalid);
        setFile(cropped);
        setPreview(URL.createObjectURL(cropped));
      }}
      saveLabel="Use cropped image"
      footerNote="This crop is staged here. The art uploads when you create the animal."
      successMessage="Crop ready to add."
    />}
  </>;
}
