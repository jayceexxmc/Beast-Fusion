import { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, Pencil, Plus, RefreshCw, Search } from 'lucide-react';
import { adminRoomRaidCatalog, adminRoomRaidSave, ROOM_RAID_DIFFICULTIES, roomRaidTemplatePreset, type RoomRaidCatalogCardReward, type RoomRaidConfig, type RoomRaidDifficultyId, type RoomRaidOdds, type RoomRaidRewards, type RoomRaidTemplate } from '@/lib/raid-rooms-db';
import { adminCatalog, adminCatalogFiltered, ART_TYPES, VARIANT_ART_TYPES, discardFreshUpload, uploadSharedArt, uploadVariantArt, validateArt, validateVariantArt, type AdminCatalogEntry } from '@/lib/admin-db';
import { SHARED_ART_PREFIX, type ElementType } from '@/lib/beast-db';
import { RaidArt } from './raid-art';
import { RaidArtInput as Art } from './raid-art-input';
import { AdminRaidBossMusic } from './admin-raid-boss-music';
import { CosmeticSwatch, KIND_LABEL } from './cosmetics';
import { RaidComplexAbilityPicker } from './raid-complex-ability-picker';
import { raidCosmeticKeys } from '@/lib/raid-rooms-db';
import type { CosmeticKind } from '@/lib/cosmetics-db';
import type { VariantCardStats } from '@/lib/discovery-art-db';
import { COMPLEX_ABILITIES_ALPHABETICAL } from '@/lib/complex-mode/rules';
import { errText, newRequestId } from '@/lib/raid-ui';
import '@/pages/raid.css';
import '@/pages/raid-rooms.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
type Cosmetic = { key: string; name: string; kind: string; exclusive?: boolean };
type Pick = { identity: string; name: string };
const ELS: ElementType[] = ['Air', 'Water', 'Earth'];
const COSMETIC_KINDS: CosmeticKind[] = ['border', 'sticker', 'name_color', 'name_outline', 'footer_color', 'particle'];
const COSMETIC_KIND_FILTER_LABEL: Record<CosmeticKind, string> = {
  border: 'Borders',
  sticker: 'Stickers',
  name_color: 'Text color',
  name_outline: 'Text outline',
  footer_color: 'Footer color',
  particle: 'Particles',
};
type CosmeticSort = 'kind' | 'name_asc' | 'name_desc';
const DEFAULT_ODDS: RoomRaidOdds = { fatigued: 3, injured: 1.5, wounded: 0.5 };
const ZERO: RoomRaidRewards = { coins: 0, cells: 0, account_xp: 0, pet_xp: 0, pet_pills: 0, cosmetic_key: null };
const raw = (p: string | null) => (p && p.startsWith(SHARED_ART_PREFIX) ? p.slice(SHARED_ART_PREFIX.length) : p && p.startsWith('catalog/') ? p : null);
const intOk = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;

function ParentPicker({ value, onPick, locked }: { value: Pick | null; onPick: (p: Pick) => void; locked: boolean }) {
  const [kind, setKind] = useState<'animal' | 'fusion'>('animal');
  const [q, setQ] = useState(''); const [res, setRes] = useState<AdminCatalogEntry[]>([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const gen = useRef(0);
  useEffect(() => {
    const term = q.trim(); if (!term) { setRes([]); return; }
    const t = window.setTimeout(async () => { const my = ++gen.current; setBusy(true); setErr('');
      try { const r = await adminCatalog(kind, term, 1); if (my === gen.current) setRes(r?.entries ?? []); } catch (e) { if (my === gen.current) setErr(errText(e)); } finally { if (my === gen.current) setBusy(false); } }, 300);
    return () => clearTimeout(t);
  }, [q, kind]);
  return <div className="field"><span>Raid boss card{locked ? ' (locked once saved)' : ''}</span>
    {value && <div className="raid-admin-pick on" data-testid="admin-rr-parent-selected"><div><b>{value.name}</b><div className="row-sub"><code style={{ fontSize: 10 }}>{value.identity}</code></div></div></div>}
    {!locked && <>
      <div style={{ display: 'flex', gap: 6, margin: '8px 0' }}>{(['animal', 'fusion'] as const).map((k) => <button key={k} type="button" className={`rr-chip ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)} data-testid={`button-admin-rr-kind-${k}`}>{k === 'animal' ? 'Animals' : 'Fusions'}</button>)}</div>
      <div style={{ position: 'relative' }}><Search size={13} style={{ position: 'absolute', left: 10, top: 13, opacity: .6 }} /><input className="input" style={{ paddingLeft: 30 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search catalog" aria-label="Search parent card" data-testid="input-admin-rr-parent-search" /></div>
      {err && <div className="notice error" role="alert">{err}</div>}
      {busy ? <div className="loading-shimmer" style={{ height: 44, marginTop: 8 }} /> : q.trim() && <div className="raid-admin-results">{res.length ? res.map((r) => <button type="button" key={r.identity} className="raid-admin-pick" onClick={() => { onPick({ identity: r.identity, name: r.name }); setQ(''); }} data-testid={`button-admin-rr-parent-${r.identity}`}><RaidArt path={r.shared_image_path ? SHARED_ART_PREFIX + r.shared_image_path : null} label={r.name} small /><div style={{ minWidth: 0 }}><b>{r.name}</b><div className="row-sub">{[r.element, r.secondary_element].filter(Boolean).join('/')} · {r.category}</div></div></button>) : <p className="row-sub">No matches.</p>}</div>}
    </>}
  </div>;
}

function CatalogCardRewardPicker({ value, onChange, disabled }: {
  value: RoomRaidCatalogCardReward | null;
  onChange: (card: RoomRaidCatalogCardReward | null) => void;
  disabled: boolean;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<AdminCatalogEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const gen = useRef(0);
  useEffect(() => {
    const term = q.trim();
    if (!term) { setResults([]); setBusy(false); setError(''); return; }
    const timer = window.setTimeout(async () => {
      const current = ++gen.current;
      setBusy(true); setError('');
      try {
        const page = await adminCatalogFiltered('animal', term, 1);
        if (current === gen.current) setResults(page?.entries ?? []);
      } catch (e) {
        if (current === gen.current) setError(errText(e));
      } finally {
        if (current === gen.current) setBusy(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q]);

  const select = (entry: AdminCatalogEntry) => {
    onChange({
      id: entry.id,
      identity: entry.identity,
      name: entry.name,
      element: entry.element,
      power: entry.power,
      rarity: String(entry.rarity),
      image_path: entry.shared_image_path,
      exclusive: !!entry.exclusive,
    });
    setQ('');
    setResults([]);
  };

  return <div className="field" style={{ gridColumn: '1 / -1' }} data-testid="admin-rr-card-reward-picker">
    <span>Specific animal card reward · each active contributor</span>
    {value && <div className="soft-panel" style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '6px 0 10px' }} data-testid="admin-rr-card-reward-selected">
      <RaidArt path={value.image_path ? (value.image_path.startsWith('shared:') ? value.image_path : `shared:${value.image_path}`) : null} label={value.name} small />
      <div style={{ minWidth: 0, flex: 1 }}><strong>{value.name}</strong><div className="row-sub">{value.element} · Power {value.power} · {value.rarity}{value.exclusive ? ' · Exclusive reward-only' : ''}</div></div>
      <button type="button" className="btn ghost" disabled={disabled} onClick={() => onChange(null)} data-testid="button-admin-rr-remove-card-reward">Remove</button>
    </div>}
    <input className="input" value={q} disabled={disabled} onChange={(e) => setQ(e.target.value)} placeholder="Search active animal cards" aria-label="Search animal card raid reward" data-testid="input-admin-rr-card-reward-search" />
    {error && <div className="notice error" role="alert">{error}</div>}
    {busy && <div className="loading-shimmer" style={{ height: 44, marginTop: 8 }} />}
    {!busy && results.length > 0 && <div className="raid-admin-results">
      {results.map((entry) => <button type="button" key={entry.identity} className="raid-admin-pick" disabled={disabled} onClick={() => select(entry)} data-testid={`button-admin-rr-card-reward-${entry.identity}`}>
        <RaidArt path={entry.shared_image_path ? SHARED_ART_PREFIX + entry.shared_image_path : null} label={entry.name} small />
        <div style={{ minWidth: 0 }}><b>{entry.name}</b><div className="row-sub">{entry.element} · Power {entry.power} · {entry.rarity}{entry.exclusive ? ' · Exclusive reward-only' : ''}</div></div>
      </button>)}
    </div>}
    <p className="row-sub">Optional. This is a direct reward configured by an admin, so exclusive reward-only animals can be selected here even though random drops exclude them.</p>
  </div>;
}

function Form({ t, cosmetics, standaloneEnabled, parentlessEnabled, multipleCosmeticsEnabled, done, cancel }: { t: RoomRaidTemplate | null; cosmetics: Cosmetic[]; standaloneEnabled: boolean; parentlessEnabled: boolean; multipleCosmeticsEnabled: boolean; done: (m: string) => void; cancel: () => void }) {
  const [name, setName] = useState(t?.name ?? '');
  const [baseHp, setBaseHp] = useState(String(t?.base_hp ?? 10000));
  const [available, setAvailable] = useState(t?.available ?? true);
  const [defaultDifficulty, setDefaultDifficulty] = useState<RoomRaidDifficultyId>(t?.default_difficulty ?? 'hard');
  const [presetNotice, setPresetNotice] = useState('');
  const [parent, setParent] = useState<Pick | null>(() => {
    const identity = t?.boss_identity ?? t?.boss.identity;
    return identity ? { identity, name: t?.boss_name ?? t?.boss.name ?? '' } : null;
  });
  const [standalone, setStandalone] = useState(t ? t.variant.standalone ?? false : true);
  const [stats, setStats] = useState<VariantCardStats>(t?.variant.standalone_stats ?? { element: 'Earth', power: 1, rarity: 'common', complex_ability_id: null });
  const [label, setLabel] = useState(t?.variant.label ?? '');
  const [boost, setBoost] = useState<ElementType[]>(t?.boosted_elements ?? []);
  const [odds, setOdds] = useState({ fatigued: String((t?.injury_odds ?? DEFAULT_ODDS).fatigued), injured: String((t?.injury_odds ?? DEFAULT_ODDS).injured), wounded: String((t?.injury_odds ?? DEFAULT_ODDS).wounded) });
  const r0 = t?.rewards ?? ZERO;
  const [rw, setRw] = useState({ coins: String(r0.coins), cells: String(r0.cells), account_xp: String(r0.account_xp), pet_xp: String(r0.pet_xp), pet_pills: String(r0.pet_pills) });
  const [cardReward, setCardReward] = useState<RoomRaidCatalogCardReward | null>(r0.catalog_card ?? null);
  const [cos, setCos] = useState<string[]>(() => raidCosmeticKeys(r0));
  const [cosmeticSearch, setCosmeticSearch] = useState('');
  const [cosmeticKind, setCosmeticKind] = useState<CosmeticKind | 'all'>('all');
  const [cosmeticSort, setCosmeticSort] = useState<CosmeticSort>('kind');
  const [varFile, setVarFile] = useState<File | null>(null); const [bgFile, setBgFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const req = useRef<{ key: string; id: string } | null>(null);
  const variantUploads = useRef(new Map<File, string>()); const backgroundUploads = useRef(new Map<File, string>()); const attempted = useRef(false);
  const ensureVariant = async (f: File) => { const h = variantUploads.current.get(f); if (h) return h; const p = await uploadVariantArt(f); variantUploads.current.set(f, p); return p; };
  const ensureBackground = async (f: File) => { const h = backgroundUploads.current.get(f); if (h) return h; const p = await uploadSharedArt(f); backgroundUploads.current.set(f, p); return p; };
  const existingVar = raw(t?.variant.image_path ?? null); const existingBg = raw(t?.background_path ?? null);
  const applyStandardBossPreset = () => {
    const filenameName = varFile?.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    const bossName = (filenameName || 'Raid Boss').slice(0, 60);
    setName(bossName);
    setLabel(bossName.slice(0, 40));
    setBaseHp('250000');
    setRw({ coins: '10000', cells: '0', account_xp: '10000', pet_xp: '10000', pet_pills: '0' });
    setStandalone(true);
    setStats((current) => ({ ...current, complex_ability_id: null }));
  };
  const applyDifficultyPreset = (difficultyId: RoomRaidDifficultyId) => {
    const difficulty = ROOM_RAID_DIFFICULTIES.find((option) => option.id === difficultyId);
    if (!difficulty) return;
    const preset = roomRaidTemplatePreset({
      ...r0,
      coins: Number(rw.coins),
      cells: Number(rw.cells),
      account_xp: Number(rw.account_xp),
      pet_xp: Number(rw.pet_xp),
      pet_pills: Number(rw.pet_pills),
    }, difficulty);
    setBaseHp(String(preset.base_hp));
    setDefaultDifficulty(difficulty.id);
    setRw((current) => ({
      ...current,
      coins: String(preset.rewards.coins),
      cells: String(preset.rewards.cells),
      account_xp: String(preset.rewards.account_xp),
      pet_xp: String(preset.rewards.pet_xp),
    }));
    setPresetNotice(`${difficulty.label} is set for new rooms. Its legacy HP and base rewards are filled below; save the template to keep the changes.`);
  };
  const total = Number(odds.fatigued) + Number(odds.injured) + Number(odds.wounded);
  const unselectedCosmetics = cosmetics.filter(c => !cos.includes(c.key));
  const searchTerm = cosmeticSearch.trim().toLowerCase();
  const filteredCosmetics = unselectedCosmetics.filter(c => {
    const kind = c.kind as CosmeticKind;
    const searchableText = `${c.name} ${KIND_LABEL[kind] ?? c.kind} ${COSMETIC_KIND_FILTER_LABEL[kind] ?? ''} ${c.exclusive ? 'exclusive' : ''}`.toLowerCase();
    return (cosmeticKind === 'all' || c.kind === cosmeticKind) && (!searchTerm || searchableText.includes(searchTerm));
  }).sort((a, b) => {
    if (cosmeticSort === 'kind') {
      const kindOrder = COSMETIC_KINDS.indexOf(a.kind as CosmeticKind) - COSMETIC_KINDS.indexOf(b.kind as CosmeticKind);
      if (kindOrder) return kindOrder;
    }
    const nameOrder = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    return cosmeticSort === 'name_desc' ? -nameOrder : nameOrder;
  });
  const groupedCosmetics = COSMETIC_KINDS
    .filter((kind) => cosmeticKind === 'all' || cosmeticKind === kind)
    .map((kind) => ({ kind, items: filteredCosmetics.filter((cosmetic) => cosmetic.kind === kind) }))
    .filter((group) => group.items.length > 0);

  const submit = async () => {
    setError('');
    const n = name.trim(), l = label.trim(), hp = Number(baseHp);
    if (!n || n.length > 60) return setError('Name must be 1 to 60 characters.');
    if (!intOk(hp, 1, 1_000_000_000)) return setError('Base HP must be a whole number from 1 to 1,000,000,000.');
    if (!standalone && !parent) return setError('Choose the variant parent card.');
    if (standalone && (!intOk(stats.power, 0, 10) || (stats.secondary_element && stats.secondary_element === stats.element)
      || (stats.tertiary_element && (!stats.secondary_element || stats.tertiary_element === stats.element || stats.tertiary_element === stats.secondary_element)))) return setError('Choose power from 0 to 10 and distinct elements.');
    if (!l || l.length > (standalone ? 40 : 48)) return setError(`Variant label must be 1 to ${standalone ? 40 : 48} characters.`);
    if (standalone && !standaloneEnabled) return setError('Apply the standalone variant-card database update first.');
    if (standalone && !t && !parentlessEnabled) return setError('Apply the parentless raid database update first. Your inputs have been kept.');
    const o: RoomRaidOdds = { fatigued: Number(odds.fatigued), injured: Number(odds.injured), wounded: Number(odds.wounded) };
    if (Object.values(o).some((v) => !Number.isFinite(v) || v < 0) || total > 100) return setError('Injury odds must be 0 or more and total at most 100%.');
    if (!multipleCosmeticsEnabled && cos.length > 1) { setError('Apply database update 216 before saving multiple cosmetic rewards.'); setBusy(false); return; }
    const rewards: RoomRaidRewards = {
      coins: Number(rw.coins), cells: Number(rw.cells), account_xp: Number(rw.account_xp), pet_xp: Number(rw.pet_xp), pet_pills: Number(rw.pet_pills),
      cosmetic_key: cos[0] ?? null, cosmetic_keys: cos, catalog_card_id: cardReward?.id ?? null,
    };
    if ((['coins', 'cells', 'account_xp', 'pet_xp', 'pet_pills'] as const).some((k) => !intOk(rewards[k], 0, 1_000_000))) return setError('Reward quantities must be whole numbers from 0 to 1,000,000.');
    if (!varFile && !existingVar) return setError('Upload the variant art.');
    setBusy(true);
    try {
      const variant_image_path = varFile ? await ensureVariant(varFile) : existingVar!;
      const background_path = bgFile ? await ensureBackground(bgFile) : existingBg;
      const body = { ...(t ? { id: t.id } : {}), name: n, base_hp: hp, available, default_difficulty: defaultDifficulty, parent_identity: standalone && !t ? null : parent?.identity ?? null,
        standalone_variant: standalone, ...(standalone ? { standalone_stats: stats } : {}), variant_label: l, variant_image_path, background_path, boosted_elements: boost, injury_odds: o, rewards };
      const key = JSON.stringify(body);
      if (!req.current || req.current.key !== key) req.current = { key, id: newRequestId() };
      const payload: RoomRaidConfig = { ...body, request_id: req.current.id };
      attempted.current = true;
      await adminRoomRaidSave(payload);
      variantUploads.current.clear(); backgroundUploads.current.clear(); req.current = null;
      done(t ? 'Template saved. Existing rooms keep their snapshot; only new rooms use the changes.' : 'Raid template created.');
    } catch (e) { setError(`${errText(e)} Inputs kept; retrying the same payload reuses the same request.`); }
    finally { setBusy(false); }
  };
  const cleanup = async () => { if (!attempted.current) for (const p of [...variantUploads.current.values(), ...backgroundUploads.current.values()]) await discardFreshUpload(p); variantUploads.current.clear(); backgroundUploads.current.clear(); };
  const num = (v: string, set: (s: string) => void, lbl: string, id: string, step = '1') => <label className="field"><span>{lbl}</span><input className="input" type="number" inputMode="decimal" step={step} min={0} value={v} onChange={(e) => set(e.target.value)} data-testid={id} /></label>;

  return <form className="raid-card rr-section" onSubmit={(e) => { e.preventDefault(); void submit(); }} data-testid="form-admin-rr">
    <h3>{t ? `Edit ${t.name}` : 'New room raid template'}</h3>
    <p className="row-sub">Rooms snapshot the template when opened. Set the fixed difficulty for future rooms here; players cannot change it. HP uses that tier plus joined pet levels. Standalone bosses and reward cards need no parent. Linked variants use the selected parent card’s stats.</p>
    <Art label="Boss and reward card art (required)" file={varFile} setFile={setVarFile} existing={t?.variant.image_path ?? null} onError={setError} testId="upload-admin-rr-variant" variantArt />
    {!t && <div className="raid-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: 12 }}>
      <div><strong>Quick setup</strong><p className="row-sub">Uses the uploaded filename as the boss name when available.</p></div>
      <button type="button" className="btn secondary" disabled={!standaloneEnabled || busy} onClick={applyStandardBossPreset} data-testid="button-admin-rr-standard-boss-preset">Apply standard boss defaults</button>
    </div>}
    <div className="rr-admin-grid">
      <label className="field"><span>Difficulty for new rooms</span><select className="select" value={defaultDifficulty} disabled={busy} onChange={(event) => applyDifficultyPreset(event.target.value as RoomRaidDifficultyId)} data-testid="select-admin-rr-difficulty">
        {ROOM_RAID_DIFFICULTIES.map((difficulty) => <option key={difficulty.id} value={difficulty.id}>{difficulty.label} · {difficulty.base_hp.toLocaleString()} base HP + {difficulty.hp_per_pet_level.toLocaleString()} per pet level</option>)}
      </select></label>
      <label className="field"><span>Name</span><input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} data-testid="input-admin-rr-name" /></label>
      {num(baseHp, setBaseHp, 'Legacy base HP', 'input-admin-rr-hp')}
      <label className="field"><span>Availability</span><button type="button" className={`rr-chip ${available ? 'on' : ''}`} aria-pressed={available} onClick={() => setAvailable(!available)} data-testid="button-admin-rr-available">{available ? 'Available to new rooms' : 'Hidden from catalog'}</button></label>
    </div>
    <p className="row-sub" data-testid="text-admin-rr-preset-scope">
      Changing this tier fills the template’s legacy base HP and fixed coin, cell, and XP rewards. Pet Pills, selected cards, and cosmetics stay unchanged. New rooms use the saved tier; open room snapshots are not rewritten.
    </p>
    {presetNotice && <p className="notice" role="status" data-testid="text-admin-rr-preset-applied">{presetNotice}</p>}
    <div className="field"><span>Boosted elements (x2 per match)</span><div style={{ display: 'flex', gap: 6 }}>{ELS.map((e) => <button type="button" key={e} className={`rr-chip ${boost.includes(e) ? 'on' : ''}`} aria-pressed={boost.includes(e)} onClick={() => setBoost(boost.includes(e) ? boost.filter((x) => x !== e) : [...boost, e])} data-testid={`button-admin-rr-boost-${e}`}>{e}</button>)}</div></div>
    {t && <p className="row-sub">If a room already exists for this template, the server rejects label or art changes.</p>}
    <div className="field">
      <span>Boss and reward card type{!standaloneEnabled ? ' · database update required' : t ? ' · fixed after template creation' : ''}</span>
      <div className="ol-tabs" role="tablist" aria-label="Raid boss card type">
        <button type="button" role="tab" aria-selected={standalone} className={`ol-tab ${standalone ? 'on' : ''}`} disabled={!standaloneEnabled || !!t} onClick={() => setStandalone(true)} data-testid="button-admin-rr-standalone">Standalone solo card</button>
        <button type="button" role="tab" aria-selected={!standalone} className={`ol-tab ${!standalone ? 'on' : ''}`} disabled={!!t} onClick={() => setStandalone(false)} data-testid="button-admin-rr-linked">Linked to a parent</button>
      </div>
    </div>
    {!standalone && <ParentPicker value={parent} onPick={setParent} locked={!!t} />}
    {standalone && <>
      <p className="row-sub">No parent card is required. Set this standalone reward’s stats below.{t ? ' Existing card stats can be changed in Admin Catalog → Standalone variants.' : ''}</p>
      <div className="rr-admin-grid" data-testid="admin-rr-standalone-stats">
        <label className="field"><span>Card power (0–10)</span><input className="input" type="number" min={0} max={10} step={1} disabled={!!t} value={stats.power} onChange={(e) => setStats({ ...stats, power: Number(e.target.value) })} data-testid="input-admin-rr-power" /></label>
        <label className="field"><span>Card rarity</span><select className="select" disabled={!!t} value={stats.rarity} onChange={(e) => setStats({ ...stats, rarity: e.target.value as VariantCardStats['rarity'] })} data-testid="select-admin-rr-rarity">{(['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'] as const).map(r => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}</select></label>
        <label className="field"><span>Primary element</span><select className="select" disabled={!!t} value={stats.element} onChange={(e) => setStats({ ...stats, element: e.target.value as ElementType, secondary_element: null, tertiary_element: null })} data-testid="select-admin-rr-element">{ELS.map(el => <option key={el}>{el}</option>)}</select></label>
        <label className="field"><span>Second element (optional)</span><select className="select" disabled={!!t} value={stats.secondary_element ?? ''} onChange={(e) => setStats({ ...stats, secondary_element: e.target.value as ElementType || null, tertiary_element: null })} data-testid="select-admin-rr-secondary"><option value="">None</option>{ELS.filter(el => el !== stats.element).map(el => <option key={el}>{el}</option>)}</select></label>
        <label className="field"><span>Third element (optional)</span><select className="select" disabled={!!t || !stats.secondary_element} value={stats.tertiary_element ?? ''} onChange={(e) => setStats({ ...stats, tertiary_element: e.target.value as ElementType || null })} data-testid="select-admin-rr-tertiary"><option value="">None</option>{ELS.filter(el => el !== stats.element && el !== stats.secondary_element).map(el => <option key={el}>{el}</option>)}</select></label>
      </div>
      <RaidComplexAbilityPicker value={stats.complex_ability_id} onChange={(complex_ability_id) => setStats({ ...stats, complex_ability_id })} testId="select-admin-rr-ability" label="Standalone raid card ability" />
    </>}
    <label className="field"><span>Variant label ({label.trim().length}/{standalone ? 40 : 48})</span><input className="input" value={label} maxLength={standalone ? 40 : 48} onChange={(e) => setLabel(e.target.value)} data-testid="input-admin-rr-label" /></label>
    <Art label="Background (optional)" file={bgFile} setFile={setBgFile} existing={t?.background_path ?? null} onError={setError} testId="upload-admin-rr-bg" />
    <h3 style={{ fontSize: 16, marginTop: 10 }}>Hourly injury odds (total {Number.isFinite(total) ? total.toFixed(2) : '--'}% of 100)</h3>
    <div className="rr-admin-grid">{num(odds.fatigued, (v) => setOdds({ ...odds, fatigued: v }), 'Fatigued %', 'input-admin-rr-fatigued', '0.1')}{num(odds.injured, (v) => setOdds({ ...odds, injured: v }), 'Injured %', 'input-admin-rr-injured', '0.1')}{num(odds.wounded, (v) => setOdds({ ...odds, wounded: v }), 'Wounded %', 'input-admin-rr-wounded', '0.1')}</div>
    <h3 style={{ fontSize: 16, marginTop: 10 }}>Rewards per active contributor</h3>
     <p className="row-sub" data-testid="text-admin-rr-difficulty-rewards">
       In regular rooms, difficulty sets coins, Fusion Cells, account XP, and pet XP. These template amounts still apply to summoned raids; pet pills, animal-card rewards, and selected cosmetics remain included in regular rooms.
     </p>
    <div className="rr-admin-grid">
      {num(rw.coins, (v) => setRw({ ...rw, coins: v }), 'Coins', 'input-admin-rr-coins')}{num(rw.cells, (v) => setRw({ ...rw, cells: v }), 'Fusion cells', 'input-admin-rr-cells')}
      {num(rw.account_xp, (v) => setRw({ ...rw, account_xp: v }), 'Account XP', 'input-admin-rr-axp')}{num(rw.pet_xp, (v) => setRw({ ...rw, pet_xp: v }), 'Pet XP (uncapped; surplus is banked)', 'input-admin-rr-pxp')}
      {num(rw.pet_pills, (v) => setRw({ ...rw, pet_pills: v }), 'Pet pills', 'input-admin-rr-pills')}
      <CatalogCardRewardPicker value={cardReward} onChange={setCardReward} disabled={busy} />
      <div style={{ minWidth: 0 }}>
         <div className="field">
           <span>Cosmetic rewards</span>
           <div className="rr-admin-grid" style={{ marginTop: 6 }} data-testid="filters-admin-rr-cosmetics">
             <label className="field"><span>Search cosmetics</span><input className="input" value={cosmeticSearch} disabled={busy} onChange={e => setCosmeticSearch(e.target.value)} placeholder="Name or type" aria-label="Search raid room cosmetics" data-testid="input-admin-rr-cosmetic-search" /></label>
             <label className="field"><span>Sort cosmetics</span><select className="select" value={cosmeticSort} disabled={busy} onChange={e => setCosmeticSort(e.target.value as CosmeticSort)} aria-label="Sort raid room cosmetics" data-testid="select-admin-rr-cosmetic-sort">
               <option value="kind">By type, then name</option><option value="name_asc">Name A–Z</option><option value="name_desc">Name Z–A</option>
             </select></label>
             <div style={{ gridColumn: '1 / -1', minWidth: 0 }}>
               <span className="row-sub" style={{ display: 'block', marginBottom: 6 }}>Filter by type</span>
               <div role="group" aria-label="Filter raid room cosmetics by type" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }} data-testid="admin-rr-cosmetic-type-filters">
                 <button type="button" className={`rr-chip ${cosmeticKind === 'all' ? 'on' : ''}`} aria-pressed={cosmeticKind === 'all'} disabled={busy} onClick={() => setCosmeticKind('all')} data-testid="button-admin-rr-cosmetic-kind-all">All types</button>
                 {COSMETIC_KINDS.map(kind => <button type="button" key={kind} className={`rr-chip ${cosmeticKind === kind ? 'on' : ''}`} aria-pressed={cosmeticKind === kind} disabled={busy} onClick={() => setCosmeticKind(kind)} data-testid={`button-admin-rr-cosmetic-kind-${kind}`}>{COSMETIC_KIND_FILTER_LABEL[kind]}</button>)}
               </div>
             </div>
           </div>
           <label className="field"><span>Add a cosmetic</span><select className="select" value="" disabled={busy || cos.length >= 50 || (!multipleCosmeticsEnabled && cos.length >= 1)}
             onChange={e => { const key = e.target.value; if (key) setCos(current => current.includes(key) ? current : [...current, key]); }} data-testid="select-admin-rr-cosmetic">
             <option value="">Choose a cosmetic to add</option>{cosmeticSort === 'kind'
               ? groupedCosmetics.map(group => <optgroup key={group.kind} label={KIND_LABEL[group.kind]}>{group.items.map(c => <option key={c.key} value={c.key}>{c.name}{c.exclusive ? ' · Exclusive' : ''}</option>)}</optgroup>)
               : filteredCosmetics.map(c => <option key={c.key} value={c.key}>{c.name} ({KIND_LABEL[c.kind as CosmeticKind] ?? c.kind}){c.exclusive ? ' · Exclusive' : ''}</option>)}</select></label>
         </div>
         {!filteredCosmetics.length && <p className="row-sub" role="status" data-testid="text-admin-rr-cosmetic-no-matches">
           {cos.length >= 50 ? 'The 50-cosmetic limit has been reached.' : !unselectedCosmetics.length ? 'All available cosmetics have been selected.' : 'No unselected cosmetics match these filters.'}
         </p>}
        <p className="row-sub">{multipleCosmeticsEnabled ? 'Choose up to 50 different cosmetics. Players receive every selected cosmetic once, not a random choice.' : 'Multiple cosmetic rewards require database update 216.'}</p>
        {cos.map(key => {
          const chosen = cosmetics.find(c => c.key === key);
          return <div key={key} className="soft-panel" data-testid="preview-admin-rr-cosmetic" style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 10, minWidth: 0 }}>
            {chosen && (chosen.kind === 'border' || chosen.kind === 'sticker' || chosen.kind === 'name_color' || chosen.kind === 'name_outline' || chosen.kind === 'footer_color' || chosen.kind === 'particle') && <CosmeticSwatch kind={chosen.kind} styleKey={key} label={chosen.name} />}
            <div style={{ minWidth: 0, flex: 1, overflowWrap: 'anywhere' }}><strong>{chosen?.name ?? key}</strong><div className="row-sub">{chosen && (chosen.kind === 'border' || chosen.kind === 'sticker' || chosen.kind === 'name_color' || chosen.kind === 'name_outline' || chosen.kind === 'footer_color' || chosen.kind === 'particle') ? KIND_LABEL[chosen.kind] : 'Cosmetic'}{chosen?.exclusive ? ' · Exclusive' : ''} · Reward preview</div></div>
            <button type="button" className="btn ghost" disabled={busy} aria-label={`Remove ${chosen?.name ?? key} reward`} onClick={() => setCos(current => current.filter(value => value !== key))} data-testid={`button-remove-rr-cosmetic-${key}`}>Remove</button>
          </div>;
        })}
        {!cos.length && <p className="row-sub" data-testid="text-admin-rr-cosmetic-preview-empty">No cosmetic rewards selected.</p>}
      </div>
    </div>
    <p className="row-sub" data-testid="text-admin-rr-pet-xp">Raid Pet XP is awarded in full, even above the next level-up threshold. Players claim pet levels manually; each claim uses only that level’s required XP and keeps the rest.</p>
    {error && <div className="notice error" role="alert" data-testid="error-admin-rr">{error}</div>}
    <div className="rr-actions"><button type="button" className="btn ghost" disabled={busy} onClick={() => { void cleanup(); cancel(); }} data-testid="button-admin-rr-cancel">Cancel</button><button type="submit" className="btn" disabled={busy} data-testid="button-admin-rr-save">{busy ? 'Saving...' : 'Save template'}</button></div>
  </form>;
}

export function AdminRaidCatalog({ notify }: { notify: Notify }) {
  const [data, setData] = useState<{ templates: RoomRaidTemplate[]; cosmetics: Cosmetic[]; standalone_variants?: boolean; parentless_standalone_variants?: boolean; multiple_cosmetics?: boolean } | null>(null);
  const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<RoomRaidTemplate | 'new' | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const toggleReq = useRef<{ key: string; id: string } | null>(null);
  const load = useCallback(async () => { setLoading(true); setError(''); try { setData(await adminRoomRaidCatalog()); } catch (e) { setError(errText(e)); } finally { setLoading(false); } }, []);
  useEffect(() => { void load(); }, [load]);
  const toggle = async (t: RoomRaidTemplate) => {
    const vp = raw(t.variant.image_path); if (!vp) return notify('This template has no catalog-art variant path; edit it and upload art first.', 'error');
    const body = { id: t.id, name: t.name, base_hp: t.base_hp, available: !t.available, default_difficulty: t.default_difficulty ?? 'hard', parent_identity: t.boss_identity ?? t.boss.identity, standalone_variant: t.variant.standalone ?? false, variant_label: t.variant.label, variant_image_path: vp, background_path: raw(t.background_path), boosted_elements: t.boosted_elements, injury_odds: t.injury_odds, rewards: t.rewards };
    const key = JSON.stringify(body); if (!toggleReq.current || toggleReq.current.key !== key) toggleReq.current = { key, id: newRequestId() };
    setToggling(t.id);
    try { await adminRoomRaidSave({ ...body, request_id: toggleReq.current.id }); toggleReq.current = null; notify(body.available ? 'Template available for new rooms.' : 'Template hidden. Live rooms continue.', 'success'); await load(); }
    catch (e) { notify(`${errText(e)} Retry reuses the same request.`, 'error'); } finally { setToggling(null); }
  };
  return <div className="page-wrap raid rr" data-testid="admin-raid-catalog">
    <div className="page-heading"><div><div className="eyebrow">Admin · room raids</div><h1>Raid <span>catalog</span></h1><p className="subhead">Create, edit and reuse room bosses. Switch availability to retire or bring one back.</p></div>
      <div style={{ display: 'flex', gap: 8 }}><button className="btn secondary" onClick={() => void load()} data-testid="button-admin-rr-refresh"><RefreshCw size={15} />Refresh</button>{!editing && <button className="btn" onClick={() => setEditing('new')} disabled={!data} data-testid="button-admin-rr-new"><Plus size={15} />New template</button>}</div></div>
    {editing && data && <Form key={editing === 'new' ? 'new' : editing.id} t={editing === 'new' ? null : editing} cosmetics={data.cosmetics} standaloneEnabled={data.standalone_variants === true} parentlessEnabled={data.parentless_standalone_variants === true} multipleCosmeticsEnabled={data.multiple_cosmetics === true} cancel={() => setEditing(null)} done={(m) => { notify(m, 'success'); setEditing(null); void load(); }} />}
    {error ? <div className="notice error" role="alert" data-testid="error-admin-rr-list">Could not load templates: {error} <button className="text-link eco-linkbtn" onClick={() => void load()}>Retry</button></div>
      : loading && !data ? <div className="loading-shimmer" style={{ height: 80 }} />
      : !data?.templates.length ? <div className="empty-state" data-testid="empty-admin-rr"><h3>No room raid templates</h3><p>Create the first boss for players to open rooms against.</p></div>
      : <section className="raid-card" data-testid="list-admin-rr">{data.templates.map((t) => <div key={t.id} className="raid-row" style={{ gridTemplateColumns: '52px minmax(0,1fr) auto' }} data-testid={`row-admin-rr-${t.id}`}>
        <RaidArt path={t.variant.image_path} label={t.variant.label} small />
         <div style={{ minWidth: 0 }}><div className="t">{t.name} · {t.variant.label}</div><div className="s">{t.variant.standalone ? 'Standalone reward card' : `${t.boss_name ?? t.boss.name} · variant`}{t.variant.standalone ? ` · ${t.variant.standalone_stats?.complex_ability_id === 'none' ? 'No ability' : COMPLEX_ABILITIES_ALPHABETICAL.find(ability => ability.id === t.variant.standalone_stats?.complex_ability_id)?.name ?? 'Automatic ability'}` : ''} · {ROOM_RAID_DIFFICULTIES.find(option => option.id === t.default_difficulty)?.label ?? 'Hard'} · Template: {t.base_hp.toLocaleString()} HP, {t.rewards.coins.toLocaleString()} coins, {t.rewards.cells.toLocaleString()} cells, {t.rewards.account_xp.toLocaleString()} account XP, {t.rewards.pet_xp.toLocaleString()} pet XP · odds {t.injury_odds.fatigued}/{t.injury_odds.injured}/{t.injury_odds.wounded}% · {t.available ? 'available' : 'hidden'}</div></div>
        <div style={{ display: 'flex', gap: 6 }}><button className={`rr-chip ${t.available ? 'on' : ''}`} disabled={toggling === t.id} onClick={() => void toggle(t)} aria-pressed={t.available} data-testid={`button-admin-rr-toggle-${t.id}`}>{t.available ? 'On' : 'Off'}</button><button className="icon-btn" onClick={() => setEditing(t)} aria-label={`Edit ${t.name}`} data-testid={`button-admin-rr-edit-${t.id}`}><Pencil size={15} /></button></div>
        <AdminRaidBossMusic kind="room" id={t.id} />
      </div>)}</section>}
  </div>;
}
