import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { variantArtworkErrorMessage } from '@/lib/variant-art-error';
import { createPortal } from 'react-dom';
import { Link } from 'wouter';
import { lockPageScroll } from '@/lib/page-scroll-lock';
import { ArrowLeft, ArrowRight, Check, EyeOff, Flag, ImagePlus, Layers, Plus, RefreshCw, Search, Shield, Trash2, Upload, X } from 'lucide-react';
import { cardImageUrl, SHARED_ART_PREFIX, type CardRecord, type ElementType, type Rarity } from '@/lib/beast-db';
import { SpecimenCard, type SpecimenLike } from '@/components/specimen-card';
import { CardArtworkMedia, isMp4ArtworkPath } from '@/components/card-artwork-media';
import { ART_TYPES, VARIANT_ART_TYPES, adminApplyVariantSourceArt, discardFreshUpload, uploadSharedArt, uploadVariantArt, validateArt, validateVariantArt, type CommonsArtEntry, type CommonsAttribution } from '@/lib/admin-db';
import { adminCatalogFiltered, type AdminCatalogEntry } from '@/lib/admin-db';
import {
   adminArtQueue, adminGenerateVariantArt, adminVariant, cropDiscoveryArt, discoveryArtState, equipVariant, hidePrivateDiscoveryArt,
  reviewDiscoveryArt, submitDiscoveryArt, variantCatalog,
  type ArtStatus, type CardVariant, type DiscoveryArtState, type DiscoverySubmission, type VariantCardStats,
} from '@/lib/discovery-art-db';
import { QuickArtDialog } from '@/components/admin-quick-art';
import { compareAdminVariants, type AdminVariantSort } from '@/lib/admin-variant-sort';
import { AdminCatalogArtSourcePicker } from '@/components/admin-commons-art';
import { CardPageSizeSelect, type CardPageSize } from '@/components/card-page-size-select';
import { AdminBfaCropHistory } from '@/components/admin-bfa-crop-history';
import './discovery-art.css';
import { FusionElementFields } from './fusion-element-fields';
import { validFusionElements, type FusionElements } from '@/lib/fusion-elements';

type Notify = (text: string, tone?: 'error' | 'success') => void;
export type DiscoveryCard = CardRecord & { discovery_art_status?: ArtStatus; discovery_private_image_path?: string | null; variant_id?: string; variant_label?: string };
const errText = playerErrorMessage;
const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '');
const ADMIN_ART_PAGE = 20;

export const STATUS_LABEL: Record<ArtStatus, string> = {
  pending: 'Pending review', approved: 'Approved · shared', revision: 'Revision requested', superseded: 'Replaced', withdrawn: 'Removed',
};
export function ArtStatusBadge({ status, testId }: { status: ArtStatus; testId?: string }) {
  return <span className={`da-badge da-${status}`} data-testid={testId ?? `status-art-${status}`}>{STATUS_LABEL[status]}</span>;
}
/** Small corner flag used on CardTile when a private preview is showing. */
export function PrivateArtFlag({ status }: { status?: ArtStatus }) {
  if (!status || status === 'approved') return null;
  return <span className={`da-flag da-${status}`} data-testid="status-card-private-art">{status === 'pending' ? 'Private · pending' : status === 'revision' ? 'Private · revise' : 'Private'}</span>;
}

/** Periodic refresh while visible; paused on hidden tabs; immediate refresh on focus/visibility. */
export function useFinitePoll(fn: () => void, intervalMs = 25000, _legacyTicks?: number) {
  void _legacyTicks;
  const ref = useRef(fn); ref.current = fn;
  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') ref.current(); }, intervalMs);
    const wake = () => { if (document.visibilityState === 'visible') ref.current(); };
    window.addEventListener('focus', wake); document.addEventListener('visibilitychange', wake);
    return () => { window.clearInterval(t); window.removeEventListener('focus', wake); document.removeEventListener('visibilitychange', wake); };
  }, [intervalMs]);
}

export function useDiscoveryArt() {
  const [state, setState] = useState<DiscoveryArtState | null>(null);
  const [error, setError] = useState('');
  const req = useRef(0);
  const load = useCallback(async () => {
    const n = ++req.current;
    try { const s = await discoveryArtState(); if (n === req.current) { setState(s); setError(''); } }
    catch (e) { if (n === req.current) setError(errText(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useFinitePoll(() => void load());
  return { state, error, load };
}

export function latestSubmission(state: DiscoveryArtState | null, identity: string): DiscoverySubmission | null {
  if (!state) return null;
  return state.submissions.filter((s) => s.identity === identity).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
}

function useSignedUrl(path: string | null) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { let a = true; setSrc(null); if (path) cardImageUrl(path).then((u) => { if (a) setSrc(u); }).catch(() => undefined); return () => { a = false; }; }, [path]);
  return src;
}

/** Submit + crop + status. Private preview is visible to the contributor while review is pending. */
export function DiscoveryArtSubmit({ identity, name, latest, onChanged, notify, testKey, communityContributor = false }: {
  identity: string; name: string; latest: DiscoverySubmission | null; onChanged: () => void; notify: Notify; testKey: string; communityContributor?: boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [x, setX] = useState(50); const [y, setY] = useState(50);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const requestId = useRef<`${string}-${string}-${string}-${string}-${string}`>(crypto.randomUUID());
  const current = useSignedUrl(latest && latest.private_visible && latest.status !== 'withdrawn' && latest.status !== 'superseded' ? `discovery:${latest.image_path}` : null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const choose = (f?: File) => {
    if (!f) return;
    const v = validateArt(f); if (v) { setError(v); return; }
    setError(''); setFile(f); setX(50); setY(50); setPreview(URL.createObjectURL(f)); requestId.current = crypto.randomUUID();
  };
  const submit = async () => {
    if (!file) return;
    setBusy(true); setError('');
    try {
      const cropped = await cropDiscoveryArt(file, x, y);
      const result = await submitDiscoveryArt(identity, cropped, requestId.current);
      notify(result.kind === 'published'
        ? `Art for ${name} is now public.`
        : `Art for ${name} submitted. You can see it now; others will after approval.`, 'success');
      setFile(null); setPreview(null); requestId.current = crypto.randomUUID(); onChanged();
    } catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  };
  const hide = async () => {
    setBusy(true); setError('');
    try { await hidePrivateDiscoveryArt(identity); notify('Private preview removed from your cards.', 'success'); onChanged(); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const canHide = !!latest && latest.private_visible && (latest.status === 'pending' || latest.status === 'revision' || latest.status === 'approved');
  const helperText = communityContributor
    ? latest?.status === 'pending'
      ? 'Your image stays private while an admin reviews it. You can replace it while review is pending.'
      : latest?.status === 'revision'
        ? 'Address the reviewer note and upload a revised image.'
        : 'This guest-created fusion has no shared art yet. Player uploads need admin approval; administrator uploads are published immediately.'
    : latest?.status === 'pending'
      ? 'Waiting for review. You can replace it with a revised upload any time.'
      : latest?.status === 'revision'
        ? 'Address the note and upload a revised version.'
        : latest?.status === 'approved'
          ? 'Approved and shared. You can still offer a new version for review.'
          : 'As the first explorer to find this, submit a cropped image for the shared catalog. Player uploads need approval; administrator uploads are published immediately.';
  return <div className="da-submit" data-testid={`panel-founder-art-${testKey}`}>
    <div className="da-submit-head"><div><div className="eyebrow"><Flag size={12} /> {communityContributor ? 'Community artwork' : 'Founder artwork'}</div><div className="row-title">{communityContributor ? 'Help illustrate' : 'Illustrate'} {name} for everyone</div></div>{latest && <ArtStatusBadge status={latest.status} testId={`status-founder-art-${testKey}`} />}</div>
    {latest?.note && (latest.status === 'revision' || latest.status === 'withdrawn') && <div className="da-note" data-testid={`text-review-note-${testKey}`}><strong>Reviewer note</strong>{latest.note}</div>}
    <div className="da-crop">
      <div className="da-frame">{preview ? <img src={preview} alt="Crop preview" style={{ objectPosition: `${x}% ${y}%` }} data-testid={`img-crop-preview-${testKey}`} /> : current ? <img src={current} alt="Your private preview" data-testid={`img-private-art-${testKey}`} /> : <span className="row-sub">Square crop preview</span>}</div>
      <div className="da-crop-controls">
        {preview ? <>
          <label className="field"><span>Horizontal · {x}%</span><input type="range" min={0} max={100} value={x} onChange={(e) => setX(Number(e.target.value))} data-testid={`slider-crop-x-${testKey}`} /></label>
          <label className="field"><span>Vertical · {y}%</span><input type="range" min={0} max={100} value={y} onChange={(e) => setY(Number(e.target.value))} data-testid={`slider-crop-y-${testKey}`} /></label>
        </> : <p className="row-sub">{helperText}</p>}
        <div className="da-actions">
          <label className="btn secondary" style={{ cursor: 'pointer' }} data-testid={`button-choose-founder-art-${testKey}`}><ImagePlus size={15} />{file ? 'Choose another' : latest ? 'Upload revision' : 'Choose image'}<input type="file" hidden accept={ART_TYPES.join(',')} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} data-testid={`input-founder-art-${testKey}`} /></label>
          {file && <button className="btn" disabled={busy} onClick={() => void submit()} data-testid={`button-submit-founder-art-${testKey}`}><Upload size={15} />{busy ? 'Saving artwork...' : latest ? 'Upload revision' : 'Upload artwork'}</button>}
          {file && <button className="btn ghost" disabled={busy} onClick={() => { setFile(null); setPreview(null); }} data-testid={`button-cancel-founder-art-${testKey}`}>Cancel</button>}
          {!file && canHide && <button className="btn ghost" disabled={busy} onClick={() => void hide()} data-testid={`button-hide-private-art-${testKey}`}><EyeOff size={15} />Remove private preview</button>}
        </div>
        <p className="row-sub da-fine">PNG, JPEG or WebP up to 8 MB. Cropped to a square PNG.</p>
      </div>
    </div>
    {error && <div className="notice error" role="alert" data-testid={`error-founder-art-${testKey}`}>{error}</div>}
  </div>;
}

function cardIdentities(card: CardRecord) { return new Set([card.discovery_identity, card.source_catalog_id].filter(Boolean) as string[]); }
const variantName = (v: CardVariant) => v.parent_identity ? `${v.parent_name} · ${v.label}` : v.label;
const variantIsAnimated = (v: CardVariant) => /\.(?:gif|mp4)(?:$|[?#])/i.test(v.image_path ?? '');
const variantAnimationLabel = (v: CardVariant) => isMp4ArtworkPath(v.image_path) ? 'Animated MP4' : 'Animated GIF';
function variantRecentAt(v: CardVariant, cards: CardRecord[]) {
  const ownedCard = cards.find((card) => card.standalone_variant_id === v.id || card.variant_id === v.id);
  const date = ownedCard?.created_at ?? v.discovered_at;
  return date ? Date.parse(date) || 0 : 0;
}
function variantSpecimenItem(v: CardVariant, cards: CardRecord[]): SpecimenLike {
  const standalone = cards.find((card) => card.standalone_variant_id === v.id);
  const variantCard = cards.find((card) => card.variant_id === v.id);
  const base = standalone ?? variantCard ?? (v.parent_identity
    ? cards.find((card) => cardIdentities(card).has(v.parent_identity!))
    : undefined);
  const stats = v.effective_stats ?? v.standalone_stats;
  return {
    id: `variant-${v.id}`,
    owner_id: base?.owner_id,
    name: standalone?.name ?? (variantCard ? variantCard.name : variantName(v)),
    element: stats?.element ?? base?.element ?? 'Earth',
    secondary_element: stats?.secondary_element ?? base?.secondary_element ?? null,
    tertiary_element: stats?.tertiary_element ?? base?.tertiary_element ?? null,
    power: stats?.power ?? base?.power ?? 0,
    rarity: stats?.rarity ?? base?.rarity ?? 'common',
    category: stats?.category ?? base?.category ?? (v.parent_identity?.startsWith('fusion:') ? 'Fusion' : 'Animal'),
    variant_id: v.id,
    standalone_variant_id: standalone ? v.id : base?.standalone_variant_id,
    species: base?.species ?? v.parent_name,
    scientific_name: base?.scientific_name,
    art_seed: base?.art_seed ?? 0,
    image_path: null,
    shared_image_path: v.image_path,
    crop_x: v.owned ? base?.crop_x ?? 50 : 50,
    crop_y: v.owned ? base?.crop_y ?? 50 : 50,
    cosmetics: v.owned ? base?.cosmetics : undefined,
  };
}

/** Card Details: variant equip choices plus founder art for eligible fusions. */
export function CardDiscoveryPanel({ card, refresh, notify }: { card: CardRecord; refresh: () => void; notify: Notify }) {
  const { state, error, load } = useDiscoveryArt();
  const [busy, setBusy] = useState(false);
  const ids = useMemo(() => cardIdentities(card), [card]);
  const compatible = useMemo(() => (state?.variants ?? []).filter((v) => v.owned && v.parent_identity && ids.has(v.parent_identity)), [state, ids]);
  const equipped = state?.equips.find((e) => e.card_id === card.id)?.variant_id ?? null;
  const eligible = state?.eligible_fusions.find((f) => ids.has(f.identity)) ?? null;
  const changed = () => { void load(); refresh(); };
  const equip = async (variantId: string | null) => {
    if (variantId === equipped) return;
    setBusy(true);
    try { await equipVariant(card.id, variantId); notify(variantId ? 'Variant equipped. Power, elements and copies are unchanged.' : 'Original look restored.', 'success'); changed(); }
    catch (e) { notify(errText(e), 'error'); } finally { setBusy(false); }
  };
  if (error && !state) return <div className="notice error" role="alert" style={{ marginTop: 16 }} data-testid="error-card-discovery">Variants unavailable: {error} <button className="text-link eco-linkbtn" onClick={() => void load()}>Retry</button></div>;
  if (!state) return <div className="loading-shimmer" style={{ height: 60, marginTop: 16 }} />;
  if (!compatible.length && !eligible) return null;
  return <div className="da-card-panel">
    {compatible.length > 0 && <div data-testid={`panel-card-variants-${card.id}`}>
      <div className="section-head" style={{ margin: '0 0 10px' }}><h2 style={{ fontSize: 17 }}>Cosmetic variant</h2><span className="row-sub">Look only · stats unchanged</span></div>
      <div className="da-variant-choices" role="radiogroup" aria-label="Choose a variant">
        <button role="radio" aria-checked={!equipped} disabled={busy} className={`da-choice ${!equipped ? 'on' : ''}`} onClick={() => void equip(null)} data-testid={`button-equip-variant-none-${card.id}`}>{!equipped && <Check size={13} />}Original</button>
        {compatible.map((v) => <button key={v.id} role="radio" aria-checked={equipped === v.id} disabled={busy} className={`da-choice ${equipped === v.id ? 'on' : ''}`} onClick={() => void equip(v.id)} data-testid={`button-equip-variant-${v.id}`}>{equipped === v.id && <Check size={13} />}{v.label}{!v.active && <em>retired</em>}{!v.image_path && <em>no art yet</em>}</button>)}
      </div>
    </div>}
    {eligible && <DiscoveryArtSubmit identity={eligible.identity} name={eligible.name} latest={latestSubmission(state, eligible.identity)} onChanged={changed} notify={notify} testKey={card.id} communityContributor={eligible.community_contributor === true} />}
  </div>;
}

function VariantArt({ variant, privatePath }: { variant: CardVariant; privatePath?: string | null }) {
  const artPath = privatePath ? `discovery:${privatePath}` : variant.image_path ? SHARED_ART_PREFIX + variant.image_path : null;
  const src = useSignedUrl(artPath);
  return <div className="da-vart">{src && artPath ? <CardArtworkMedia src={src} path={artPath} alt="" /> : <Layers size={26} />}</div>;
}

function CommunityFusionArtSection({ fusions, state, onChanged, notify }: {
  fusions: {
    identity: string;
    name: string;
    community_contributor?: boolean;
    ingredients?: { identity?: string; name: string }[];
  }[];
  state: DiscoveryArtState;
  onChanged: () => void;
  notify: Notify;
}) {
  const [selectedIdentity, setSelectedIdentity] = useState('');
  const selected = fusions.find((fusion) => fusion.identity === selectedIdentity) ?? fusions[0];
  if (!selected) return null;
  const testKey = selected.identity.replace(/[^a-zA-Z0-9_-]/g, '-');
  return <section className="da-community-art" data-testid="section-guest-fusion-art">
    <div className="da-community-art-head">
      <div><div className="eyebrow">Help complete the shared catalog</div><h2>Guest-created fusions needing art</h2></div>
      <span className="row-sub">{fusions.length} waiting</span>
    </div>
    <p className="row-sub">Choose a fusion and submit a cropped image. It stays private until an admin approves it, then becomes the shared art for everyone.</p>
    <label className="field">
      <span>Choose a fusion</span>
      <select className="select" value={selected.identity} onChange={(event) => setSelectedIdentity(event.target.value)} data-testid="select-guest-fusion-art">
        {fusions.map((fusion) => <option key={fusion.identity} value={fusion.identity}>{fusion.name}</option>)}
      </select>
    </label>
    <div className="da-community-recipe" data-testid="guest-fusion-ingredients">
      <strong>Fusion ingredients</strong>
      {selected.ingredients?.length
        ? <ul>{selected.ingredients.map((ingredient, index) => <li key={ingredient.identity ?? `${ingredient.name}-${index}`}>{ingredient.name}</li>)}</ul>
        : <p className="row-sub">Ingredient details are not available for this fusion.</p>}
    </div>
    <DiscoveryArtSubmit
      identity={selected.identity}
      name={selected.name}
      latest={latestSubmission(state, selected.identity)}
      onChanged={onChanged}
      notify={notify}
      testKey={`community-${testKey}`}
      communityContributor
    />
  </section>;
}

/** Collection: standalone variant cards plus optional cosmetic equips on owned base cards. */
export function OwnedVariantsSection({ cards, refresh, notify }: { cards: CardRecord[]; refresh: () => void; notify: Notify }) {
  const { state, error, load } = useDiscoveryArt();
  const [busy, setBusy] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'recent' | 'animated' | 'still' | 'name'>('recent');
  const [animation, setAnimation] = useState<'all' | 'animated' | 'still'>('all');
  const [pageSize, setPageSize] = useState<CardPageSize>(20);
  const [page, setPage] = useState(0);
  const owned = useMemo(() => (state?.variants ?? []).filter((v) => v.owned), [state]);
  const communityFusions = useMemo(() => (state?.eligible_fusions ?? []).filter((fusion) => fusion.community_contributor), [state]);
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const matches = owned.filter((variant) => {
      const isAnimated = variantIsAnimated(variant);
      return (!query || variantName(variant).toLocaleLowerCase().includes(query))
        && (animation === 'all' || (animation === 'animated' ? isAnimated : !isAnimated));
    });
    return matches.sort((a, b) => {
      if (sort === 'animated') return Number(variantIsAnimated(b)) - Number(variantIsAnimated(a)) || variantName(a).localeCompare(variantName(b));
      if (sort === 'still') return Number(variantIsAnimated(a)) - Number(variantIsAnimated(b)) || variantName(a).localeCompare(variantName(b));
      if (sort === 'name') return variantName(a).localeCompare(variantName(b));
      return variantRecentAt(b, cards) - variantRecentAt(a, cards) || variantName(a).localeCompare(variantName(b));
    });
  }, [owned, search, sort, animation, cards]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const changed = () => { void load(); refresh(); };
  const equip = async (cardId: string, variantId: string | null) => {
    setBusy(cardId);
    try { await equipVariant(cardId, variantId); notify(variantId ? 'Variant equipped.' : 'Original look restored.', 'success'); changed(); }
    catch (e) { notify(errText(e), 'error'); } finally { setBusy(''); }
  };
  useEffect(() => { setPage((current) => Math.min(current, pageCount - 1)); }, [pageCount]);
  if (error && !state) return <div className="notice error" role="alert" data-testid="error-owned-variants"><strong>Variants unavailable</strong><br />{error}<div style={{ marginTop: 10 }}><button className="btn secondary" onClick={() => void load()} data-testid="button-retry-variants"><RefreshCw size={15} /> Retry</button></div></div>;
  if (!state) return <div className="card-grid">{[0, 1, 2].map((i) => <div key={i} className="loading-shimmer" />)}</div>;
  if (!owned.length && !communityFusions.length) return <div className="empty-state" data-testid="empty-owned-variants"><div className="empty-mark"><Layers size={23} /></div><h3>No variants yet</h3><p>Find variants in eligible crates or earn raid-exclusive variants. {state.standalone_cards ? 'Each one also becomes its own playable card.' : 'They can also be equipped as a cosmetic look on a matching card.'}</p><Link href="/odds" className="btn secondary" data-testid="link-variant-odds">See variant odds</Link></div>;
  return <div className="da-owned" data-testid="list-owned-variants">
    {communityFusions.length > 0 && <CommunityFusionArtSection fusions={communityFusions} state={state} onChanged={changed} notify={notify} />}
    {owned.length > 0 && <>
    <div className="toolbar da-variant-controls">
      <label className="da-variant-search"><Search size={16} /><input className="input" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search variant names…" aria-label="Search collection variants" data-testid="input-collection-variant-search" /></label>
      <select className="select" value={animation} onChange={(event) => { setAnimation(event.target.value as typeof animation); setPage(0); }} aria-label="Filter variants by animation" data-testid="select-collection-variant-animation"><option value="all">All variants</option><option value="animated">Animated GIFs and MP4s</option><option value="still">Still art</option></select>
      <select className="select" value={sort} onChange={(event) => { setSort(event.target.value as typeof sort); setPage(0); }} aria-label="Sort collection variants" data-testid="select-collection-variant-sort"><option value="recent">Recently acquired</option><option value="animated">Animated first</option><option value="still">Still first</option><option value="name">Name A–Z</option></select>
      <CardPageSizeSelect value={pageSize} onChange={(size) => { setPageSize(size); setPage(0); }} testId="select-collection-variant-page-size" />
    </div>
    {filtered.length ? <>
      <p className="row-sub" data-testid="text-collection-variant-range">Showing {page * pageSize + 1}–{Math.min((page + 1) * pageSize, filtered.length)} of {filtered.length} variants</p>
      <div className="da-vgrid da-owned-variant-grid">
    {visible.map((v) => {
      const parentIdentity = v.parent_identity;
      const ownedQuantity = Math.max(1, v.owned_quantity ?? 1);
      const bases = parentIdentity ? cards.filter((c) => cardIdentities(c).has(parentIdentity) && !c.standalone_variant_id) : [];
      const standaloneCard = cards.find((c) => c.standalone_variant_id === v.id);
      const specimen = variantSpecimenItem(v, cards);
      return <article key={v.id} className="da-vcard da-vcard-full owned" data-testid={`row-owned-variant-${v.id}`}>
        <div className="da-full-card"><SpecimenCard item={specimen} artFit="cover" testId={`card-owned-variant-${v.id}`} status={<span className="eco-owned">Owned x{ownedQuantity}</span>} /></div>
        <div className="da-vcopy">
          <div className="row-title" data-testid={`text-variant-label-${v.id}`}>{v.parent_identity ? `${v.parent_name} · ${v.label}` : v.label}</div>
          <div className="row-sub" data-testid={`text-variant-copies-${v.id}`}>
            {ownedQuantity} {ownedQuantity === 1 ? 'copy' : 'copies'} · {ownedQuantity > 1
              ? `${ownedQuantity - 1} duplicate${ownedQuantity === 2 ? '' : 's'} available to trade`
              : 'No duplicates available to trade'}
          </div>
          {variantIsAnimated(v) && <span className="da-animation-tag">{variantAnimationLabel(v)}</span>}
          {v.raid_event_id && <Link href={`/raid?event=${v.raid_event_id}`} className="text-link">Event-exclusive Boss Raid card</Link>}
          <div className="row-sub">{v.founder_username ? `First found by ${v.founder_username}${v.discovered_at ? ` · ${fmtDate(v.discovered_at)}` : ''}` : 'Founder not recorded'}{!v.active ? ' · retired' : ''}{!v.image_path ? ' · awaiting shared art' : ''}</div>
          {state.standalone_cards && (standaloneCard
            ? <div className="notice" style={{ margin: '8px 0' }} data-testid={`text-standalone-variant-card-${v.id}`}>
                Playable card in your collection · {standaloneCard.rarity ?? 'common'} · {standaloneCard.element}{standaloneCard.secondary_element ? ` / ${standaloneCard.secondary_element}` : ''} · Power {standaloneCard.power}
              </div>
            : <div className="row-sub">Its standalone card is being prepared; the base card is not required.</div>)}
          <div className="da-bases">{bases.length ? bases.map((c) => {
            const on = state.equips.some((e) => e.card_id === c.id && e.variant_id === v.id);
            return <button key={c.id} className={`da-choice ${on ? 'on' : ''}`} disabled={busy === c.id} onClick={() => void equip(c.id, on ? null : v.id)} data-testid={`button-equip-${v.id}-${c.id}`}>{on ? <><Check size={13} />Equipped on {c.name}</> : <>Equip on {c.name}{c.copies > 1 ? ` x${c.copies}` : ''}</>}</button>;
          }) : v.parent_identity ? <span className="row-sub">You do not own the base card; this standalone variant card remains playable.</span> : null}</div>
        </div>
      </article>;
    })}
      </div>
      <div className="eco-pager" aria-label="Collection variant pages">
        <button className="btn secondary" disabled={page === 0} onClick={() => setPage((current) => current - 1)} data-testid="button-collection-variants-prev"><ArrowLeft size={14} /> Previous</button>
        <span className="row-sub" data-testid="text-collection-variants-page">Page {page + 1} of {pageCount}</span>
        <button className="btn secondary" disabled={page + 1 >= pageCount} onClick={() => setPage((current) => current + 1)} data-testid="button-collection-variants-next">Next <ArrowRight size={14} /></button>
      </div>
    </> : <div className="empty-state" data-testid="empty-filtered-owned-variants"><div className="empty-mark"><Search size={23} /></div><h3>No variants match</h3><p>Try another name or animation filter.</p></div>}
    </>}
  </div>;
}

/** Public variants registry: shared approved art only. */
export function BestiaryVariants({ search, cards, pageSize, onPageSizeChange, onSummary }: {
  search: string;
  cards: CardRecord[];
  pageSize: CardPageSize;
  onPageSizeChange: (size: CardPageSize) => void;
  onSummary: (summary: { owned: number; total: number }) => void;
}) {
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<CardVariant[] | null>(null);
  const [sort, setSort] = useState<'recent' | 'animated' | 'still' | 'name'>('recent');
  const [animation, setAnimation] = useState<'all' | 'animated' | 'still'>('all');
  const [error, setError] = useState('');
  const req = useRef(0);
  const load = useCallback(async (quiet = false) => {
    const n = ++req.current; if (!quiet) setRows(null); setError('');
    try {
      const result = await variantCatalog(null, '', 0, 40, true);
      if (n === req.current) setRows(result.entries.filter((variant) => variant.active));
    }
    catch (e) { if (n === req.current) { setError(errText(e)); if (!quiet) setRows([]); } }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useFinitePoll(() => void load(true), 30000, 20);
  useEffect(() => {
    if (!rows) return;
    const activeVariants = rows.filter((variant) => variant.active);
    onSummary({
      owned: new Set(activeVariants.filter((variant) => variant.owned).map((variant) => variant.id)).size,
      total: new Set(activeVariants.map((variant) => variant.id)).size,
    });
  }, [rows, onSummary]);
  const filteredRows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const matches = (rows ?? []).filter((variant) => {
      const isAnimated = variantIsAnimated(variant);
      return (!query || variantName(variant).toLocaleLowerCase().includes(query))
        && (animation === 'all' || (animation === 'animated' ? isAnimated : !isAnimated));
    });
    return matches.sort((a, b) => {
      if (sort === 'animated') return Number(variantIsAnimated(b)) - Number(variantIsAnimated(a)) || variantName(a).localeCompare(variantName(b));
      if (sort === 'still') return Number(variantIsAnimated(a)) - Number(variantIsAnimated(b)) || variantName(a).localeCompare(variantName(b));
      if (sort === 'name') return variantName(a).localeCompare(variantName(b));
      return variantRecentAt(b, cards) - variantRecentAt(a, cards) || variantName(a).localeCompare(variantName(b));
    });
  }, [rows, search, animation, sort, cards]);
  const pages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const visibleRows = filteredRows.slice(page * pageSize, (page + 1) * pageSize);
  useEffect(() => { setPage(0); }, [search, pageSize, animation, sort]);
  useEffect(() => { setPage((current) => Math.min(current, pages - 1)); }, [pages]);
  return <>
    <div className="toolbar da-variant-controls">
      <select className="select" value={animation} onChange={(event) => { setAnimation(event.target.value as typeof animation); setPage(0); }} aria-label="Filter Bestiary variants by animation" data-testid="select-bestiary-variant-animation"><option value="all">All variants</option><option value="animated">Animated GIFs and MP4s</option><option value="still">Still art</option></select>
      <select className="select" value={sort} onChange={(event) => { setSort(event.target.value as typeof sort); setPage(0); }} aria-label="Sort Bestiary variants" data-testid="select-bestiary-variant-sort"><option value="recent">Recently discovered</option><option value="animated">Animated first</option><option value="still">Still first</option><option value="name">Name A–Z</option></select>
    </div>
    {error && (!rows || !rows.length) ? <div className="notice error" role="alert" data-testid="error-bestiary-variants"><strong>Variants unavailable</strong><br />{error}<div style={{ marginTop: 10 }}><button className="btn secondary" onClick={() => void load()} data-testid="button-retry-bestiary-variants"><RefreshCw size={15} /> Retry</button></div></div>
      : rows === null ? <div className="card-grid">{Array.from({ length: 6 }, (_, i) => <div className="loading-shimmer" key={i} />)}</div>
      : !filteredRows.length ? <div className="empty-state"><div className="empty-mark"><Layers size={23} /></div><h3>{search || animation !== 'all' ? 'Nothing matches' : 'No variants yet'}</h3><p>{search || animation !== 'all' ? 'Try another name or animation filter.' : 'Admin-made variants will appear here as they are released.'}</p></div>
      : <div className="da-vgrid">{visibleRows.map((v) => <article key={v.id} className={`da-vcard da-vcard-full ${v.owned ? 'owned' : 'not-owned'}`} data-testid={`card-bestiary-variant-${v.id}`}>
        <div className="da-full-card"><SpecimenCard item={variantSpecimenItem(v, cards)} dim={!v.owned} testId={`card-bestiary-variant-art-${v.id}`} status={v.owned ? <span className="eco-owned">In your collection</span> : <span className="eco-unseen">Not collected</span>} /></div>
        <div className="da-vcopy"><div className="eyebrow">{v.parent_name}</div><div className="row-title">{v.label}</div>
          <div className="bst-credit"><Flag size={12} /><span>{v.founder_username ? <>First found by <b>{v.founder_username}</b>{v.discovered_at && <time> {fmtDate(v.discovered_at)}</time>}</> : 'Not found yet'}</span></div>
          {v.owned ? <span className="eco-owned">In your collection</span> : <span className="eco-unseen">Unowned</span>}</div>
      </article>)}</div>}
    <div className="eco-pager">
      <button className="btn secondary" disabled={page === 0 || rows === null} onClick={() => setPage(page - 1)} data-testid="button-variants-prev"><ArrowLeft size={14} /> Prev</button>
      <span className="row-sub" data-testid="text-variants-page">Page {page + 1} of {pages} · {filteredRows.length.toLocaleString()} variants</span>
      <CardPageSizeSelect value={pageSize} onChange={onPageSizeChange} testId="select-bestiary-variants-page-size-bottom" />
      <button className="btn secondary" disabled={page + 1 >= pages || rows === null} onClick={() => setPage(page + 1)} data-testid="button-variants-next">Next <ArrowRight size={14} /></button>
    </div>
  </>;
}

/* ---------------- Admin ---------------- */

export function useAdminPendingArt() {
  const [pending, setPending] = useState<number | null>(null);
  const load = useCallback(async () => { try { const r = await adminArtQueue('pending', 0); setPending(r.pending); } catch { /* badge is advisory */ } }, []);
  useEffect(() => { void load(); }, [load]);
  useFinitePoll(() => void load(), 30000, 20);
  return { pending, load };
}

const QUEUE_TABS: { id: ArtStatus; label: string }[] = [{ id: 'pending', label: 'Pending' }, { id: 'revision', label: 'Revision requested' }, { id: 'approved', label: 'Approved' }, { id: 'withdrawn', label: 'Removed' }];

export function AdminArtReviews({ notify, focusId, onCount, onChanged }: { notify: Notify; focusId: string | null; onCount: () => void; onChanged: () => void }) {
  const [status, setStatus] = useState<ArtStatus>('pending');
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ entries: DiscoverySubmission[]; total: number; pending: number } | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const req = useRef(0);
  const load = useCallback(async () => {
    const n = ++req.current; setLoading(true); setError('');
    try { const r = await adminArtQueue(status, page); if (n === req.current) setData(r); }
    catch (e) { if (n === req.current) setError(errText(e)); }
    finally { if (n === req.current) setLoading(false); }
  }, [status, page]);
  useEffect(() => { void load(); }, [load]);
  useFinitePoll(() => void load(), 30000, 20);
  useEffect(() => { if (!focusId || !data) return; document.getElementById(`art-review-${focusId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [focusId, data]);
  const done = (m: string) => { notify(m, 'success'); void load(); onCount(); onChanged(); };
  const pages = data ? Math.max(1, Math.ceil(data.total / ADMIN_ART_PAGE)) : 1;
  return <div className="page-wrap" data-testid="page-admin-art">
    <div className="page-heading"><div><div className="eyebrow">Admin · founder submissions{data ? ` · ${data.pending} pending` : ''}</div><h1>Art reviews</h1><p className="subhead">First fusion discoverers can submit shared artwork. Founders see it privately while it is reviewed; approving publishes it for every player. Approved art can be sent back for revision, which removes it from public view. Variant art is managed in Admin Catalog.</p></div>
      <button className="btn secondary" onClick={() => { void load(); onCount(); }} disabled={loading} data-testid="button-refresh-art-queue"><RefreshCw size={15} />Refresh</button></div>
    <div className="ol-tabs" role="tablist" style={{ marginBottom: 14 }}>{QUEUE_TABS.map((t) => <button key={t.id} role="tab" aria-selected={status === t.id} className={`ol-tab ${status === t.id ? 'on' : ''}`} onClick={() => { setStatus(t.id); setPage(0); }} data-testid={`tab-art-queue-${t.id}`}>{t.label}{t.id === 'pending' && data?.pending ? ` (${data.pending})` : ''}</button>)}</div>
    {error ? <div className="notice error" role="alert" data-testid="error-art-queue"><strong>Could not load the review queue</strong><br />{error}<div style={{ marginTop: 10 }}><button className="btn secondary" onClick={() => void load()} data-testid="button-retry-art-queue"><RefreshCw size={15} />Retry</button></div></div>
      : loading && !data ? <div className="grid">{[0, 1, 2].map((i) => <div key={i} className="loading-shimmer" style={{ height: 140 }} />)}</div>
      : !data?.entries.length ? <div className="empty-state" data-testid="empty-art-queue"><div className="empty-mark"><Shield size={22} /></div><h3>{status === 'pending' ? 'Queue clear' : 'Nothing here'}</h3><p>{status === 'pending' ? 'No founder artwork is waiting. New submissions arrive in your inbox.' : 'No submissions in this state.'}</p></div>
      : <div className="da-queue">{data.entries.map((s) => <ReviewCard key={s.id} s={s} focused={s.id === focusId} done={done} />)}</div>}
    {pages > 1 && <div className="eco-pager"><button className="btn secondary" disabled={page === 0 || loading} onClick={() => setPage(page - 1)} data-testid="button-art-queue-prev"><ArrowLeft size={14} /> Prev</button><span className="row-sub">Page {page + 1} of {pages}</span><button className="btn secondary" disabled={page + 1 >= pages || loading} onClick={() => setPage(page + 1)} data-testid="button-art-queue-next">Next <ArrowRight size={14} /></button></div>}
  </div>;
}

function ReviewCard({ s, focused, done }: { s: DiscoverySubmission; focused: boolean; done: (m: string) => void }) {
  const src = useSignedUrl(`discovery:${s.image_path}`);
  const [note, setNote] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const initialTraits = () => ({ element: s.fusion_traits?.element ?? 'Air', secondaryElement: s.fusion_traits?.secondary_element ?? '',
    tertiaryElement: s.fusion_traits?.tertiary_element ?? '' }) as FusionElements;
  const [elements, setElements] = useState<FusionElements>(initialTraits);
  const [elementsEdited, setElementsEdited] = useState(false);
  const traitsKey = JSON.stringify(s.fusion_traits);
  useEffect(() => { if (!elementsEdited) setElements(initialTraits()); }, [traitsKey, elementsEdited]);
  const canEditElements = s.kind === 'fusion' && s.fusion_traits && s.fusion_available_elements?.length && s.fusion_ingredients?.length;
  const act = async (decision: 'approve' | 'revision') => {
    if (decision === 'revision' && !note.trim()) { setError('A revision note is required so the founder knows what to change.'); return; }
    if (decision === 'approve' && canEditElements && !validFusionElements(elements, s.fusion_available_elements!, s.fusion_ingredients!.length)) {
      setError('Correct the elements to match the ingredients before approving. Elements cannot repeat, and a third element requires three ingredients.'); return;
    }
    setBusy(true); setError('');
    try {
      const r = await reviewDiscoveryArt(s, decision, note.trim(), canEditElements ? elements : undefined);
      done(r.already_applied ? 'That review was already applied.' : decision === 'approve' ? `${s.name} art approved and shared.` : s.status === 'approved' ? `${s.name} art removed from public view; revision requested.` : `Revision requested for ${s.name}.`);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const reviewable = s.status === 'pending' || s.status === 'approved' || s.status === 'revision';
  return <article id={`art-review-${s.id}`} className={`panel da-review ${focused ? 'focus' : ''}`} data-testid={`card-art-review-${s.id}`}>
    <div className="da-frame">{src ? <img src={src} alt={`Submitted art for ${s.name}`} data-testid={`img-art-review-${s.id}`} /> : <span className="row-sub">Loading image...</span>}</div>
    <div className="da-review-body">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><span className="pill">{s.kind === 'variant' ? 'Variant' : 'Fusion'}</span><ArtStatusBadge status={s.status} testId={`status-art-review-${s.id}`} /></div>
      <h3 style={{ margin: '8px 0 2px' }} data-testid={`text-art-review-name-${s.id}`}>{s.name}</h3>
      <div className="row-sub">By {s.username} · {new Date(s.created_at).toLocaleString()}{s.reviewed_at ? ` · reviewed ${new Date(s.reviewed_at).toLocaleDateString()}` : ''}</div>
      <code className="da-code">{s.identity}</code>
      {s.note && <div className="da-note"><strong>Last note</strong>{s.note}</div>}
      {canEditElements ? <div style={{ marginTop: 12 }}>
        <strong>Fusion elements</strong>
        <p className="row-sub">Ingredients: {s.fusion_ingredients!.map(ingredient => `${ingredient.name} (${[ingredient.element, ingredient.secondary_element, ingredient.tertiary_element].filter(Boolean).join(' / ') || 'historical traits unavailable'})`).join(' + ')}</p>
        <FusionElementFields value={elements} available={s.fusion_available_elements!} thirdEnabled={s.fusion_ingredients!.length === 3}
          disabled={busy || s.status !== 'pending'} testPrefix={`review-${s.id}`}
          onChange={value => { setElements(value); setElementsEdited(true); }} />
        <p className="row-sub">Approval saves these elements and the shared artwork together. Element corrections apply to this fusion’s current and future copies; Power, rarity and private artwork are unchanged.</p>
      </div> : s.kind === 'fusion' && <div className="notice">{s.fusion_traits ? 'Ingredient elements are unavailable for this older fusion. Request changes before approving it.' : 'Element editing will be available in a future update.'}</div>}
      {reviewable && <>
        <label className="field" style={{ marginTop: 10 }}><span>{s.status === 'approved' ? 'Reason for removal (required)' : 'Revision note (required to request changes)'}</span><textarea className="input" rows={2} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} data-testid={`input-art-review-note-${s.id}`} /></label>
        <div className="da-actions">
          {s.status !== 'approved' && <button className="btn" disabled={busy || (s.kind === 'fusion' && !!s.fusion_traits && !canEditElements)} onClick={() => void act('approve')} data-testid={`button-approve-art-${s.id}`}><Check size={15} />{busy ? 'Working...' : 'Approve & share'}</button>}
          <button className="btn secondary" disabled={busy || !note.trim()} onClick={() => void act('revision')} data-testid={`button-revision-art-${s.id}`}>{s.status === 'approved' ? <><Trash2 size={15} />Remove & request revision</> : 'Request revision'}</button>
        </div>
      </>}
      {error && <div className="notice error" role="alert" data-testid={`error-art-review-${s.id}`}>{error}</div>}
    </div>
  </article>;
}

/** Admin-created cosmetic variants for any catalog identity. */
const VARIANT_ELEMENTS: ElementType[] = ['Air', 'Water', 'Earth'];
const VARIANT_RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'];
const DEFAULT_VARIANT_STATS: VariantCardStats = { element: 'Earth', power: 1, rarity: 'common' };
const normalizeStats = (s?: VariantCardStats | null): VariantCardStats => ({
  element: s?.element ?? DEFAULT_VARIANT_STATS.element,
  secondary_element: s?.secondary_element ?? null,
  tertiary_element: s?.tertiary_element ?? null,
  power: Number.isInteger(s?.power) ? s!.power : DEFAULT_VARIANT_STATS.power,
  rarity: s?.rarity ?? DEFAULT_VARIANT_STATS.rarity,
});

export function AdminVariantCatalogTab({ notify, onChanged, onManageRaid }: {
  notify: Notify;
  onChanged: () => void;
  onManageRaid?: () => void;
}) {
  const [rows, setRows] = useState<CardVariant[] | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<AdminVariantSort>('name');
  const [animation, setAnimation] = useState<'all' | 'animated' | 'standard'>('all');
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [standaloneSupported, setStandaloneSupported] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createLabel, setCreateLabel] = useState('');
  const [createParent, setCreateParent] = useState('');
  const [selectedParent, setSelectedParent] = useState<AdminCatalogEntry | null>(null);
  const [parentSearch, setParentSearch] = useState('');
  const [parentRows, setParentRows] = useState<AdminCatalogEntry[]>([]);
  const [parentLoading, setParentLoading] = useState(false);
  const [createError, setCreateError] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [createArtFile, setCreateArtFile] = useState<File | null>(null);
  const [createCropSource, setCreateCropSource] = useState<File | null>(null);
  const [pendingCreatedVariant, setPendingCreatedVariant] = useState<CardVariant | null>(null);
  const [exclusive, setExclusive] = useState(false);
  const [beastdokuReward, setBeastdokuReward] = useState(false);
  const [element, setElement] = useState<ElementType>('Earth');
  const [secondary, setSecondary] = useState<ElementType | ''>('');
  const [tertiary, setTertiary] = useState<ElementType | ''>('');
  const [power, setPower] = useState('1');
  const [rarity, setRarity] = useState<Rarity>('common');
  const createId = useRef<`${string}-${string}-${string}-${string}-${string}`>(crypto.randomUUID());
  const parentRequest = useRef(0);
  const request = useRef(0);
  const load = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setError('');
    try {
      const result = await variantCatalog(null, '', 0, 40, true);
      setStandaloneSupported(result.standalone_cards === true);
      if (id === request.current) setRows(result.entries);
    } catch (cause) {
      if (id === request.current) setError(errText(cause));
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (!createOpen || createParent === '__standalone__') return;
    const requestId = ++parentRequest.current;
    const timer = window.setTimeout(() => {
      setParentLoading(true);
      setCreateError('');
      void adminCatalogFiltered('animal', parentSearch.trim(), 1).then((result) => {
        if (parentRequest.current === requestId) setParentRows(result.entries);
      }).catch((cause) => {
        if (parentRequest.current === requestId) setCreateError(errText(cause));
      }).finally(() => {
        if (parentRequest.current === requestId) setParentLoading(false);
      });
    }, 220);
    return () => {
      window.clearTimeout(timer);
      if (parentRequest.current === requestId) parentRequest.current += 1;
    };
  }, [createOpen, createParent, parentSearch]);
  useEffect(() => {
    void load();
    return () => { request.current += 1; };
  }, [load]);
  useFinitePoll(() => void load(), 60000, 10);
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return (rows ?? []).filter((variant) => {
      const isAnimated = variantIsAnimated(variant);
      const matchesAnimation = animation === 'all' || (animation === 'animated' ? isAnimated : !isAnimated);
      const matchesSearch = !needle || [variant.parent_name, variant.label, variant.id]
        .some((value) => value.toLocaleLowerCase().includes(needle));
      return matchesAnimation && matchesSearch;
    }).sort((a, b) => compareAdminVariants(a, b, sort));
  }, [rows, query, animation, sort]);
  const animatedCount = (rows ?? []).filter(variantIsAnimated).length;
  const standardCount = (rows?.length ?? 0) - animatedCount;
  const pages = Math.max(1, Math.ceil(filteredRows.length / 20));
  const visibleRows = filteredRows.slice(page * 20, (page + 1) * 20);
  useEffect(() => { setPage(0); }, [query, animation, sort]);
  useEffect(() => { setPage((current) => Math.min(current, pages - 1)); }, [pages]);
  const changed = useCallback((message: string) => {
    notify(message, 'success');
    onChanged();
    void load();
  }, [load, notify, onChanged]);
  const clearVariantCreator = () => {
    createId.current = crypto.randomUUID();
    setCreateLabel('');
    setCreateParent('');
    setSelectedParent(null);
    setParentSearch('');
    setExclusive(false);
    setBeastdokuReward(false);
    setCreateArtFile(null);
    setPendingCreatedVariant(null);
  };
  const saveCreatedVariantArt = async (variant: CardVariant, file: File) => {
    const fresh = await uploadVariantArt(file);
    try {
      await adminVariant('update', { id: variant.id, image_path: fresh });
    } catch (saveError) {
      let current;
      try {
        current = await variantCatalog(variant.parent_identity, variant.label, 0);
      } catch {
        throw new Error(`Variant "${variant.label}" was created, but its artwork save could not be confirmed. The uploaded image was kept. Check the variant row before retrying. ${errText(saveError)}`);
      }
      const savedVariant = current.entries.find((entry) => entry.id === variant.id);
      if (savedVariant?.image_path === fresh) return;
      if (!savedVariant) {
        throw new Error(`Variant "${variant.label}" was created, but its artwork save could not be confirmed. The uploaded image was kept. Check the variant row before retrying. ${errText(saveError)}`);
      }
      try { await discardFreshUpload(fresh); } catch { /* Preserve the original save error. */ }
      throw saveError;
    }
  };
  const createVariant = async (event: React.FormEvent) => {
    event.preventDefault();
    const pending = pendingCreatedVariant;
    if (pending) {
      setCreateBusy(true);
      setCreateError('');
      try {
        if (createArtFile) await saveCreatedVariantArt(pending, createArtFile);
        clearVariantCreator();
        changed(createArtFile
          ? `Variant "${pending.label}" created with artwork.`
          : `Variant "${pending.label}" created without artwork.`);
      } catch (cause) {
        setCreateError(errText(cause));
      } finally {
        setCreateBusy(false);
      }
      return;
    }
    const label = createLabel.trim();
    if (!label) { setCreateError('Enter a name for the variant.'); return; }
    if (!createParent) { setCreateError('Choose an animal card or standalone card.'); return; }
    const numericPower = Number(power);
    const standalone = createParent === '__standalone__';
    if (standalone && (!Number.isInteger(numericPower) || numericPower < 0 || numericPower > 10)) {
      setCreateError('Power must be a whole number from 0 to 10.');
      return;
    }
    setCreateBusy(true);
    setCreateError('');
    try {
      const created = await adminVariant('create', {
        request_id: createId.current,
        parent_identity: standalone ? null : createParent,
        standalone,
        label,
        exclusive: exclusive || beastdokuReward,
        beastdoku_reward: beastdokuReward,
        ...(standalone ? {
          standalone_stats: {
            element, secondary_element: secondary || null,
            tertiary_element: tertiary || null, power: numericPower, rarity,
          },
        } : {}),
      });
      if (createArtFile) {
        setPendingCreatedVariant(created);
        await saveCreatedVariantArt(created, createArtFile);
      }
      clearVariantCreator();
      changed(createArtFile ? `Variant "${label}" created with artwork.` : `Variant "${label}" created.`);
    } catch (cause) {
      setCreateError(errText(cause));
    } finally {
      setCreateBusy(false);
    }
  };

  return <section aria-label="Variant card catalog" data-testid="admin-variant-catalog">
    <div className="soft-panel" style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div className="row-title">All variant cards</div>
        <button type="button" className="btn" onClick={() => { setCreateOpen((open) => !open); setCreateError(''); }} data-testid="button-open-create-variant">
          <Plus size={15} />{createOpen ? 'Close form' : 'Create variant'}
        </button>
      </div>
      <p className="row-sub">Search variants across the animal catalog. Mark a variant exclusive to remove it from random shop and crate drops, or upload art; still images open the crop editor and GIF animation is preserved.</p>
      <div className="row-sub" data-testid="text-admin-variant-counts">
        {rows === null ? 'Loading variant cards…' : `${rows.length.toLocaleString()} total · ${animatedCount.toLocaleString()} animated · ${standardCount.toLocaleString()} standard`}
      </div>
    </div>
    {createOpen && <form onSubmit={(event) => void createVariant(event)} className="soft-panel" style={{ marginBottom: 14, display: 'grid', gap: 10 }} data-testid="form-create-catalog-variant">
      <div>
        <div className="row-title">Create a variant card</div>
        <p className="row-sub">Attach it to an animal, or make it a standalone card. You can add its artwork here or later from the catalog row.</p>
      </div>
      <label className="field" style={{ margin: 0 }}>
        <span>Variant name</span>
        <input className="input" value={createLabel} maxLength={40} onChange={(event) => setCreateLabel(event.target.value)} placeholder="For example, Beastdoku" data-testid="input-catalog-new-variant-label" />
      </label>
      <label className="field" style={{ margin: 0 }}>
        <span>Find an animal card to attach</span>
        <input className="input" value={parentSearch} onChange={(event) => setParentSearch(event.target.value)} placeholder="Search the animal catalog" data-testid="input-catalog-variant-parent-search" />
      </label>
      <label className="field" style={{ margin: 0 }}>
        <span>Card type</span>
        <select className="input" value={createParent} onChange={(event) => {
          const value = event.target.value;
          setCreateParent(value);
          setSelectedParent(parentRows.find((row) => row.identity === value) ?? null);
          setCreateError('');
        }} data-testid="select-catalog-variant-parent">
          <option value="">Choose an animal or standalone card</option>
          {standaloneSupported && <option value="__standalone__">Standalone card</option>}
          {selectedParent && !parentRows.some((row) => row.identity === selectedParent.identity) && <option value={selectedParent.identity}>{selectedParent.name}</option>}
          {parentRows.map((row) => <option key={row.identity} value={row.identity}>{row.name} · {row.rarity}</option>)}
        </select>
        {parentLoading && <small className="row-sub">Searching animal cards…</small>}
      </label>
      <div className="field" style={{ margin: 0 }} data-testid="field-catalog-new-variant-art">
        <span>Variant artwork (optional)</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <label className="btn secondary" style={{ cursor: 'pointer' }}>
            <ImagePlus size={15} />{createArtFile ? 'Replace artwork' : 'Upload artwork'}
            <input type="file" hidden accept={VARIANT_ART_TYPES.join(',')} disabled={createBusy} onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file) return;
              const validation = validateVariantArt(file);
              if (validation) { setCreateError(validation); return; }
              setCreateError('');
              if (file.type === 'image/gif' || file.type === 'video/mp4') setCreateArtFile(file);
              else setCreateCropSource(file);
            }} data-testid="input-catalog-new-variant-art" />
          </label>
          {createArtFile && <>
            <span className="row-sub" data-testid="text-catalog-new-variant-art">{createArtFile.name} · {(createArtFile.size / 1048576).toFixed(2)} MB</span>
            <button type="button" className="btn ghost" disabled={createBusy} onClick={() => setCreateArtFile(null)} data-testid="button-remove-catalog-new-variant-art">Remove image</button>
          </>}
        </div>
        <small className="row-sub">Still images open a crop tool before saving. GIF and MP4 animation is preserved; files must be 8 MB or smaller.</small>
        {pendingCreatedVariant && <small className="row-sub" role="status">The variant has been created. Save its selected image or finish without artwork.</small>}
      </div>
      {createParent === '__standalone__' && <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))', gap: 8 }}>
        <label className="field"><span>Element</span><select className="input" value={element} onChange={(event) => setElement(event.target.value as ElementType)}>{VARIANT_ELEMENTS.map((value) => <option key={value}>{value}</option>)}</select></label>
        <label className="field"><span>Second element</span><select className="input" value={secondary} onChange={(event) => setSecondary(event.target.value as ElementType | '')}><option value="">None</option>{VARIANT_ELEMENTS.filter((value) => value !== element).map((value) => <option key={value}>{value}</option>)}</select></label>
        <label className="field"><span>Third element</span><select className="input" value={tertiary} onChange={(event) => setTertiary(event.target.value as ElementType | '')}><option value="">None</option>{VARIANT_ELEMENTS.filter((value) => value !== element && value !== secondary).map((value) => <option key={value}>{value}</option>)}</select></label>
        <label className="field"><span>Power</span><input className="input" type="number" min={0} max={10} step={1} value={power} onChange={(event) => setPower(event.target.value)} /></label>
        <label className="field"><span>Rarity</span><select className="input" value={rarity} onChange={(event) => setRarity(event.target.value as Rarity)}>{VARIANT_RARITIES.map((value) => <option key={value} value={value}>{value === 'mythical' ? 'Mythical' : value[0].toUpperCase() + value.slice(1)}</option>)}</select></label>
      </div>}
      <div style={{ display: 'grid', gap: 8 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 700 }}>
          <input type="checkbox" checked={exclusive || beastdokuReward} onChange={(event) => setExclusive(event.target.checked)} disabled={beastdokuReward} data-testid="checkbox-catalog-variant-exclusive" />
          Exclusive · excluded from random shop and crate drops
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 700 }}>
          <input type="checkbox" checked={beastdokuReward} onChange={(event) => { setBeastdokuReward(event.target.checked); if (event.target.checked) setExclusive(true); }} data-testid="checkbox-catalog-variant-beastdoku" />
          Beastdoku milestone reward · exclusive and randomly awarded for wins
        </label>
      </div>
      {createError && <div className="notice error" role="alert" data-testid="error-create-catalog-variant">{createError}</div>}
      <button className="btn" disabled={createBusy || (!pendingCreatedVariant && (!createLabel.trim() || !createParent))} data-testid="button-create-catalog-variant">
        <Plus size={15} />{createBusy ? pendingCreatedVariant ? 'Saving artwork…' : 'Creating…' : pendingCreatedVariant ? createArtFile ? 'Save artwork & finish' : 'Finish without artwork' : 'Create variant'}
      </button>
    </form>}
    {createCropSource && <QuickArtDialog
      entry={{ name: createLabel.trim() || 'New variant', category: 'Variant' }}
      file={createCropSource}
      outputFormat="image/webp"
      close={() => setCreateCropSource(null)}
      done={() => setCreateCropSource(null)}
      onSave={async (cropped) => { setCreateArtFile(cropped); setCreateError(''); }}
      saveLabel="Use cropped image"
      footerNote="Still images are saved as optimized square WebP. Animated GIF and MP4 files keep their original animation and upload unchanged."
      successMessage="Image ready to save with the variant."
      contextLabel="Variant artwork"
    />}
    <div className="toolbar da-variant-controls" style={{ marginBottom: 14 }}>
      <label className="da-variant-search"><Search size={16} /><input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search variant, animal, or ID" aria-label="Search variant cards" data-testid="input-admin-variant-search" /></label>
      <select className="select" value={sort} onChange={(event) => setSort(event.target.value as AdminVariantSort)} aria-label="Sort variant cards" data-testid="select-admin-variant-sort">
        <option value="name">Name (A–Z)</option>
        <option value="newest_art">Newest art</option>
      </select>
      <select className="select" value={animation} onChange={(event) => setAnimation(event.target.value as typeof animation)} aria-label="Filter variant cards by animation" data-testid="select-admin-variant-animation">
        <option value="all">All variants</option>
        <option value="animated">Animated ({animatedCount})</option>
        <option value="standard">Standard · not animated ({standardCount})</option>
      </select>
      <button type="button" className="btn secondary" onClick={() => void load()} disabled={loading} data-testid="button-refresh-admin-variants"><RefreshCw size={15} />{loading ? 'Refreshing…' : 'Refresh'}</button>
    </div>
    {error && <div className="notice error" role="alert" data-testid="error-admin-variant-catalog">
      <strong>Could not load variant cards</strong><br />{error}
      <div style={{ marginTop: 10 }}><button className="btn secondary" onClick={() => void load()} disabled={loading} data-testid="button-retry-admin-variants"><RefreshCw size={15} />Retry</button></div>
    </div>}
    {rows === null
      ? <div className="grid">{[0, 1, 2].map((index) => <div key={index} className="loading-shimmer" style={{ height: 120 }} />)}</div>
      : !filteredRows.length
        ? <div className="empty-state" data-testid="empty-admin-variant-catalog"><div className="empty-mark"><Layers size={22} /></div><h3>{rows.length ? 'Nothing matches' : 'No variant cards yet'}</h3><p>{rows.length ? 'Try another name or animation filter.' : 'Variant cards will appear here when they are created.'}</p></div>
        : <div className="panel" style={{ padding: 8, display: 'grid', gap: 8 }}>
          {visibleRows.map((variant) => <AdminVariantRow key={variant.id} v={variant} changed={changed} standaloneSupported onManageRaid={onManageRaid} />)}
        </div>}
    {pages > 1 && <div className="eco-pager">
      <button type="button" className="btn secondary" disabled={page === 0 || loading} onClick={() => setPage((current) => current - 1)} data-testid="button-admin-variants-prev"><ArrowLeft size={14} />Previous</button>
      <span className="row-sub" data-testid="text-admin-variants-page">Page {page + 1} of {pages} · {filteredRows.length.toLocaleString()} variants</span>
      <button type="button" className="btn secondary" disabled={page + 1 >= pages || loading} onClick={() => setPage((current) => current + 1)} data-testid="button-admin-variants-next">Next <ArrowRight size={14} /></button>
    </div>}
  </section>;
}

export function AdminVariantManager({ parentIdentity, parentName, close, notify, onChanged, backToCard = false, exclusiveOnly = false, createOnly = false, allowArtUpload = false, onVariantCreated }: {
  parentIdentity: string | null;
  parentName: string;
  close: () => void;
  notify: Notify;
  onChanged: () => void;
  backToCard?: boolean;
  exclusiveOnly?: boolean;
  createOnly?: boolean;
  allowArtUpload?: boolean;
  onVariantCreated?: (variant: CardVariant) => void;
}) {
  useEffect(() => lockPageScroll(), []);
  const [rows, setRows] = useState<CardVariant[] | null>(null); const [total, setTotal] = useState(0);
  const [newestCreatedVariant, setNewestCreatedVariant] = useState<CardVariant | null>(null);
  const [standaloneSupported, setStandaloneSupported] = useState(false); const [error, setError] = useState('');
  const [label, setLabel] = useState(''); const [busy, setBusy] = useState(false); const [page, setPage] = useState(0);
  const [artPrompt, setArtPrompt] = useState('');
  const [generationFailed, setGenerationFailed] = useState(false);
  const [exclusive, setExclusive] = useState(false);
  const [soloRaidDenEnemy, setSoloRaidDenEnemy] = useState(false);
  const [element, setElement] = useState<ElementType>('Earth'); const [secondary, setSecondary] = useState<ElementType | ''>('');
  const [tertiary, setTertiary] = useState<ElementType | ''>(''); const [power, setPower] = useState('1'); const [rarity, setRarity] = useState<Rarity>('common');
  const [createArtFile, setCreateArtFile] = useState<File | null>(null);
  const [createCropSource, setCreateCropSource] = useState<File | null>(null);
  const createId = useRef<`${string}-${string}-${string}-${string}-${string}`>(crypto.randomUUID());
  const filter = parentIdentity ?? '__standalone__';
  const load = useCallback(async () => {
    setError('');
    try {
      const r = await variantCatalog(filter, '', page);
      const entries = page === 0 && newestCreatedVariant
        ? [r.entries.find((variant) => variant.id === newestCreatedVariant.id) ?? newestCreatedVariant, ...r.entries.filter((variant) => variant.id !== newestCreatedVariant.id)].slice(0, 50)
        : r.entries;
      setRows(entries); setTotal(r.total); setStandaloneSupported(r.standalone_cards === true);
    } catch (e) { setError(errText(e)); setRows((x) => x ?? []); }
  }, [filter, newestCreatedVariant, page]);
  useEffect(() => { void load(); }, [load]);
  useFinitePoll(() => void load(), 30000, 10);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[data-testid="dialog-quick-art"]')) close(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [close]);
  const changed = (m: string, created?: CardVariant) => {
    notify(m, 'success');
    if (created) {
      setNewestCreatedVariant(created);
      setPage(0);
      setRows((current) => [created, ...(current ?? []).filter((variant) => variant.id !== created.id)].slice(0, 50));
    } else {
      void load();
    }
    onChanged();
    if (created) onVariantCreated?.(created);
  };
  const create = async (e: React.FormEvent) => {
    e.preventDefault(); const l = label.trim(); if (!l) return;
    const numericPower = Number(power);
    if (parentIdentity === null && (!standaloneSupported || !Number.isInteger(numericPower) || numericPower < 0 || numericPower > 10)) {
      setError(standaloneSupported ? 'Power must be a whole number from 0 to 10.' : 'Standalone variant cards are not available yet.');
      return;
    }
    setBusy(true); setError('');
    let uploadedPath: string | null = null;
    try {
      if (createArtFile) uploadedPath = await uploadVariantArt(createArtFile);
      const created = await adminVariant('create', {
        request_id: createId.current, parent_identity: parentIdentity, label: l, exclusive: exclusive || exclusiveOnly || soloRaidDenEnemy,
        ...(uploadedPath ? { image_path: uploadedPath } : {}),
        ...(parentIdentity === null ? {
          standalone: true,
          standalone_stats: { element, secondary_element: secondary || null, tertiary_element: tertiary || null, power: numericPower, rarity },
          solo_raid_den_enemy: soloRaidDenEnemy,
        } : {}),
      });
      uploadedPath = null;
      createId.current = crypto.randomUUID(); setLabel(''); setExclusive(false); setSoloRaidDenEnemy(false); setCreateArtFile(null);
      changed(parentIdentity === null ? `Standalone card "${l}" created.` : `Variant "${l}" created.`, created);
    } catch (cause) {
      if (uploadedPath) {
        try {
          const current = await variantCatalog(parentIdentity, l, 0);
          const saved = current.entries.find((variant) => variant.label === l && variant.image_path === uploadedPath);
          if (saved) {
            uploadedPath = null;
            createId.current = crypto.randomUUID(); setLabel(''); setExclusive(false); setSoloRaidDenEnemy(false); setCreateArtFile(null);
            changed(parentIdentity === null ? `Standalone card "${l}" created with artwork.` : `Variant "${l}" created with artwork.`, saved);
            return;
          }
          await discardFreshUpload(uploadedPath);
          uploadedPath = null;
        } catch {
          setError(`The variant save could not be confirmed. The uploaded art was kept safely; refresh the variant list before retrying. ${errText(cause)}`);
          return;
        }
      }
      setError(errText(cause));
    } finally { setBusy(false); }
  };
  const generateVariant = async () => {
    const trimmedLabel = label.trim();
    const trimmedPrompt = artPrompt.trim();
    if (!parentIdentity || !trimmedLabel || !trimmedPrompt) {
      setError('Choose an animal, enter a variant name, and describe the art style.');
      return;
    }
    setBusy(true); setError(''); setGenerationFailed(false);
    let uploadedPath: string | null = null;
    try {
      const generatedFile = await adminGenerateVariantArt(parentIdentity, trimmedPrompt);
      uploadedPath = await uploadVariantArt(generatedFile);
      const created = await adminVariant('create', {
        request_id: createId.current,
        parent_identity: parentIdentity,
        label: trimmedLabel,
        exclusive: exclusive || exclusiveOnly,
        image_path: uploadedPath,
      });
      uploadedPath = null;
      createId.current = crypto.randomUUID();
      setLabel('');
      setArtPrompt('');
      setExclusive(false);
      setSoloRaidDenEnemy(false);
      changed(`Variant "${trimmedLabel}" created with generated artwork.`, created);
    } catch (cause) {
      if (uploadedPath) {
        try {
          const latest = await variantCatalog(parentIdentity, trimmedLabel, 0);
          const savedVariant = latest.entries.find((variant) => variant.label === trimmedLabel && variant.image_path === uploadedPath);
          if (savedVariant) {
            uploadedPath = null;
            createId.current = crypto.randomUUID();
            setLabel('');
            setArtPrompt('');
            setExclusive(false);
            setSoloRaidDenEnemy(false);
            changed(`Variant "${trimmedLabel}" created with generated artwork.`, savedVariant);
            return;
          }
          await discardFreshUpload(uploadedPath);
          uploadedPath = null;
        } catch {
          setError(`The variant save could not be confirmed. The uploaded art was kept safely; refresh the variant list before retrying. ${errText(cause)}`);
          return;
        }
      }
      setGenerationFailed(true);
      setError(variantArtworkErrorMessage(cause));
    } finally { setBusy(false); }
  };
  return createPortal(<div role="dialog" aria-modal="true" aria-label={`Variants for ${parentName}`} onClick={close} className="da-modal">
    <div className="panel da-variant-manager" onClick={(e) => e.stopPropagation()} data-testid="dialog-admin-variants">
      <div className="da-variant-manager-header"><div><div className="eyebrow">{parentIdentity ? 'Variant cards and cosmetic styles' : 'Standalone playable variants'}</div><h2>{parentName}</h2>{parentIdentity && <code className="da-code">{parentIdentity}</code>}</div><button type="button" className="btn secondary da-variant-manager-back" onClick={close} aria-label={backToCard ? 'Back to card' : 'Back to collection'} data-testid="button-close-variants"><ArrowLeft size={15} />{backToCard ? 'Back to card' : 'Back'}</button></div>
      <p className="row-sub" style={{ margin: '10px 0' }}>{createOnly
        ? 'Create a reward-only variant for this animal. Its stats inherit from the base card, and it will be excluded from random shop and crate drops.'
        : parentIdentity
          ? 'Every owned variant is also a separate playable card. The cosmetic equip on a base card remains available; card stats inherit from this parent unless an admin sets an override. Inactive variants stop dropping.'
          : 'Create original creatures such as Mothman as independent cards. They do not require a base animal, and their stats and art are set here. Inactive variants stop dropping.'}</p>
      {parentIdentity === null && !standaloneSupported
        ? <div className="notice" role="status" data-testid="notice-standalone-migration">Standalone variant cards are not available yet.</div>
        : <form onSubmit={create} className="da-create" style={{ flexWrap: 'wrap' }}>
          <label className="field" style={{ flex: '1 1 180px', margin: 0 }}><span>{parentIdentity ? 'New variant label' : 'New standalone card name'}</span><input className="input" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} placeholder={parentIdentity ? 'e.g. Moonlit, Autumn coat' : 'e.g. Mothman'} data-testid="input-new-variant-label" /></label>
            {parentIdentity && <label className="field" style={{ flex: '2 1 280px', margin: 0 }}><span>Cloudflare art prompt</span><textarea className="input" rows={3} value={artPrompt} maxLength={900} onChange={(e) => setArtPrompt(e.target.value)} placeholder={`e.g. ${parentName} in a watercolor style`} data-testid="input-new-variant-art-prompt" /><span className="row-sub">Generation sends this animal’s published catalog image and name to Cloudflare as a reference. Add shared catalog art first if the reference is missing.</span></label>}
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 220px', fontSize: 12, fontWeight: 700 }}><input type="checkbox" checked={exclusive || exclusiveOnly} disabled={exclusiveOnly} onChange={(e) => setExclusive(e.target.checked)} data-testid="checkbox-new-variant-exclusive" />Exclusive · exclude from random shop and crate drops{exclusiveOnly ? ' · required for this reward' : ''}</label>
          {parentIdentity === null && <label style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 240px', fontSize: 12, fontWeight: 700 }}>
            <input type="checkbox" checked={soloRaidDenEnemy} onChange={(e) => setSoloRaidDenEnemy(e.target.checked)} data-testid="checkbox-new-variant-solo-raid" />
            Make available as a Solo Raid Den enemy and one-time card reward
          </label>}
          {parentIdentity === null && soloRaidDenEnemy && <span className="row-sub">This card is exclusive to Solo Raid Dens. Add its shared art before players can choose it.</span>}
          {allowArtUpload && <div className="field" style={{ flex: '1 1 100%', margin: 0 }} data-testid="field-community-goal-variant-art">
            <span>Variant artwork (optional)</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <label className="btn secondary" style={{ cursor: 'pointer' }}><ImagePlus size={15} />{createArtFile ? 'Replace artwork' : 'Upload artwork'}
                <input type="file" hidden accept={VARIANT_ART_TYPES.join(',')} disabled={busy} onChange={(event) => {
                  const file = event.currentTarget.files?.[0]; event.currentTarget.value = '';
                  if (!file) return;
                  const validation = validateVariantArt(file);
                  if (validation) { setError(validation); return; }
                  setError('');
                  if (file.type === 'image/gif' || file.type === 'video/mp4') setCreateArtFile(file);
                  else setCreateCropSource(file);
                }} data-testid="input-community-goal-variant-art" />
              </label>
              {createArtFile && <><span className="row-sub">{createArtFile.name} · {(createArtFile.size / 1048576).toFixed(2)} MB</span>
                <button type="button" className="btn ghost" disabled={busy} onClick={() => setCreateArtFile(null)}>Remove artwork</button></>}
            </div>
            <small className="row-sub">Still images open a square crop tool. GIF and MP4 animation is preserved.</small>
          </div>}
          {parentIdentity === null && <div className="grid" style={{ flex: '2 1 340px', gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))', gap: 8 }}>
            <label className="field"><span>Element</span><select className="input" value={element} onChange={(e) => setElement(e.target.value as ElementType)}>{VARIANT_ELEMENTS.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="field"><span>Second element</span><select className="input" value={secondary} onChange={(e) => setSecondary(e.target.value as ElementType | '')}><option value="">None</option>{VARIANT_ELEMENTS.filter((x) => x !== element).map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="field"><span>Third element</span><select className="input" value={tertiary} onChange={(e) => setTertiary(e.target.value as ElementType | '')}><option value="">None</option>{VARIANT_ELEMENTS.filter((x) => x !== element && x !== secondary).map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="field"><span>Power</span><input className="input" type="number" min={0} max={10} step={1} value={power} onChange={(e) => setPower(e.target.value)} /></label>
            <label className="field"><span>Rarity</span><select className="input" value={rarity} onChange={(e) => setRarity(e.target.value as Rarity)}>{VARIANT_RARITIES.map((x) => <option key={x} value={x}>{x === 'mythical' ? 'Mythical' : x[0].toUpperCase() + x.slice(1)}</option>)}</select></label>
          </div>}
           <button className="btn" disabled={busy || !label.trim()} data-testid="button-create-variant"><Plus size={15} />{busy ? 'Creating...' : parentIdentity ? createArtFile ? 'Create exclusive variant with art' : 'Create variant' : 'Create card'}</button>
           {parentIdentity && <button type="button" className="btn secondary" disabled={busy || !label.trim() || !artPrompt.trim()} onClick={() => void generateVariant()} data-testid="button-generate-variant">
              <ImagePlus size={15} />{busy ? 'Generating artwork…' : generationFailed ? 'Retry artwork generation' : 'Generate variant with Cloudflare'}
           </button>}
        </form>}
       {createCropSource && <QuickArtDialog
         entry={{ name: label.trim() || 'New exclusive variant', category: 'Variant' }}
         file={createCropSource}
         close={() => setCreateCropSource(null)}
         done={() => setCreateCropSource(null)}
         onSave={async (cropped) => { setCreateArtFile(cropped); }}
         outputFormat="image/webp"
         saveLabel="Use cropped image"
         contextLabel="Community goal variant artwork"
         successMessage="Cropped art ready to upload with the variant."
         footerNote="This square crop uploads with the new exclusive variant."
       />}
      {error && <div className="notice error" role="alert" data-testid="error-admin-variants">{error} <button className="text-link eco-linkbtn" onClick={() => void load()}>Retry</button></div>}
      {!createOnly && (rows === null ? <div className="loading-shimmer" style={{ height: 90, marginTop: 12 }} /> : !rows.length ? <div className="row-sub" style={{ marginTop: 14 }} data-testid="empty-admin-variants">No variants for this card yet.</div>
        : <div style={{ marginTop: 12 }}>{rows.map((v) => <AdminVariantRow key={v.id} v={v} changed={changed} standaloneSupported={standaloneSupported} />)}</div>)}
      {!createOnly && total > 50 && <div className="eco-pager"><button className="btn secondary" disabled={!page} onClick={() => setPage(page - 1)}><ArrowLeft size={14} />Previous</button><span className="row-sub">Page {page + 1} of {Math.ceil(total / 50)}</span><button className="btn secondary" disabled={(page + 1) * 50 >= total} onClick={() => setPage(page + 1)}>Next <ArrowRight size={14} /></button></div>}
    </div>
  </div>, document.body);
}

function AdminVariantRow({ v, changed, standaloneSupported, onManageRaid }: { v: CardVariant; changed: (m: string) => void; standaloneSupported: boolean; onManageRaid?: () => void }) {
  const [label, setLabel] = useState(v.label); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [confirmRetire, setConfirmRetire] = useState(false);
  const [cropSource, setCropSource] = useState<File | null>(null);
  const [showCloudflarePrompt, setShowCloudflarePrompt] = useState(false);
  const [cloudflarePrompt, setCloudflarePrompt] = useState('');
  const [cloudflareFailed, setCloudflareFailed] = useState(false);
  const [pendingSourceAttribution, setPendingSourceAttribution] = useState<Omit<CommonsAttribution, 'imported_at'> | null>(null);
  const [stats, setStats] = useState<VariantCardStats>(normalizeStats(v.standalone_stats ?? v.effective_stats));
  useEffect(() => { setLabel(v.label); setStats(normalizeStats(v.standalone_stats ?? v.effective_stats)); }, [v]);
  if (v.raid_event_id) return <div className="da-vrow" data-testid={`row-admin-variant-${v.id}`}><VariantArt variant={v} /><div className="row-main"><div className="eyebrow">{v.parent_name || 'Standalone card'}</div><div className="row-title">{v.label}</div><span className="da-animation-tag">{variantIsAnimated(v) ? variantAnimationLabel(v) : 'Standard art'}</span><p className="row-sub">Always exclusive and excluded from random shop and crate drops. Manage its art in the Boss raid admin tab; started events are locked.</p>{onManageRaid && <button type="button" className="btn secondary" onClick={onManageRaid} data-testid={`button-manage-raid-variant-${v.id}`}>Open Boss raid admin</button>}</div></div>;
  const systemExclusive = Boolean(v.room_raid_template_id || v.ranked_prize);
  const exclusiveLocked = systemExclusive || Boolean(v.raid_event_id || v.solo_raid_den_enemy);
   const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(variantArtworkErrorMessage(e)); } finally { setBusy(false); } };
  const applyArt = async (f: File, attribution?: Omit<CommonsAttribution, 'imported_at'>) => {
    const fresh = await uploadVariantArt(f);
    try {
      if (attribution) await adminApplyVariantSourceArt(v.id, fresh, attribution);
      else await adminVariant('update', { id: v.id, image_path: fresh });
    } catch (saveError) {
      let current;
      try {
        current = await variantCatalog(v.parent_identity, v.label, 0);
      } catch {
        throw new Error(`The art save could not be confirmed. The uploaded file was kept to protect a possibly saved image. Check this variant before retrying. ${errText(saveError)}`);
      }
      const savedVariant = current.entries.find((entry) => entry.id === v.id);
      if (savedVariant?.image_path !== fresh) {
        if (savedVariant) {
          try { await discardFreshUpload(fresh); } catch { /* Preserve the original save error. */ }
        } else {
          throw new Error(`The art save could not be confirmed. The uploaded file was kept to protect a possibly saved image. Check this variant before retrying. ${errText(saveError)}`);
        }
        throw saveError;
      }
    }
    changed(`Art ${v.image_path ? 'replaced' : 'added'} for ${v.label}.`);
  };
  const upload = (f?: File) => {
    if (!f) return; const p = validateVariantArt(f); if (p) { setError(p); return; }
    setError('');
    if (f.type === 'image/gif' || f.type === 'video/mp4') {
      void run(() => applyArt(f));
    } else {
      setCropSource(f);
    }
  };
  const generateCloudflareArt = () => {
    const parentIdentity = v.parent_identity;
    const prompt = cloudflarePrompt.trim();
    if (!parentIdentity || !prompt) {
      setError('Enter an art-style prompt before generating artwork.');
      return;
    }
    setCloudflareFailed(false);
    void run(async () => {
      try {
        const generatedFile = await adminGenerateVariantArt(parentIdentity, prompt);
        await applyArt(generatedFile);
        setCloudflarePrompt('');
        setShowCloudflarePrompt(false);
      } catch (cause) {
        setCloudflareFailed(true);
        throw cause;
      }
    });
  };
  const sourceStats = v.effective_stats ?? v.standalone_stats;
  const sourceEntry: CommonsArtEntry = {
    id: v.id,
    identity: `variant:${v.id}`,
    name: v.parent_name || v.label,
    species: v.parent_name || v.label,
    scientific_name: null,
    element: sourceStats?.element ?? 'Earth',
    rarity: sourceStats?.rarity ?? 'common',
    power: sourceStats?.power ?? 0,
    shared_image_path: v.image_path,
    attribution: null,
  };
  const saveStats = () => void run(async () => {
    if (!Number.isInteger(stats.power) || stats.power < 0 || stats.power > 10) throw new Error('Power must be a whole number from 0 to 10.');
    await adminVariant('update', { id: v.id, standalone_stats: stats });
    changed(`Standalone card stats saved for ${v.label} and existing owners.`);
  });
  return <>
    <div className="da-arow" data-testid={`row-admin-variant-${v.id}`}>
    <VariantArt variant={v} />
    <div className="row-main" style={{ minWidth: 0 }}>
      <div className="eyebrow">{v.parent_name || 'Standalone card'}</div>
      <div style={{ display: 'flex', gap: 6 }}><input className="input" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} aria-label="Variant label" data-testid={`input-variant-label-${v.id}`} />
        {label.trim() && label.trim() !== v.label && <button className="btn secondary" disabled={busy} onClick={() => void run(async () => { await adminVariant('update', { id: v.id, label: label.trim() }); changed('Label saved.'); })} data-testid={`button-save-variant-label-${v.id}`}>Save</button>}</div>
      <div className="row-sub" style={{ marginTop: 4 }}>{v.standalone ? 'Standalone card' : 'Separate playable card · cosmetic equip remains available'} · {v.active ? 'Active · can drop' : 'Inactive'} · {v.image_path ? 'Published admin art' : 'no art'}{v.founder_username ? ` · first found by ${v.founder_username}` : ''}</div>
      <span className="da-animation-tag">{variantIsAnimated(v) ? variantAnimationLabel(v) : 'Standard art'}</span>
      <div className="da-actions" style={{ marginTop: 8 }}>
        <button
          className={`da-choice ${(v.exclusive || systemExclusive) ? 'on' : ''}`}
          disabled={busy || exclusiveLocked || Boolean(v.beastdoku_reward)}
          onClick={() => void run(async () => { await adminVariant('update', { id: v.id, exclusive: !v.exclusive }); changed(v.exclusive ? 'Variant can appear in random shop and crate drops again.' : 'Variant marked exclusive and removed from random shop and crate drops.'); })}
          data-testid={`button-toggle-variant-exclusive-${v.id}`}
        >
          {exclusiveLocked ? 'Exclusive · system locked' : v.beastdoku_reward ? 'Exclusive · Beastdoku reward' : v.exclusive ? 'Exclusive · excluded' : 'Random shop & crate eligible'}
        </button>
        <button
          className={`da-choice ${v.beastdoku_reward ? 'on' : ''}`}
          disabled={busy || systemExclusive || Boolean(v.solo_raid_den_enemy)}
          onClick={() => void run(async () => {
            await adminVariant('update', { id: v.id, beastdoku_reward: !v.beastdoku_reward });
            changed(v.beastdoku_reward ? 'Removed from Beastdoku milestone rewards.' : 'Added to exclusive Beastdoku milestone rewards.');
          })}
          data-testid={`button-toggle-variant-beastdoku-${v.id}`}
        >
          {v.beastdoku_reward ? 'Beastdoku reward · active' : v.solo_raid_den_enemy ? 'Solo Raid Den reward · exclusive' : 'Add to Beastdoku rewards'}
        </button>
        {v.standalone && !v.raid_event_id && !v.room_raid_template_id && !v.ranked_prize && <button
          className={`da-choice ${v.solo_raid_den_enemy ? 'on' : ''}`}
          disabled={busy}
          onClick={() => void run(async () => {
            await adminVariant('update', { id: v.id, solo_raid_den_enemy: !v.solo_raid_den_enemy });
            changed(v.solo_raid_den_enemy ? 'Removed from Solo Raid Dens. Existing raid history is preserved.' : 'Added as a Solo Raid Den enemy and one-time card reward.');
          })}
          data-testid={`button-toggle-variant-solo-raid-${v.id}`}
        >
          {v.solo_raid_den_enemy ? 'Solo Raid Den enemy and reward · active' : 'Add to Solo Raid Den enemies and rewards'}
        </button>}
      </div>
      <div className="da-actions">
        {!systemExclusive && (v.active
          ? <button className="btn ghost" disabled={busy} onClick={() => setConfirmRetire(true)} data-testid={`button-retire-variant-${v.id}`}>Retire variant</button>
          : <button className="btn secondary" disabled={busy} onClick={() => void run(async () => { await adminVariant('update', { id: v.id, active: true }); changed(`Variant "${v.label}" restored to the active catalog.`); })} data-testid={`button-restore-variant-${v.id}`}>Restore variant</button>)}
        {systemExclusive && <span className="row-sub">Managed reward variant</span>}
        <label className="btn secondary" style={{ cursor: 'pointer' }} data-testid={`button-variant-art-${v.id}`}><ImagePlus size={14} />{v.image_path ? 'Replace art' : 'Add art'}<input type="file" hidden accept={VARIANT_ART_TYPES.join(',')} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} data-testid={`input-variant-art-${v.id}`} /></label>
        {v.image_path && <button className="btn ghost" disabled={busy} onClick={() => void run(async () => { await adminVariant('update', { id: v.id, image_path: null }); changed('Variant art removed.'); })} data-testid={`button-remove-variant-art-${v.id}`}><Trash2 size={14} />Remove art</button>}
      </div>
      {v.parent_identity && !systemExclusive && <div style={{ marginTop: 9 }}>
        {!showCloudflarePrompt
          ? <button type="button" className="btn ghost" disabled={busy} onClick={() => { setError(''); setCloudflareFailed(false); setShowCloudflarePrompt(true); }} data-testid={`button-open-cloudflare-variant-art-${v.id}`}>
            <RefreshCw size={14} />{v.image_path ? 'Regenerate art with Cloudflare' : 'Generate art with Cloudflare'}
          </button>
          : <div className="soft-panel" style={{ display: 'grid', gap: 8 }}>
            <label className="field" style={{ margin: 0 }}><span>Cloudflare art prompt</span><textarea className="input" rows={2} maxLength={900} value={cloudflarePrompt} onChange={(event) => setCloudflarePrompt(event.target.value)} placeholder={`e.g. ${v.parent_name} in a watercolor style`} data-testid={`input-cloudflare-variant-art-prompt-${v.id}`} /></label>
            <p className="row-sub">Uses the parent animal’s published catalog image and name as the Cloudflare reference.</p>
            <div className="da-actions">
              <button type="button" className="btn secondary" disabled={busy || !cloudflarePrompt.trim()} onClick={generateCloudflareArt} data-testid={`button-submit-cloudflare-variant-art-${v.id}`}>
                <ImagePlus size={14} />{busy ? 'Generating artwork…' : cloudflareFailed ? 'Retry artwork generation' : 'Generate artwork'}
              </button>
              <button type="button" className="btn ghost" disabled={busy} onClick={() => { setShowCloudflarePrompt(false); setCloudflareFailed(false); }} data-testid={`button-cancel-cloudflare-variant-art-${v.id}`}>Cancel</button>
            </div>
          </div>}
      </div>}
      {confirmRetire && v.active && <div className="notice" role="group" data-testid={`confirm-retire-variant-${v.id}`}>
        <strong>Retire {v.label} from the active catalog?</strong>
        <p className="row-sub">It will stop appearing in future drops. Existing owners, equipped copies and history are preserved. You can restore it later.</p>
        <div className="da-actions">
          <button type="button" className="btn secondary" disabled={busy} onClick={() => setConfirmRetire(false)} data-testid={`button-cancel-retire-variant-${v.id}`}>Keep variant</button>
          <button type="button" className="btn" disabled={busy} onClick={() => void run(async () => {
            await adminVariant('update', { id: v.id, active: false });
            setConfirmRetire(false);
            changed(`Variant "${v.label}" retired from the active catalog.`);
          })} data-testid={`button-confirm-retire-variant-${v.id}`}>Retire variant</button>
        </div>
      </div>}
      <details style={{ marginTop: 9 }} data-testid={`details-variant-source-art-${v.id}`}>
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Find art from image sources</summary>
        <AdminCatalogArtSourcePicker
          entry={sourceEntry}
          searchName={v.parent_name ? `${v.parent_name} ${v.label}` : v.label}
          onChoose={(file, attribution) => {
            setError('');
            setPendingSourceAttribution(attribution);
            setCropSource(file);
          }}
        />
      </details>
      <p className="row-sub" style={{ margin: '6px 0 0' }}>Still PNG, JPEG, and WebP images can be repositioned and zoomed before saving. Animated GIFs and MP4s upload unchanged (8 MB maximum).</p>
      {standaloneSupported && <details style={{ marginTop: 8 }} data-testid={`details-variant-stats-${v.id}`}>
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Edit standalone card stats</summary>
        <p className="row-sub">{v.standalone_stats ? 'Admin-set stats apply to every owner.' : v.parent_identity ? `Currently inherited from ${v.parent_name}.` : 'Set stats for this independent card.'}</p>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(115px,1fr))', gap: 8 }}>
          <label className="field"><span>Element</span><select className="input" value={stats.element} onChange={(e) => setStats((s) => ({ ...s, element: e.target.value as ElementType }))}>{VARIANT_ELEMENTS.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="field"><span>Second element</span><select className="input" value={stats.secondary_element ?? ''} onChange={(e) => { const value = e.target.value as ElementType | ''; setStats((s) => ({ ...s, secondary_element: value || null, tertiary_element: value && value !== s.element ? s.tertiary_element : null })); }}><option value="">None</option>{VARIANT_ELEMENTS.filter((x) => x !== stats.element).map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="field"><span>Third element</span><select className="input" value={stats.tertiary_element ?? ''} onChange={(e) => setStats((s) => ({ ...s, tertiary_element: (e.target.value as ElementType) || null }))}><option value="">None</option>{VARIANT_ELEMENTS.filter((x) => x !== stats.element && x !== stats.secondary_element).map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="field"><span>Power</span><input className="input" type="number" min={0} max={10} step={1} value={stats.power} onChange={(e) => setStats((s) => ({ ...s, power: Number(e.target.value) }))} /></label>
          <label className="field"><span>Rarity</span><select className="input" value={stats.rarity} onChange={(e) => setStats((s) => ({ ...s, rarity: e.target.value as Rarity }))}>{VARIANT_RARITIES.map((x) => <option key={x} value={x}>{x === 'mythical' ? 'Mythical' : x[0].toUpperCase() + x.slice(1)}</option>)}</select></label>
        </div>
        <div className="da-actions"><button className="btn secondary" disabled={busy} onClick={saveStats} data-testid={`button-save-variant-stats-${v.id}`}>Save card stats</button>
          {v.parent_identity && v.standalone_stats && <button className="btn ghost" disabled={busy} onClick={() => void run(async () => { await adminVariant('update', { id: v.id, standalone_stats: null }); changed('Parent stats restored for this variant.'); })}>Use parent stats</button>}
        </div>
      </details>}
      {error && <div className="notice error" role="alert">{error}</div>}
    </div>
    <AdminBfaCropHistory identity={`variant:${v.id}`}
      cardName={v.parent_name ? `${v.parent_name} · ${v.label}` : v.label} />
    </div>
    {cropSource && <QuickArtDialog
      entry={{ name: v.label, category: 'Variant' }}
      file={cropSource}
      outputFormat="image/webp"
      close={() => { setCropSource(null); setPendingSourceAttribution(null); }}
      done={() => { setCropSource(null); setPendingSourceAttribution(null); }}
      onSave={async (cropped) => {
        const invalid = validateVariantArt(cropped);
        if (invalid) throw new Error(invalid);
        setBusy(true);
        setError('');
        try { await applyArt(cropped, pendingSourceAttribution ?? undefined); }
        catch (cause) { setError(errText(cause)); throw cause; }
        finally { setBusy(false); }
      }}
      saveLabel="Use cropped image"
      footerNote="Still image crops are staged as a 1024 px square. Animated GIF and MP4 files keep their original animation and are uploaded without cropping."
      successMessage="Cropped variant art saved."
    />}
  </>;
}
