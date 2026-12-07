import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Compass, Eye, Palette, RefreshCw, Search, Undo2 } from 'lucide-react';
import type { CardRecord } from '@/lib/beast-db';
import { cosmeticsState, moveCosmetic, privateArtSharingState, setCardStickerPosition, setFreeNameOutline, setPrivateArtSharingCard, setPrivateArtSharingDefault, setRarityBorderVisible, setRarityEffectsVisible, withCosmetics, type CosmeticItem, type CosmeticKind, type CosmeticsState, type PrivateArtSharingState } from '@/lib/cosmetics-db';
import { SpecimenCard } from '@/components/specimen-card';
import { CARD_RARITIES, normalizeRarity, RARITY_LABEL } from '@/components/card-traits';
import { CosmeticSwatch, KIND_LABEL, isAnimatedStyle } from '@/components/cosmetics';
import { CosmeticStyleGallery } from '@/components/cosmetic-style-gallery';
import { canEquipCosmeticOnCard } from '@/lib/card-cosmetic-policy';

type Notify = (text: string, tone?: 'error' | 'success') => void;
const errText = playerErrorMessage;
const KINDS: CosmeticKind[] = ['border', 'sticker', 'name_color', 'name_outline', 'footer_color', 'particle'];
const CATEGORY_LABEL: Record<CosmeticKind, string> = {
  border: 'Borders',
  sticker: 'Stickers',
  name_color: 'Text colors',
  name_outline: 'Text outlines',
  footer_color: 'Card footer colors',
  particle: 'Particle effects',
};
type CardSort = 'newest' | 'name' | 'name_desc' | 'rarity';
type CardCategoryFilter = 'all' | 'Fusion';

function hasPrivateCardArt(card: CardRecord | null): boolean {
  if (!card?.image_path?.startsWith(`${card.owner_id}/`)) return false;
  if (!card.shared_image_path || card.category !== 'Fusion') return true;
  const knownSharedPath = card.image_path === `${card.owner_id}/reward-fusions/${card.id}.jpg`
    || card.image_path === `${card.owner_id}/fusions/${card.id}.jpg`
    || new RegExp(`^${card.owner_id}/fusions/generated/[0-9a-f-]{36}\\.jpg$`, 'i').test(card.image_path);
  return !knownSharedPath;
}

export function CosmeticsStudio({ cards, refresh, notify, initialCardId }: { cards: CardRecord[]; refresh: () => void; notify: Notify; initialCardId?: string | null }) {
  const [state, setState] = useState<CosmeticsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [browsingStyles, setBrowsingStyles] = useState(false);
  const closeStyles = useCallback(() => setBrowsingStyles(false), []);
  const [search, setSearch] = useState('');
  const [rarity, setRarity] = useState('All');
  const [cardCategory, setCardCategory] = useState<CardCategoryFilter>('all');
  const [cardSort, setCardSort] = useState<CardSort>('newest');
  const [cardId, setCardId] = useState<string | null>(initialCardId ?? cards[0]?.id ?? null);
  const [sharing, setSharing] = useState<PrivateArtSharingState | null>(null);
  const [sharingError, setSharingError] = useState('');
  const [particlePreviewNonce, setParticlePreviewNonce] = useState(0);
  const alive = useRef(true);
  const inventory = useRef<HTMLElement | null>(null);
  const preview = useRef<HTMLElement | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try { const s = await cosmeticsState(); if (alive.current) { setState(s); setError(''); } }
    catch (e) { if (alive.current) setError(errText(e)); }
    finally { if (alive.current) setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (initialCardId && cards.some((c) => c.id === initialCardId)) setCardId(initialCardId); }, [initialCardId]);
  useEffect(() => {
    if (cards.length && !cards.some((c) => c.id === cardId)) setCardId(cards.find((c) => c.id === initialCardId)?.id ?? cards[0].id);
  }, [cards, cardId, initialCardId]);
  useEffect(() => {
    let active = true;
    setSharing(null);
    setSharingError('');
    void privateArtSharingState(cardId).then((value) => {
      if (active) setSharing(value);
    }).catch((cause) => {
      if (active) setSharingError(errText(cause));
    });
    return () => { active = false; };
  }, [cardId]);

  const decorated = useMemo(() => (state ? withCosmetics(cards, state.items, state.free_outline_assignments, state.borderless_card_ids, state.rarity_effects_off_card_ids) : cards), [cards, state]);
  const card = decorated.find((c) => c.id === cardId) ?? null;
  const equippedStickers = state?.items.filter((item) => item.kind === 'sticker' && item.card_id === cardId) ?? [];
  const stickerLimitReached = equippedStickers.length >= 3;
  const footerColorLocked = Boolean(card && !canEquipCosmeticOnCard('footer_color', card));
  const rarityBorderHidden = Boolean(card && state?.borderless_card_ids.includes(card.id));
  const rarityEffectsHidden = Boolean(card && state?.rarity_effects_off_card_ids.includes(card.id));
  const defaultBorderLabel = card?.is_golden
    ? 'Golden finish border'
    : card?.is_monochrome
      ? 'Monochrome finish border'
      : `${RARITY_LABEL[normalizeRarity(card?.rarity)]} rarity border`;
  const nameOf = useMemo(() => new Map(cards.map((c) => [c.id, c.name])), [cards]);
  const picks = useMemo(() => {
    const query = search.trim().toLowerCase();
    return decorated.filter(c => c.name.toLowerCase().includes(query)
      && (cardCategory === 'all' || c.category === cardCategory)
      && (rarity === 'All' || normalizeRarity(c.rarity) === rarity)).sort((a, b) => {
      const byName = a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
      if (cardSort === 'name') return byName;
      if (cardSort === 'name_desc') return -byName;
      if (cardSort === 'rarity') {
        return CARD_RARITIES.indexOf(normalizeRarity(b.rarity)) - CARD_RARITIES.indexOf(normalizeRarity(a.rarity)) || byName;
      }
      return ((Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0)) || byName;
    });
  }, [decorated, search, rarity, cardCategory, cardSort]);

  const groups = useMemo(() => {
    const m = new Map<string, CosmeticItem[]>();
    for (const it of state?.items ?? []) m.set(it.key, [...(m.get(it.key) ?? []), it]);
    return [...m.values()].sort((a, b) => KINDS.indexOf(a[0].kind) - KINDS.indexOf(b[0].kind) || a[0].name.localeCompare(b[0].name));
  }, [state]);
  const inventoryCategories = useMemo(() => KINDS.map((categoryKind) => ({
    kind: categoryKind,
    groups: groups.filter((copies) => copies[0]?.kind === categoryKind),
    freeOutlines: categoryKind === 'name_outline' ? state?.free_name_outlines ?? [] : [],
  })).filter((category) => category.groups.length > 0 || category.freeOutlines.length > 0), [groups, state]);
  const ownedStyles = new Set([...(state?.items.map((i) => i.key) ?? []), ...(state?.free_name_outlines.map((i) => i.key) ?? [])]).size;
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: state?.items.length ?? 0 };
    for (const i of state?.items ?? []) c[i.kind] = (c[i.kind] ?? 0) + 1;
    if (state?.free_name_outlines.length) {
      c.all = (c.all ?? 0) + state.free_name_outlines.length;
      c.name_outline = (c.name_outline ?? 0) + state.free_name_outlines.length;
    }
    return c;
  }, [state]);

  const equippedOn = (k: CosmeticKind): CosmeticItem | null => {
    if (k === 'name_outline' && cardId) {
      const assignment = state?.free_outline_assignments.find((i) => i.card_id === cardId);
      const definition = assignment && state?.free_name_outlines.find((i) => i.key === assignment.key);
      if (assignment && definition) {
        return { ...definition, id: `free:${cardId}:${assignment.key}`, card_id: cardId, acquired_at: '', is_free: true };
      }
    }
    return state?.items.find((i) => i.card_id === cardId && i.kind === k) ?? null;
  };

  const move = async (item: CosmeticItem, target: string | null) => {
    if (busy) return;
    if (item.kind === 'sticker' && target && item.card_id !== target
      && (state?.items.filter((entry) => entry.kind === 'sticker' && entry.card_id === target).length ?? 0) >= 3) {
      notify('A card can have up to 3 stickers.', 'error');
      return;
    }
    const targetCard = target ? cards.find((candidate) => candidate.id === target) : null;
    if (!canEquipCosmeticOnCard(item.kind, targetCard)) {
      const finish = targetCard?.is_golden ? 'Golden' : 'Monochrome';
      notify(`${finish} cards keep their standard footer color.`, 'error');
      return;
    }
    const prev = target && item.kind !== 'sticker' ? state?.items.find((i) => i.card_id === target && i.kind === item.kind && i.id !== item.id) : null;
    const from = item.card_id && item.card_id !== target ? nameOf.get(item.card_id) : null;
    setBusy(item.id);
    try {
      const s = await moveCosmetic(item.id, target);
      if (!alive.current) return;
      setState(s);
      if (item.kind === 'particle') setParticlePreviewNonce((value) => value + 1);
      const t = target ? nameOf.get(target) : null;
      const text = !target ? `${item.name} removed and returned to your inventory.`
        : `${item.name} equipped on ${t}${from ? ` (moved from ${from})` : ''}.${prev ? ` ${prev.name} returned to inventory.` : ''}`;
      setMsg(text); notify(text, 'success'); refresh();
    } catch (e) { notify(errText(e), 'error'); void load(); }
    finally { if (alive.current) setBusy(''); }
  };

  const saveStickerPosition = async (itemId: string, x: number, y: number) => {
    if (busy) {
      void load();
      return;
    }
    setBusy(`sticker-position:${itemId}`);
    try {
      const next = await setCardStickerPosition(itemId, x, y);
      if (!alive.current) return;
      setState(next);
      const text = 'Sticker position saved on your card.';
      setMsg(text);
      notify(text, 'success');
      refresh();
    } catch (cause) {
      notify(errText(cause), 'error');
      void load();
    } finally {
      if (alive.current) setBusy('');
    }
  };

  const assignFreeOutline = async (targetCard: string, key: string | null) => {
    if (busy) return;
    const style = key ? state?.free_name_outlines.find((i) => i.key === key) : null;
    const previous = state?.free_outline_assignments.find((i) => i.card_id === targetCard);
    setBusy('free-outline');
    try {
      const next = await setFreeNameOutline(targetCard, key);
      if (!alive.current) return;
      setState(next);
      const cardName = nameOf.get(targetCard) ?? 'your card';
      const text = style
        ? `${style.name} equipped on ${cardName}. You can reuse it on any number of cards.`
        : `${previous?.key === 'outline-white' ? 'White' : 'Black'} name outline removed from ${cardName}.`;
      setMsg(text); notify(text, 'success'); refresh();
    } catch (e) { notify(errText(e), 'error'); void load(); }
    finally { if (alive.current) setBusy(''); }
  };

  const toggleRarityBorder = async (visible: boolean) => {
    if (!card || busy) return;
    setBusy('rarity-border');
    try {
      const next = await setRarityBorderVisible(card.id, visible);
      if (!alive.current) return;
      setState(next);
      const text = visible ? 'Rarity border restored on your card.' : 'Rarity border removed from your card.';
      setMsg(text);
      notify(text, 'success');
      refresh();
    } catch (cause) {
      notify(errText(cause), 'error');
      void load();
    } finally {
      if (alive.current) setBusy('');
    }
  };

  const saveRarityEffectsVisible = async (visible: boolean) => {
    if (!card || busy) return;
    setBusy('rarity-effects');
    try {
      const next = await setRarityEffectsVisible(card.id, visible);
      if (!alive.current) return;
      setState(next);
      const text = visible
        ? `Rarity effects restored on ${card.name}.`
        : `Rarity effects hidden on ${card.name}.`;
      setMsg(text);
      notify(text, 'success');
      refresh();
    } catch (cause) {
      notify(errText(cause), 'error');
      void load();
    } finally {
      if (alive.current) setBusy('');
    }
  };

  const saveDefaultArtSharing = async (share: boolean) => {
    if (busy || !sharing) return;
    const targetCardId = cardId;
    setBusy('private-art-default');
    setSharingError('');
    try {
      const next = await setPrivateArtSharingDefault(share, targetCardId);
      if (!alive.current) return;
      if (cardId === targetCardId) setSharing(next);
      notify(share ? 'Private artwork will be shared by default in visible Complex Mode cards.' : 'Private artwork will stay private by default in Complex Mode.', 'success');
    } catch (cause) {
      if (alive.current) setSharingError(errText(cause));
    } finally { if (alive.current) setBusy(''); }
  };

  const saveCardArtSharing = async (share: boolean | null) => {
    if (busy || !cardId) return;
    const targetCardId = cardId;
    setBusy('private-art-card');
    setSharingError('');
    try {
      const next = await setPrivateArtSharingCard(targetCardId, share);
      if (!alive.current) return;
      if (cardId === targetCardId) setSharing(next);
      notify(share === null
        ? 'This card now follows your account sharing default.'
        : share
          ? 'This card’s private artwork can appear to match opponents.'
          : 'This card’s private artwork will stay hidden from opponents.', 'success');
    } catch (cause) {
      if (alive.current) setSharingError(errText(cause));
    } finally { if (alive.current) setBusy(''); }
  };

  if (loading && !state) return <div className="cz"><div className="loading-shimmer" style={{ height: 380 }} /><div className="loading-shimmer" style={{ height: 380 }} /><div className="loading-shimmer" style={{ height: 380 }} /></div>;
  if (!state) return <div className="notice error" role="alert" data-testid="error-cosmetics"><strong>Wardrobe unavailable</strong><br />{error || 'Could not load your styles.'}<div style={{ marginTop: 12 }}><button className="btn secondary" onClick={() => void load()} data-testid="button-retry-cosmetics"><RefreshCw size={15} /> Try again</button></div></div>;
  if (!cards.length) return <div className="empty"><Palette size={22} /><h2>No creatures to dress</h2><p className="row-sub">Initialize your field station to receive cards first.</p></div>;

  return <div>
    <div className="notice" style={{ marginBottom: 12 }}>
      <strong>{card ? `Customizing ${card.name}` : 'Choose a card to customize'}</strong>
       <p className="row-sub">Select your card, then equip a style. Drag stickers around the artwork to place them; each card can have up to 3. White and black name outlines are reusable on every card, and other styles can be moved between cards.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn" disabled={!card} onClick={() => {
          const borders = inventory.current?.querySelector<HTMLDetailsElement>('[data-testid="category-border"]');
          if (borders) borders.open = true;
          inventory.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }} data-testid="button-cz-choose-border">Choose a border ({counts.border ?? 0})</button>
        <button className="btn secondary" disabled={!card} onClick={() => preview.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} data-testid="button-cz-view-preview">View preview</button>
        <button type="button" className="btn secondary" onClick={() => setBrowsingStyles(true)} data-testid="button-cz-all-styles"><Palette size={16} />Browse all styles ({state.catalog.length})</button>
      </div>
    </div>
    {browsingStyles && <CosmeticStyleGallery state={state} close={closeStyles} />}
    {error && <div className="notice error" role="alert" style={{ marginBottom: 12 }}>Refresh failed: {error} <button className="text-link eco-linkbtn" onClick={() => void load()}>Retry</button></div>}
    <div className="cz">
      <section className="cz-col">
        <h3>Choose a card</h3>
        <label style={{ position: 'relative', display: 'block' }}><Search size={15} style={{ position: 'absolute', left: 11, top: 13, color: '#758175' }} /><input className="input" style={{ paddingLeft: 34 }} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a card…" aria-label="Search cards to customize" data-testid="input-cz-search" /></label>
        <div className="cz-card-controls">
          <label><span className="row-sub">Card type</span>
            <select className="select" value={cardCategory} onChange={e => setCardCategory(e.target.value as CardCategoryFilter)} aria-label="Filter cards to customize by type" data-testid="select-cz-category">
              <option value="all">All cards</option>
              <option value="Fusion">Fusions only</option>
            </select>
          </label>
          <label><span className="row-sub">Rarity</span>
            <select className="select" value={rarity} onChange={e => setRarity(e.target.value)} aria-label="Filter cards to customize by rarity" data-testid="select-cz-rarity">
              <option value="All">All rarities</option>
              {CARD_RARITIES.map(r => <option key={r} value={r}>{RARITY_LABEL[r]}</option>)}
            </select>
          </label>
          <label><span className="row-sub">Sort cards</span>
            <select className="select" value={cardSort} onChange={e => setCardSort(e.target.value as CardSort)} aria-label="Sort cards to customize" data-testid="select-cz-sort">
              <option value="newest">Recently acquired</option>
              <option value="name">Alphabetical A–Z</option>
              <option value="name_desc">Alphabetical Z–A</option>
              <option value="rarity">Rarity: high to low</option>
            </select>
          </label>
        </div>
        <p className="row-sub" role="status" data-testid="text-cz-card-count">Showing {picks.length} of {cards.length} cards</p>
        {card && !picks.some(c => c.id === cardId) && <p className="row-sub">Your selected card is outside these filters. Choose a card below to change it.</p>}
        <div className="cz-picks">{picks.map((c) => <button key={c.id} type="button" className={`cz-pick ${c.id === cardId ? 'on' : ''}`} onClick={() => { setCardId(c.id); setParticlePreviewNonce((value) => value + 1); setMsg(''); }} aria-pressed={c.id === cardId} data-testid={`button-cz-card-${c.id}`}>
          <span className="row-main"><span className="row-title" style={{ display: 'block' }}>{c.name}</span><span className="row-sub">{RARITY_LABEL[normalizeRarity(c.rarity)]} · {c.category} · Power {c.power}</span></span>
          <span className="dots" aria-label={`${Object.keys(c.cosmetics ?? {}).length} styles equipped`}>{Object.keys(c.cosmetics ?? {}).map((k) => <i key={k} />)}</span>
        </button>)}{!picks.length && <div className="row-sub">No cards match. <button type="button" className="text-link eco-linkbtn" onClick={() => { setSearch(''); setRarity('All'); setCardCategory('all'); }} data-testid="button-cz-reset-filters">Clear filters</button></div>}</div>
      </section>

      <section ref={preview} className="cz-col cz-preview">
        <h3>Preview</h3>
        {card && <>
          <p className="row-sub cz-sticker-placement-hint" data-testid="text-cz-sticker-placement">
            {equippedStickers.length}/3 stickers · Drag each sticker anywhere over the artwork. Its position saves when you release it.
          </p>
          <SpecimenCard item={card} testId="card-cz-preview" alwaysShowEffects onStickerPositionChange={(id, x, y) => void saveStickerPosition(id, x, y)} particleRevealToken={`customize:${card.id}:${card.cosmetics?.particle ?? ''}:${particlePreviewNonce}`} status="Styles are cosmetic only. Power never changes." />
        </>}
        {card && <section className="cz-rarity-effects" aria-label="Rarity effects" data-testid="panel-cz-rarity-effects">
          <label>
            <input
              type="checkbox"
              checked={!rarityEffectsHidden}
              disabled={!!busy}
              onChange={(event) => { void saveRarityEffectsVisible(event.currentTarget.checked); }}
              data-testid="checkbox-cz-rarity-effects"
            />
            <span><strong>Show rarity effects</strong><small>Turn off to hide rarity animations and sparkles on this card. Its rarity, frame, and personal cosmetics stay unchanged.</small></span>
          </label>
        </section>}
        <section className="cz-art-sharing" aria-labelledby="cz-art-sharing-title" data-testid="panel-private-art-sharing">
          <div className="cz-art-sharing-heading"><Eye size={16} /><strong id="cz-art-sharing-title">Complex Mode art sharing</strong></div>
          <label className="cz-art-sharing-default">
            <input
              type="checkbox"
              checked={sharing?.default_share ?? false}
              disabled={!sharing || !!busy}
              onChange={(event) => { const checked = event.currentTarget.checked; void saveDefaultArtSharing(checked); }}
              data-testid="checkbox-private-art-sharing-default"
            />
            <span><strong>Share private art by default</strong><small>Applies to cards set to use your account default. Off means private.</small></span>
          </label>
          {card && hasPrivateCardArt(card) ? <>
            <label className="field cz-art-sharing-card">
              <span>Private art for {card.name}</span>
              <select
                className="select"
                value={sharing?.card_override === null || sharing?.card_override === undefined ? 'default' : sharing.card_override ? 'share' : 'private'}
                disabled={!sharing || !!busy}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  void saveCardArtSharing(value === 'default' ? null : value === 'share');
                }}
                data-testid="select-private-art-sharing-card"
              >
                <option value="default">Use account default</option>
                <option value="share">Share with match opponents</option>
                <option value="private">Keep private</option>
              </select>
            </label>
            <p className="cz-art-sharing-status" role="status" data-testid="text-private-art-sharing-status">
              {sharing?.effective_share
                ? 'This card’s private art can be shown to opponents when the card is visible in a match.'
                : 'This card’s private art stays hidden from opponents.'}
            </p>
          </> : <p className="cz-art-sharing-status">Only private uploads are affected. Shared artwork remains visible as usual. Per-card choices appear when this card has private artwork.</p>}
          {sharingError && <div className="cz-art-sharing-error" role="alert" data-testid="error-private-art-sharing">
            <span>{sharingError}</span>
            <button type="button" className="text-link eco-linkbtn" onClick={() => void privateArtSharingState(cardId).then(setSharing).catch((cause) => setSharingError(errText(cause)))} data-testid="button-retry-private-art-sharing"><RefreshCw size={13} /> Retry</button>
          </div>}
          {busy.startsWith('private-art') && <span className="row-sub" role="status">Saving sharing choice…</span>}
        </section>
        {card && KINDS.map((k) => {
          if (k === 'sticker') return <div key={k} className={`cz-slot cz-sticker-slot ${equippedStickers.length ? 'filled' : ''}`} data-testid="slot-sticker">
            <div className="row-main">
              <div className="eyebrow">{KIND_LABEL.sticker}</div>
              <div className="row-title">{equippedStickers.length ? `${equippedStickers.length} of 3 equipped` : 'No stickers equipped'}</div>
            </div>
            <div className="cz-sticker-equipped-list">
              {equippedStickers.map((sticker) => <div className="cz-sticker-equipped" key={sticker.id} data-testid={`equipped-sticker-${sticker.id}`}>
                <CosmeticSwatch kind="sticker" styleKey={sticker.key} label={sticker.name} />
                <span className="row-title">{sticker.name}</span>
                <button className="btn ghost" disabled={!!busy} onClick={() => void move(sticker, null)} data-testid={`button-remove-sticker-${sticker.id}`}>
                  <Undo2 size={14} />{busy === sticker.id ? 'Removing…' : 'Remove'}
                </button>
              </div>)}
            </div>
            {stickerLimitReached && <span className="row-sub">Remove a sticker before adding another.</span>}
          </div>;
          const it = equippedOn(k);
          return <div key={k} className={`cz-slot ${it ? 'filled' : ''}`} data-testid={`slot-${k}`} data-footer-color-locked={k === 'footer_color' && footerColorLocked || undefined}>
          {it ? <CosmeticSwatch kind={k} styleKey={it.key} label={it.name} /> : <span className="cos-swatch" />}
          <div className="row-main"><div className="eyebrow">{KIND_LABEL[k]}</div><div className="row-title">{it ? it.name : k === 'border' ? rarityBorderHidden ? 'No border' : defaultBorderLabel : 'Empty slot'}</div>{k === 'footer_color' && footerColorLocked && <div className="row-sub" data-testid="text-footer-color-locked">Golden and Monochrome cards keep their standard footer color.</div>}</div>
          {it && <button className="btn ghost" disabled={!!busy} onClick={() => it.is_free && cardId ? void assignFreeOutline(cardId, null) : void move(it, null)} data-testid={`button-remove-${k}`}><Undo2 size={14} />{busy === (it.is_free ? 'free-outline' : it.id) ? 'Removing…' : 'Remove'}</button>}
          {card && !card.is_golden && !card.is_monochrome && k === 'border' && !it && <button className="btn ghost" disabled={!!busy} onClick={() => void toggleRarityBorder(rarityBorderHidden)} data-testid="button-toggle-rarity-border"><Undo2 size={14} />{busy === 'rarity-border' ? 'Saving…' : rarityBorderHidden ? 'Restore rarity border' : 'Remove rarity border'}</button>}
        </div>;
        })}
        {msg && <div className="cz-msg" role="status" data-testid="text-cz-message">{msg}</div>}
      </section>

      <section ref={inventory} className="cz-col inv">
        <div className="section-head" style={{ marginTop: 0 }}><h3 style={{ margin: 0 }}>Inventory</h3><span className="pill">{ownedStyles}/{state.catalog.length} styles</span></div>
        <p className="row-sub" data-testid="text-cz-target">Equipping styles on <strong>{card?.name ?? 'no card selected'}</strong>. Choose Equip, Replace, or Move here below.</p>
         {!state.items.length && !state.free_name_outlines.length ? <div className="empty" data-testid="empty-cosmetics" style={{ textAlign: 'center', padding: '28px 10px' }}>
          <Compass size={22} /><h3 style={{ marginTop: 8 }}>No styles yet</h3>
          <p className="row-sub">Explorations can bring back a border, sticker, or name color, with better chances on longer trips. Check the Care Den’s Reward odds panel for the exact chances. Each style is reusable: wear it on one card at a time and move it whenever you like.</p>
          </div> : !inventoryCategories.length ? <div className="row-sub">No styles owned yet.</div>
         : <div className="cz-inv">
            {inventoryCategories.map(({ kind: categoryKind, groups: categoryGroups, freeOutlines }) => {
              const categoryCount = categoryGroups.length + freeOutlines.length;
              return <details key={categoryKind} className="cz-inv-category" data-testid={`category-${categoryKind}`}>
                <summary className="cz-inv-category-summary">
                  <span>{CATEGORY_LABEL[categoryKind]}</span>
                  <span className="cz-category-count">{categoryCount} {categoryCount === 1 ? 'style' : 'styles'}</span>
                </summary>
                <div className="cz-category-list">
                  {freeOutlines.map((style) => {
                    const active = state.free_outline_assignments.some((i) => i.card_id === cardId && i.key === style.key);
                    return <div key={style.key} className="cz-item" data-testid={`item-${style.key}`}>
                      <CosmeticSwatch kind={style.kind} styleKey={style.key} label={style.name} />
                      <div className="row-main">
                        <div className="row-title">{style.name}<span className="pill">Free</span></div>
                        <div className="row-sub">{KIND_LABEL[style.kind]} · reusable on every card</div>
                        <div className="cz-copies"><span className="free">Unlimited use · not consumed</span></div>
                      </div>
                      <button className={active ? 'btn secondary' : 'btn'} disabled={!!busy || !cardId} onClick={() => cardId && void assignFreeOutline(cardId, active ? null : style.key)} data-testid={`button-equip-${style.key}`}>
                        {busy === 'free-outline' ? 'Saving…' : active ? 'Remove' : card?.cosmetics?.name_outline ? 'Replace' : 'Equip'}
                      </button>
                    </div>;
                  })}
                  {categoryGroups.map((copies) => {
                    const first = copies[0];
                    const onThis = copies.filter((c) => c.card_id === cardId);
                    const free = copies.find((c) => !c.card_id);
                    const otherCard = copies.find((c) => c.card_id && c.card_id !== cardId);
                    const candidate = first.kind === 'sticker'
                      ? stickerLimitReached ? null : free ?? otherCard ?? null
                      : onThis.length ? null : free ?? copies[0];
                    const slot = first.kind === 'sticker' ? null : equippedOn(first.kind);
                    const busyHere = copies.some((c) => c.id === busy);
                    return <div key={first.key} className="cz-item" data-testid={`item-${first.key}`}>
                      <CosmeticSwatch kind={first.kind} styleKey={first.key} label={first.name} />
                      <div className="row-main">
                        <div className="row-title">{first.name}{isAnimatedStyle(first.kind, first.key) && <span className="cz-anim-tag" data-testid={`tag-animated-${first.key}`}><span className="on">Animated</span><span className="rm">Animated (still)</span></span>}<span className="cz-qty" data-testid={`text-qty-${first.key}`}>x{copies.length}</span></div>
                        <div className="row-sub">{KIND_LABEL[first.kind]} · {copies.filter((c) => !c.card_id).length} free</div>
                        <div className="cz-copies">{copies.map((c, i) => <span key={c.id} className={c.card_id ? '' : 'free'}>#{i + 1} {c.card_id ? `on ${nameOf.get(c.card_id) ?? 'a card'}` : 'in inventory'}</span>)}</div>
                        {candidate && card && <div className="row-sub" style={{ marginBottom: 6 }}>{candidate.card_id ? `Moves copy from ${nameOf.get(candidate.card_id) ?? 'another card'}.` : ''}{slot ? ` Replaces ${slot.name}, which returns to inventory.` : ''}</div>}
                      </div>
                      {first.kind === 'sticker' ? <div className="cz-sticker-actions">
                        {onThis[0] && <button className="btn ghost" disabled={!!busy} onClick={() => void move(onThis[0], null)} data-testid={`button-unequip-${first.key}`}>{busyHere ? 'Saving…' : 'Remove one'}</button>}
                        {candidate && <button className="btn" disabled={!!busy || !card} onClick={() => cardId && void move(candidate, cardId)} data-testid={`button-equip-${first.key}`}>{busyHere ? 'Saving…' : onThis.length ? 'Equip another' : candidate.card_id ? 'Move here' : 'Equip'}</button>}
                        {!candidate && stickerLimitReached && <span className="row-sub">3/3 stickers on this card</span>}
                      </div> : onThis[0] ? <button className="btn ghost" disabled={!!busy} onClick={() => void move(onThis[0], null)} data-testid={`button-unequip-${first.key}`}>{busyHere ? 'Removing…' : 'Remove'}</button>
                        : <button className="btn" disabled={!!busy || !card || (first.kind === 'footer_color' && footerColorLocked)} onClick={() => candidate && cardId && void move(candidate, cardId)} data-testid={`button-equip-${first.key}`}>{busyHere ? 'Saving…' : first.kind === 'footer_color' && footerColorLocked ? 'Finish locked' : candidate?.card_id ? 'Move here' : slot ? 'Replace' : 'Equip'}</button>}
                    </div>;
                  })}
                </div>
              </details>;
            })}
          </div>}
      </section>
    </div>
  </div>;
}
