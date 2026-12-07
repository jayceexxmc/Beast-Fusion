import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Check, ChevronRight, Coins, LoaderCircle, Plus, RotateCcw, Save, Sparkles, Upload, X } from 'lucide-react';
import { adminArchiveCrate, adminCrateCatalog, adminCrateOffer, adminSaveCrate, discardFreshUpload, validateArt, uploadSharedArt, type AdminCrate, type AdminCrateBonusDrop, type AdminCrateCatalog, type AdminCrateSave, type AdminCrateExclusiveOption } from '@/lib/admin-db';
import { cardImageUrl, type ElementType } from '@/lib/beast-db';
import './admin-crate-editor.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
type Draft = {
  key: string; name: string; cost: string; element: ElementType | 'all';
  natural: boolean; weights: string[]; card_count: string; guaranteed_new_cards: string;
  guaranteed_duplicate_cards: string; duplicate_chance: string; bonus_copy_chance: string;
  food_min: string; food_max: string; fusion_cell_chance: string; coins_min: string; coins_max: string;
  bonus_drops: AdminCrateBonusDrop[]; exclusive_card_ids: string[];
  image_path: string | null; closed_image_path: string | null; open_image_path: string | null;
  pack_closed_image_path: string | null; pack_open_image_path: string | null;
};

type ArtSide = 'closed' | 'open' | 'pack_closed' | 'pack_open';
type ArtMap = Record<ArtSide, string | null>;
type ArtField = 'closed_image_path' | 'open_image_path' | 'pack_closed_image_path' | 'pack_open_image_path';
const emptyArtMap = (): ArtMap => ({ closed: null, open: null, pack_closed: null, pack_open: null });
const ART_FIELDS: Record<ArtSide, ArtField> = {
  closed: 'closed_image_path',
  open: 'open_image_path',
  pack_closed: 'pack_closed_image_path',
  pack_open: 'pack_open_image_path',
};
const artField = (side: ArtSide): ArtField => ART_FIELDS[side];

const RARITIES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Mythic', 'Legendary'];
const RARITY_KEYS = ['common', 'uncommon', 'rare', 'epic', 'mythical', 'legendary'];
const asPercent = (basisPoints: number) => (basisPoints / 100).toFixed(2);
const errText = (error: unknown) => error instanceof Error ? error.message : String(error);
const isCardlessCrate = (key: string) => key === 'cosmetic' || key === 'variant_pack';

function freshKey() {
  return `custom_${crypto.randomUUID().replaceAll('-', '')}`;
}

function toDraft(crate?: AdminCrate): Draft {
  const weights = crate?.rarity_weights;
  const sixWeights = weights ? [...weights.slice(0, 6), ...Array(Math.max(0, 6 - weights.length)).fill(0)].slice(0, 6) : [0, 0, 0, 0, 0, 0];
  const legacyImage = crate?.image_path ?? null;
  return {
    key: crate?.key ?? freshKey(), name: crate?.name ?? '', cost: String(crate?.offer?.cost ?? crate?.fixed_cost ?? 150),
    element: crate?.element ?? 'all', natural: !weights,
    weights: sixWeights.map(asPercent), card_count: String(crate?.card_count ?? 3),
    guaranteed_new_cards: String(crate?.guaranteed_new_cards ?? 0),
    guaranteed_duplicate_cards: String(crate?.guaranteed_duplicate_cards ?? 0),
    duplicate_chance: String(crate?.duplicate_chance ?? 0),
    bonus_copy_chance: String(crate?.bonus_copy_chance ?? 0),
    food_min: String(crate?.food_min ?? 0), food_max: String(crate?.food_max ?? 0),
    fusion_cell_chance: String(crate?.fusion_cell_chance ?? 0),
    coins_min: String(crate?.coins_min ?? 0), coins_max: String(crate?.coins_max ?? 0),
    bonus_drops: crate?.bonus_drops ?? [],
    exclusive_card_ids: crate?.exclusive_card_ids ?? [],
    image_path: legacyImage,
    closed_image_path: crate?.closed_image_path !== undefined ? crate.closed_image_path : legacyImage,
    open_image_path: crate?.open_image_path !== undefined ? crate.open_image_path : legacyImage,
    pack_closed_image_path: crate?.pack_closed_image_path ?? null,
    pack_open_image_path: crate?.pack_open_image_path ?? null,
  };
}

function numeric(value: string, label: string, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(value);
  if (!value.trim() || !Number.isFinite(n) || n < min || n > max) return `${label} must be between ${min} and ${max}.`;
  return null;
}

function validateDraft(draft: Draft) {
  if (!draft.name.trim()) return 'Add a name for this crate before saving.';
  const cardless = isCardlessCrate(draft.key);
  const cardCountMin = cardless ? 0 : 1;
  for (const [value, label, min, max] of [
    [draft.cost, 'Price', 1, 1_000_000], [draft.card_count, 'Card count', cardCountMin, 20],
    [draft.guaranteed_new_cards, 'Guaranteed new cards', 0, 20],
    [draft.guaranteed_duplicate_cards, 'Guaranteed duplicate cards', 0, 20],
    [draft.food_min, 'Minimum food', 0, 100_000], [draft.food_max, 'Maximum food', 0, 100_000],
    [draft.coins_min, 'Minimum coin bonus', 0, 1_000_000], [draft.coins_max, 'Maximum coin bonus', 0, 1_000_000],
  ] as [string, string, number, number][]) {
    const issue = numeric(value, label, min, max);
    if (issue) return issue;
  }
  for (const [value, label] of [[draft.cost, 'Price'], [draft.card_count, 'Card count'], [draft.guaranteed_new_cards, 'Guaranteed new cards'], [draft.guaranteed_duplicate_cards, 'Guaranteed duplicate cards'], [draft.food_min, 'Minimum food'], [draft.food_max, 'Maximum food'], [draft.coins_min, 'Minimum coin bonus'], [draft.coins_max, 'Maximum coin bonus']]) {
    if (!Number.isInteger(Number(value))) return `${label} must be a whole number.`;
  }
  const count = Number(draft.card_count);
  const guaranteed = Number(draft.guaranteed_new_cards) + Number(draft.guaranteed_duplicate_cards);
  if (guaranteed > count) return 'Guaranteed new and duplicate cards cannot exceed the crate card count.';
  if (cardless && (count !== 0 || guaranteed !== 0)) return `${draft.key === 'variant_pack' ? 'Variant packs' : 'Cosmetic crates'} do not include animal cards.`;
  if (draft.key === 'variant_pack' && (Number(draft.duplicate_chance) !== 0 || Number(draft.bonus_copy_chance) !== 0)) return 'Variant packs do not use card-draw settings.';
  if (Number(draft.food_min) > Number(draft.food_max)) return 'Maximum food must be at least the minimum food.';
  if (Number(draft.coins_min) > Number(draft.coins_max)) return 'Maximum coin bonus must be at least the minimum coin bonus.';
  if (draft.bonus_drops.length > 50) return 'A crate can have up to 50 additional item drops.';
  if (draft.exclusive_card_ids.length > 1000) return 'A crate can include up to 1,000 selected exclusive cards.';
  if (new Set(draft.exclusive_card_ids).size !== draft.exclusive_card_ids.length) return 'Each exclusive card can only be selected once.';
  const bonusKeys = new Set<string>();
  for (const drop of draft.bonus_drops) {
    const key = `${drop.kind}:${drop.key}`;
    if (!drop.kind || !drop.key || !Number.isInteger(drop.quantity) || drop.quantity < 1 || drop.quantity > 1_000_000) return 'Each additional item needs a valid positive whole-number quantity.';
    if (!Number.isInteger(drop.chance_basis_points) || drop.chance_basis_points < 1 || drop.chance_basis_points > 10_000) return 'Each additional item chance must be from 0.01% to 100%.';
    if (bonusKeys.has(key)) return 'Each additional item can only be listed once.';
    bonusKeys.add(key);
  }
  for (const [value, label] of [[draft.duplicate_chance, 'Duplicate draw chance'], [draft.bonus_copy_chance, 'Extra duplicate chance'], [draft.fusion_cell_chance, 'Fusion Cell chance']]) {
    const issue = numeric(value, label, 0, 100);
    if (issue) return issue;
    if (!Number.isInteger(Number(value))) return `${label} must be a whole-number percentage.`;
  }
  if (!draft.natural) {
    const values = draft.weights.map((value) => Number(value));
    if (values.some((value) => !Number.isFinite(value) || value < 0 || value > 100)) return 'Rarity percentages must each be between 0 and 100.';
    if (draft.weights.some((value) => !/^\d+(\.\d{1,2})?$/.test(value))) return 'Rarity percentages can use up to two decimal places.';
    const total = values.reduce((sum, value) => sum + Math.round(value * 100), 0);
    if (total !== 10000) return `Custom rarity weights must total 100.00% (currently ${(total / 100).toFixed(2)}%).`;
  }
  return null;
}

function ArtPreview({ path, label }: { path: string | null; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    setUrl(null);
    setFailed(false);
    if (path) cardImageUrl(`shared:${path}`).then((result) => { if (current) setUrl(result); }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [path]);
  return <div className="bf-crate-art" data-testid={`crate-art-preview-${label.toLowerCase().replaceAll(' ', '-')}`}>
    {url ? <img src={url} alt={`${label} artwork preview`} /> : <div className="bf-crate-art-empty"><Sparkles size={23} /><span>{path ? failed ? 'Preview unavailable' : 'Loading shared art' : 'No shared art selected'}</span></div>}
  </div>;
}

export function AdminCrateEditor({ notify }: { notify: Notify }) {
  const [catalog, setCatalog] = useState<AdminCrateCatalog | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(() => toDraft());
  const [isNew, setIsNew] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [offerLoading, setOfferLoading] = useState(false);
  const [offerError, setOfferError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [freshPaths, setFreshPaths] = useState<ArtMap>(emptyArtMap);
  const [previewUrls, setPreviewUrls] = useState<ArtMap>(emptyArtMap);
  const previewUrlsRef = useRef<ArtMap>(emptyArtMap());
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [rewardSearch, setRewardSearch] = useState('');
  const [exclusiveSearch, setExclusiveSearch] = useState('');
  const [dropSelection, setDropSelection] = useState('');
  const closedFileRef = useRef<HTMLInputElement>(null);
  const openFileRef = useRef<HTMLInputElement>(null);
  const packClosedFileRef = useRef<HTMLInputElement>(null);
  const packOpenFileRef = useRef<HTMLInputElement>(null);
  const offerRequestRef = useRef(0);
  const crateList = catalog?.crates ?? [];
  const selected = crateList.find((crate) => crate.key === selectedKey) ?? null;
  const validationError = useMemo(() => validateDraft(draft), [draft]);
  const customTotal = draft.weights.reduce((sum, value) => sum + (Number.isFinite(Number(value)) ? Math.round(Number(value) * 100) : 0), 0);
  const rewardOptions = useMemo(() => {
    const search = rewardSearch.trim().toLowerCase();
    const options = catalog?.reward_options ?? [];
    return (search ? options.filter((option) => `${option.category} ${option.label} ${option.key}`.toLowerCase().includes(search)) : options).slice(0, 120);
  }, [catalog, rewardSearch]);
  const selectedExclusiveCards = useMemo(() => {
    const selectedIds = new Set(draft.exclusive_card_ids);
    return (catalog?.exclusive_options ?? []).filter((option) => selectedIds.has(option.id));
  }, [catalog, draft.exclusive_card_ids]);
  const unresolvedExclusiveIds = draft.exclusive_card_ids.filter((id) => !(catalog?.exclusive_options ?? []).some((option) => option.id === id));
  const availableExclusiveCards = useMemo(() => {
    const search = exclusiveSearch.trim().toLowerCase();
    const selectedIds = new Set(draft.exclusive_card_ids);
    return (catalog?.exclusive_options ?? [])
      .filter((option) => option.eligible && !selectedIds.has(option.id))
      .filter((option) => !search || `${option.name} ${option.element} ${option.rarity} ${option.power}`.toLowerCase().includes(search))
      .slice(0, 100);
  }, [catalog, draft.exclusive_card_ids, exclusiveSearch]);

  const applyCatalog = (next: AdminCrateCatalog, key?: string | null) => {
    setCatalog(next);
    const nextKey = key === undefined ? selectedKey : key;
    setSelectedKey(nextKey && next.crates.some((crate) => crate.key === nextKey) ? nextKey : next.crates[0]?.key ?? null);
  };

  const load = async () => {
    offerRequestRef.current += 1;
    setOfferLoading(false);
    setOfferError('');
    setLoading(true);
    setLoadError('');
    try {
      const result = await adminCrateCatalog();
      applyCatalog(result);
      if (!selectedKey && result.crates[0]) {
        setSelectedKey(result.crates[0].key);
        setDraft(toDraft(result.crates[0]));
        setIsNew(false);
      }
    } catch (e) {
      setLoadError(errText(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (!selectedKey || !catalog) return;
    const crate = catalog.crates.find((entry) => entry.key === selectedKey);
    if (!crate) return;
    setDraft(toDraft(crate));
    setIsNew(false);
    setError('');
    setFreshPaths(emptyArtMap());
    setPreviewUrls(emptyArtMap());
    setConfirmArchive(false);
    if (crate.offer) {
      offerRequestRef.current += 1;
      setOfferLoading(false);
      setOfferError('');
      return;
    }

    const request = ++offerRequestRef.current;
    setOfferLoading(true);
    setOfferError('');
    void adminCrateOffer(selectedKey).then((offer) => {
      if (request !== offerRequestRef.current) return;
      setCatalog((current) => current ? {
        ...current,
        crates: current.crates.map((entry) => entry.key === selectedKey ? { ...entry, offer } : entry),
      } : current);
    }).catch((e) => {
      if (request === offerRequestRef.current) setOfferError(errText(e));
    }).finally(() => {
      if (request === offerRequestRef.current) setOfferLoading(false);
    });
  }, [selectedKey, catalog]);
  useEffect(() => {
    const previous = previewUrlsRef.current;
    for (const side of ['closed', 'open'] as const) {
      if (previous[side] && previous[side] !== previewUrls[side]) URL.revokeObjectURL(previous[side]!);
    }
    previewUrlsRef.current = previewUrls;
  }, [previewUrls]);
  useEffect(() => () => {
    for (const url of Object.values(previewUrlsRef.current)) if (url) URL.revokeObjectURL(url);
  }, []);

  const setField = <K extends keyof Draft>(field: K, value: Draft[K]) => setDraft((current) => ({ ...current, [field]: value }));
  const startNew = () => {
    offerRequestRef.current += 1;
    setOfferLoading(false);
    setOfferError('');
    for (const path of Object.values(freshPaths)) if (path) void discardFreshUpload(path);
    setFreshPaths(emptyArtMap());
    setPreviewUrls(emptyArtMap());
    setSelectedKey(null);
    setDraft(toDraft());
    setIsNew(true);
    setError('');
    setConfirmArchive(false);
    setDropSelection('');
    setRewardSearch('');
    setExclusiveSearch('');
  };
  const selectCrate = (key: string) => {
    for (const path of Object.values(freshPaths)) if (path) void discardFreshUpload(path);
    setFreshPaths(emptyArtMap());
    setPreviewUrls(emptyArtMap());
    setDropSelection('');
    setRewardSearch('');
    setExclusiveSearch('');
    setSelectedKey(key);
  };

  const chooseArt = async (side: ArtSide, file?: File) => {
    if (!file) return;
    const validation = validateArt(file);
    if (validation) { setError(validation); return; }
    setError('');
    setBusy(true);
    try {
      const path = await uploadSharedArt(file);
      const previousPath = freshPaths[side];
      setFreshPaths((current) => ({ ...current, [side]: path }));
      setField(artField(side), path);
      setPreviewUrls((current) => ({ ...current, [side]: URL.createObjectURL(file) }));
      if (previousPath) await discardFreshUpload(previousPath);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const removeArt = (side: ArtSide) => {
    const path = freshPaths[side];
    if (path) void discardFreshUpload(path);
    setFreshPaths((current) => ({ ...current, [side]: null }));
    setPreviewUrls((current) => ({ ...current, [side]: null }));
    setField(artField(side), null);
  };

  const save = async () => {
    const issue = validateDraft(draft);
    if (issue) { setError(issue); return; }
    if (selected?.fusion_only && draft.exclusive_card_ids.length) {
      setError('Fusion-only crates cannot include exclusive animal cards. Remove the selected cards before saving.');
      return;
    }
    setBusy(true);
    setError('');
    const basisPoints = isCardlessCrate(draft.key) || draft.natural ? null : draft.weights.map((value) => Math.round(Number(value) * 100));
    const payload: AdminCrateSave = {
      key: draft.key, name: draft.name.trim(), cost: Number(draft.cost),
      element: draft.element === 'all' ? null : draft.element,
      rarity_weights: basisPoints,
      card_count: Number(draft.card_count),
      guaranteed_new_cards: Number(draft.guaranteed_new_cards),
      guaranteed_duplicate_cards: Number(draft.guaranteed_duplicate_cards),
      duplicate_chance: Number(draft.duplicate_chance),
      bonus_copy_chance: Number(draft.bonus_copy_chance),
      food_min: Number(draft.food_min), food_max: Number(draft.food_max),
      fusion_cell_chance: Number(draft.fusion_cell_chance),
      coins_min: Number(draft.coins_min), coins_max: Number(draft.coins_max),
      bonus_drops: draft.bonus_drops,
      exclusive_card_ids: draft.exclusive_card_ids,
      image_path: draft.closed_image_path,
      closed_image_path: draft.closed_image_path,
      open_image_path: draft.open_image_path,
      pack_closed_image_path: draft.pack_closed_image_path,
      pack_open_image_path: draft.pack_open_image_path,
      enabled: selected?.enabled ?? true,
    };
    let saveCommitted = false;
    try {
      const receipt = await adminSaveCrate(payload);
      saveCommitted = true;
      if (receipt.saved_key !== payload.key || !receipt.crate) {
        setFreshPaths(emptyArtMap());
        setPreviewUrls(emptyArtMap());
        setIsNew(false);
        setSelectedKey(payload.key);
        notify(`${payload.name} was saved. Refreshing the crate catalog to confirm its details.`, 'success');
        setError('The save completed, but its confirmation was incomplete. The catalog is being refreshed.');
        void adminCrateCatalog().then((result) => {
          setCatalog(result);
          setSelectedKey((current) => current === null ? null : result.crates.some((crate) => crate.key === current) ? current : payload.key);
          setError('');
        }).catch((refreshError) => {
          setError(`Saved successfully, but the catalog could not refresh: ${errText(refreshError)}`);
        });
        return;
      }

      const currentCrate = catalog?.crates.find((crate) => crate.key === payload.key);
      const optimisticOffer = currentCrate?.offer
        ? {
            ...currentCrate.offer,
            key: payload.key,
            name: payload.name,
            cost: payload.cost,
            card_count: payload.card_count,
            element: payload.element,
          }
        : {
            key: payload.key,
            name: payload.name,
            cost: payload.cost,
            card_count: payload.card_count,
            catalog_size: 0,
            element: payload.element,
            available: false,
            unavailable_reason: 'Checking crate availability…',
            reward_only: payload.card_count === 0,
          };
      const optimisticCrate: AdminCrate = { ...receipt.crate, offer: optimisticOffer };
      setCatalog((current) => current ? {
        ...current,
        crates: current.crates.some((crate) => crate.key === payload.key)
          ? current.crates.map((crate) => crate.key === payload.key ? optimisticCrate : crate)
          : [...current.crates, optimisticCrate],
      } : current);
      setSelectedKey(payload.key);
      setIsNew(false);
      setFreshPaths(emptyArtMap());
      setPreviewUrls(emptyArtMap());
      notify(`${payload.name} saved to the shared crate catalog.`, 'success');
      void adminCrateCatalog().then((result) => {
        setCatalog(result);
        setSelectedKey((current) => current === null ? null : result.crates.some((crate) => crate.key === current) ? current : payload.key);
      }).catch((refreshError) => {
        setError(`Saved successfully, but the catalog could not refresh: ${errText(refreshError)}`);
      });
    } catch (e) {
      if (saveCommitted) {
        setError(`The crate was saved, but its confirmation could not be processed: ${errText(e)}`);
        void adminCrateCatalog().then((result) => {
          setCatalog(result);
          setSelectedKey((current) => current === null ? null : result.crates.some((crate) => crate.key === current) ? current : payload.key);
          setError('');
        }).catch((refreshError) => {
          setError(`Saved successfully, but the catalog could not refresh: ${errText(refreshError)}`);
        });
      } else {
        // A lost response does not prove the uploaded images were not committed.
        // Keep their paths and previews available for retry; never delete them here.
        setFreshPaths(emptyArtMap());
        setError(errText(e));
      }
    } finally {
      setBusy(false);
    }
  };

  const archive = async (enabled: boolean) => {
    if (!selected || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await adminArchiveCrate(selected.key, enabled);
      await Promise.all(Object.values(freshPaths).filter((path): path is string => Boolean(path)).map(discardFreshUpload));
      setFreshPaths(emptyArtMap());
      setPreviewUrls(emptyArtMap());
      setCatalog((current) => current ? {
        ...current,
        crates: current.crates.map((crate) => crate.key === result.key
          ? { ...crate, enabled: result.enabled, offer: undefined }
          : crate),
      } : current);
      setConfirmArchive(false);
      notify(enabled ? `${selected.name} is active in the catalog.` : `${selected.name} was archived. Its history and grants remain intact.`, 'success');
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const changeRarity = (index: number, value: string) => setDraft((current) => ({ ...current, weights: current.weights.map((entry, i) => i === index ? value : entry) }));
  const addBonusDrop = () => {
    const separator = dropSelection.indexOf('|');
    if (separator < 1) return;
    const kind = dropSelection.slice(0, separator);
    const key = dropSelection.slice(separator + 1);
    if (draft.bonus_drops.some((drop) => drop.kind === kind && drop.key === key)) return;
    const option = catalog?.reward_options.find((entry) => entry.kind === kind && entry.key === key);
    if (!option) return;
    setField('bonus_drops', [...draft.bonus_drops, { kind, key, label: option.label, quantity: 1, chance_basis_points: 500 }]);
    setDropSelection('');
  };
  const updateBonusDrop = (index: number, patch: Partial<AdminCrateBonusDrop>) => setField('bonus_drops', draft.bonus_drops.map((drop, i) => i === index ? { ...drop, ...patch } : drop));
  const editingSaved = !isNew && selected;
  const artFileRefs = {
    closed: closedFileRef,
    open: openFileRef,
    pack_closed: packClosedFileRef,
    pack_open: packOpenFileRef,
  };
  const artTitles: Record<ArtSide, string> = {
    closed: 'Closed crate',
    open: 'Opened crate',
    pack_closed: 'Sealed booster pack',
    pack_open: 'Opened booster pack',
  };
  const renderArtSlots = (sides: ArtSide[], gridClass = '') => <div className={`bf-crate-art-grid ${gridClass}`.trim()}>
    {sides.map((side) => {
      const title = artTitles[side];
      const path = draft[artField(side)];
      const preview = previewUrls[side];
      return <div className="bf-crate-art-slot" key={side}>
        <strong>{title}</strong>
        <div className="bf-crate-art-stage">{preview
          ? <div className="bf-crate-art"><img src={preview} alt={`${title} artwork preview`} /></div>
          : <ArtPreview path={path} label={title} />}</div>
        <div className="bf-crate-art-actions">
          <button type="button" className="bf-crate-secondary" onClick={() => artFileRefs[side].current?.click()} disabled={busy} data-testid={`button-crate-upload-${side}-art`}><Upload size={15} />{path ? 'Replace image' : 'Upload image'}</button>
          {path && <button type="button" className="bf-crate-icon-button" onClick={() => removeArt(side)} disabled={busy} aria-label={`Remove ${title.toLowerCase()} art`} title="Remove image" data-testid={`button-crate-remove-${side}-art`}><X size={15} /></button>}
          <input ref={artFileRefs[side]} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => { void chooseArt(side, event.target.files?.[0]); event.target.value = ''; }} data-testid={`input-crate-${side}-art-file`} />
        </div>
      </div>;
    })}
  </div>;

  return <section className="bf-crate-editor" aria-label="Crate catalog settings">
    <header className="bf-crate-heading">
      <div>
        <div className="bf-crate-kicker">Beast Fusion / Global offerings</div>
        <h2>Crate catalog</h2>
        <p>Set the shared price, card draw, and bonus rewards for every explorer.</p>
      </div>
      <button type="button" className="bf-crate-primary" onClick={startNew} disabled={busy} data-testid="button-crate-new"><Plus size={16} />New crate</button>
    </header>

    <div className="bf-crate-notice">
      <Sparkles size={17} />
      <p><strong>Mythic+ cards are reward-only.</strong> Mythic and Legendary cards cannot be bought directly; they may appear only through eligible reward systems. Crate IDs are permanent. Disabling a crate archives it rather than deleting it, preserving player grants and history.</p>
    </div>

    {loading ? <div className="bf-crate-layout" aria-label="Loading crate catalog">
      <aside className="bf-crate-list">{[0, 1, 2].map((item) => <div className="bf-crate-skeleton" key={item} />)}</aside>
      <div className="bf-crate-form-skeleton"><div /><div /><div /><div /></div>
    </div> : loadError ? <div className="bf-crate-error" role="alert"><strong>Could not load crate settings</strong><span>{loadError}</span><button type="button" className="bf-crate-secondary" onClick={() => void load()} data-testid="button-crate-retry"><RotateCcw size={15} />Retry</button></div> : <div className="bf-crate-layout">
      <aside className="bf-crate-list" aria-label="Crates">
        <div className="bf-crate-list-head"><span>Offerings</span><span>{crateList.length}</span></div>
        {!crateList.length && <div className="bf-crate-list-empty">No crates yet. Create the first shared offering.</div>}
        {crateList.map((crate) => <button type="button" key={crate.key} className={`bf-crate-row ${selectedKey === crate.key ? 'is-selected' : ''}`} disabled={busy} onClick={() => selectCrate(crate.key)} data-testid={`button-crate-select-${crate.key}`}>
          <span className="bf-crate-row-mark"><Coins size={16} /></span>
          <span className="bf-crate-row-copy"><strong>{crate.name}</strong><small>{crate.offer ? `${crate.offer.cost.toLocaleString()} coins` : crate.fixed_cost !== null ? `${crate.fixed_cost.toLocaleString()} coins` : 'Price loads on selection'} · {crate.key === 'cosmetic' ? '1 random cosmetic' : crate.key === 'variant_pack' ? '1 random variant' : `${crate.card_count} cards`}</small></span>
          <span className={`bf-crate-dot ${!crate.enabled ? 'is-archived' : !crate.offer ? 'is-checking' : crate.offer.available && !crate.offer.reward_only ? 'is-live' : 'is-unavailable'}`} aria-label={!crate.enabled ? 'Archived' : !crate.offer ? 'Availability loads on selection' : crate.offer.reward_only ? 'Reward only' : crate.offer.available ? 'Available' : 'Unavailable'} />
          <ChevronRight className="bf-crate-chevron" size={15} />
        </button>)}
        <div className="bf-crate-list-foot">Select a crate to load its current price and availability. Eligibility depends on catalog coverage.</div>
      </aside>

      <main className="bf-crate-editor-card">
        <div className="bf-crate-editor-top">
          <div>
            <div className="bf-crate-kicker">{isNew ? 'Create offering' : `Permanent ID · ${draft.key}`}</div>
            <h3>{isNew ? 'New crate' : (selected?.name ?? draft.name)}</h3>
          </div>
          {!isNew && selected && <span className={`bf-crate-status ${!selected.enabled ? 'archived' : !selected.offer ? 'checking' : selected.offer.available && !selected.offer.reward_only ? 'available' : 'unavailable'}`}>
            <i />{!selected.enabled ? 'Archived' : !selected.offer ? offerError ? 'Availability check failed' : 'Checking availability…' : selected.offer.reward_only ? 'Reward-only grant' : selected.offer.available ? 'Available to buy' : 'Not currently eligible'}
          </span>}
        </div>
        {!isNew && selected && offerError && <div className="bf-crate-error" role="alert">
          <strong>Could not check crate availability</strong>
          <span>{offerError}</span>
          <button type="button" className="bf-crate-secondary" onClick={() => {
            setOfferError('');
            setCatalog((current) => current ? {
              ...current,
              crates: current.crates.map((crate) => crate.key === selected.key ? { ...crate, offer: undefined } : crate),
            } : current);
          }} data-testid="button-crate-offer-retry"><RotateCcw size={15} />Retry</button>
        </div>}
        {!isNew && selected && (!selected.enabled || (selected.offer && (!selected.offer.available || selected.offer.reward_only))) && <div className={`bf-crate-eligibility ${selected.enabled ? 'is-warning' : ''}`} data-testid="status-crate-eligibility">
          <strong>{!selected.enabled ? 'Archived offering' : selected.offer?.reward_only ? 'Reward-only crate' : 'Currently unavailable'}</strong>
          <span>{!selected.enabled ? 'Players cannot buy this crate. Existing grants and opening history remain intact.' : selected.offer?.reward_only ? 'This offering is granted through rewards and cannot be bought directly for coins.' : selected.offer?.unavailable_reason || 'The catalog does not currently meet this crate’s eligibility requirements.'}</span>
        </div>}

        <fieldset className="bf-crate-form-grid" disabled={busy || (!isNew && (!selected?.offer || offerLoading))} aria-busy={offerLoading}>
          <div className="bf-crate-main-fields">
            <section className="bf-crate-section">
              <div className="bf-crate-section-title"><span>01</span><div><h4>Offering basics</h4><p>Name, earned-coin price, and draw scope</p></div></div>
              <label className="bf-crate-field"><span>Crate name</span><input value={draft.name} onChange={(event) => setField('name', event.target.value)} maxLength={60} placeholder="e.g. Tidepool Cache" data-testid="input-crate-name" /></label>
              <div className="bf-crate-two">
                <label className="bf-crate-field"><span>Price in earned coins</span><div className="bf-crate-input-icon"><Coins size={15} /><input type="number" min="1" max="1000000" step="1" inputMode="numeric" value={draft.cost} onChange={(event) => setField('cost', event.target.value)} data-testid="input-crate-cost" /></div></label>
                <label className="bf-crate-field"><span>Element focus</span><select value={draft.element} onChange={(event) => setField('element', event.target.value as ElementType | 'all')} disabled={isCardlessCrate(draft.key)} data-testid="select-crate-element"><option value="all">All elements</option><option value="Air">Air</option><option value="Water">Water</option><option value="Earth">Earth</option></select></label>
              </div>
              {isNew && <p className="bf-crate-id-note">ID will be generated once and stays permanent: <code>{draft.key}</code></p>}
            </section>

            <section className="bf-crate-section">
              <div className="bf-crate-section-title"><span>02</span><div><h4>{draft.key === 'cosmetic' ? 'Cosmetic reward' : draft.key === 'variant_pack' ? 'Variant reward' : 'Card draw'}</h4><p>{draft.key === 'cosmetic' ? 'One random non-exclusive cosmetic is guaranteed; animal cards are not included.' : draft.key === 'variant_pack' ? 'One random non-exclusive variant is guaranteed; animal cards are not included.' : 'Guaranteed cards are drawn before the remaining chance applies'}</p></div></div>
              <div className="bf-crate-two">
                <label className="bf-crate-field"><span>Total cards in crate</span><input type="number" min={isCardlessCrate(draft.key) ? 0 : 1} max={isCardlessCrate(draft.key) ? 0 : 20} step="1" value={draft.card_count} onChange={(event) => setField('card_count', event.target.value)} disabled={busy || isCardlessCrate(draft.key)} data-testid="input-crate-card-count" /></label>
                <label className="bf-crate-field"><span>Guaranteed new cards</span><input type="number" min="0" max={isCardlessCrate(draft.key) ? 0 : undefined} step="1" value={draft.guaranteed_new_cards} onChange={(event) => setField('guaranteed_new_cards', event.target.value)} disabled={busy || isCardlessCrate(draft.key)} data-testid="input-crate-guaranteed-new" /></label>
                <label className="bf-crate-field"><span>Guaranteed duplicate cards</span><input type="number" min="0" max={isCardlessCrate(draft.key) ? 0 : undefined} step="1" value={draft.guaranteed_duplicate_cards} onChange={(event) => setField('guaranteed_duplicate_cards', event.target.value)} disabled={busy || isCardlessCrate(draft.key)} data-testid="input-crate-guaranteed-duplicate" /></label>
                <label className="bf-crate-field"><span>Remaining draws: duplicate chance</span><div className="bf-crate-input-suffix"><input type="number" min="0" max="100" step="1" value={draft.duplicate_chance} onChange={(event) => setField('duplicate_chance', event.target.value)} disabled={busy || isCardlessCrate(draft.key)} data-testid="input-crate-duplicate-chance" /><em>%</em></div></label>
              </div>
              <div className="bf-crate-exclusive-picker" hidden={isCardlessCrate(draft.key)} data-testid="crate-exclusive-picker">
                <div className="bf-crate-exclusive-heading">
                  <strong>Exclusive reward-only cards</strong>
                  <span>{draft.exclusive_card_ids.length} selected</span>
                </div>
                <p className="bf-crate-help">Selected animals join this crate’s normal card pool and follow its element and rarity settings. They are eligible draws, not guaranteed rewards.</p>
                {selectedExclusiveCards.length > 0 && <div className="bf-crate-exclusive-selected" aria-label="Selected exclusive cards">
                  {selectedExclusiveCards.map((option: AdminCrateExclusiveOption) => <div className="bf-crate-exclusive-selected-row" key={option.id}>
                    <span><strong>{option.name}</strong><small>{option.element} · {option.rarity} · Power {option.power}{!option.eligible ? ` · ${option.retired ? 'Retired' : option.exclusive ? 'Currently unavailable' : 'No longer exclusive'}` : ''}</small></span>
                    <button type="button" className="bf-crate-icon-button" aria-label={`Remove ${option.name}`} onClick={() => setField('exclusive_card_ids', draft.exclusive_card_ids.filter((id) => id !== option.id))} disabled={busy} data-testid={`button-crate-exclusive-remove-${option.id}`}><X size={14} /></button>
                  </div>)}
                </div>}
                {unresolvedExclusiveIds.map((id) => <div className="bf-crate-exclusive-selected-row" key={id}>
                  <span><strong>Unavailable card</strong><small>Saved card ID · {id}</small></span>
                  <button type="button" className="bf-crate-icon-button" aria-label={`Remove unavailable card ${id}`} onClick={() => setField('exclusive_card_ids', draft.exclusive_card_ids.filter((entry) => entry !== id))} disabled={busy}><X size={14} /></button>
                </div>)}
                {selected?.fusion_only
                  ? <div className="bf-crate-exclusive-empty">Fusion-only crates draw fusion rewards instead of animal cards.</div>
                  : <>
                    <label className="bf-crate-field">
                      <span>Search eligible exclusive cards</span>
                      <input type="search" value={exclusiveSearch} onChange={(event) => setExclusiveSearch(event.target.value)} placeholder="Name, element, rarity…" data-testid="input-crate-exclusive-search" />
                    </label>
                    {availableExclusiveCards.length > 0 ? <div className="bf-crate-exclusive-options" role="group" aria-label="Available exclusive cards">
                      {availableExclusiveCards.map((option) => <label className="bf-crate-exclusive-option" key={option.id}>
                        <input type="checkbox" checked={false} onChange={() => setField('exclusive_card_ids', [...draft.exclusive_card_ids, option.id])} disabled={busy} data-testid={`checkbox-crate-exclusive-${option.id}`} />
                        <span><strong>{option.name}</strong><small>{option.element} · {option.rarity} · Power {option.power}</small></span>
                      </label>)}
                    </div> : catalog?.exclusive_options?.some((option) => option.eligible && !draft.exclusive_card_ids.includes(option.id))
                      ? <div className="bf-crate-exclusive-empty">No eligible exclusive cards match this search.</div>
                      : <div className="bf-crate-exclusive-empty">No active exclusive cards are available. Mark an animal as “Exclusive reward-only” in the animal catalog to select it here.</div>}
                    {(catalog?.exclusive_options?.filter((option) => option.eligible && !draft.exclusive_card_ids.includes(option.id)).length ?? 0) > 100 && <p className="bf-crate-help">Showing up to 100 matches. Narrow the search to find more.</p>}
                  </>}
              </div>
              {!isCardlessCrate(draft.key) && <>
                <div className="bf-crate-inline-note">{Math.max(0, (Number(draft.card_count) || 0) - (Number(draft.guaranteed_new_cards) || 0) - (Number(draft.guaranteed_duplicate_cards) || 0))} draw(s) remain chance-based. Those draws use this duplicate chance; otherwise they are new cards.</div>
                <label className="bf-crate-field bf-crate-field-short"><span>Extra duplicate copy chance</span><div className="bf-crate-input-suffix"><input type="number" min="0" max="100" step="1" value={draft.bonus_copy_chance} onChange={(event) => setField('bonus_copy_chance', event.target.value)} disabled={busy} data-testid="input-crate-bonus-copy-chance" /><em>%</em></div></label>
              </>}
            </section>

            <section className="bf-crate-section" hidden={isCardlessCrate(draft.key)}>
              <div className="bf-crate-section-title"><span>03</span><div><h4>Card rarity</h4><p>Choose the natural catalog mix or define exact draw weights</p></div></div>
              <div className="bf-crate-radio-row" role="radiogroup" aria-label="Rarity weighting">
                <button type="button" aria-pressed={draft.natural} className={draft.natural ? 'active' : ''} onClick={() => setField('natural', true)} data-testid="button-crate-rarity-natural"><span className="bf-crate-radio-mark" />Natural catalog mix</button>
                <button type="button" aria-pressed={!draft.natural} className={!draft.natural ? 'active' : ''} onClick={() => setField('natural', false)} data-testid="button-crate-rarity-custom"><span className="bf-crate-radio-mark" />Custom weights</button>
              </div>
              {draft.natural ? <p className="bf-crate-help">The rarity mix follows currently eligible catalog cards. Legendary and Mythic remain reward-only, never directly purchasable.</p> : <div className="bf-crate-rarity-wrap">
                <div className="bf-crate-rarity-grid">{RARITIES.map((rarity, index) => <label className={`bf-crate-rarity bf-rarity-${RARITY_KEYS[index]}`} key={rarity}>
                  <span><i />{rarity}</span><div className="bf-crate-input-suffix"><input type="number" min="0" max="100" step="0.01" value={draft.weights[index]} onChange={(event) => changeRarity(index, event.target.value)} data-testid={`input-crate-rarity-${RARITY_KEYS[index]}`} /><em>%</em></div>
                </label>)}</div>
                <div className={`bf-crate-weight-total ${customTotal !== 10000 ? 'is-invalid' : ''}`} data-testid="text-crate-rarity-total"><span>Total weights</span><strong>{(customTotal / 100).toFixed(2)}%</strong></div>
                <p className="bf-crate-help">Custom values use two decimal places and must total exactly 100.00%. Legendary is included for stored six-tier weights; five-tier legacy weights are read with Legendary at 0%.</p>
              </div>}
            </section>

            <section className="bf-crate-section">
              <div className="bf-crate-section-title"><span>04</span><div><h4>Bonus rewards</h4><p>Guaranteed ranges and independent reward chances</p></div></div>
              <div className="bf-crate-two">
                <label className="bf-crate-field"><span>Food minimum</span><input type="number" min="0" step="1" value={draft.food_min} onChange={(event) => setField('food_min', event.target.value)} data-testid="input-crate-food-min" /></label>
                <label className="bf-crate-field"><span>Food maximum</span><input type="number" min="0" step="1" value={draft.food_max} onChange={(event) => setField('food_max', event.target.value)} data-testid="input-crate-food-max" /></label>
                <label className="bf-crate-field"><span>Fusion Cell chance</span><div className="bf-crate-input-suffix"><input type="number" min="0" max="100" step="1" value={draft.fusion_cell_chance} onChange={(event) => setField('fusion_cell_chance', event.target.value)} data-testid="input-crate-fusion-cell-chance" /><em>%</em></div></label>
                <span className="bf-crate-field-caption">Chance is rolled independently per crate.</span>
                <label className="bf-crate-field"><span>Coin bonus minimum</span><input type="number" min="0" step="1" value={draft.coins_min} onChange={(event) => setField('coins_min', event.target.value)} data-testid="input-crate-coins-min" /></label>
                <label className="bf-crate-field"><span>Coin bonus maximum</span><input type="number" min="0" step="1" value={draft.coins_max} onChange={(event) => setField('coins_max', event.target.value)} data-testid="input-crate-coins-max" /></label>
              </div>
            </section>

            <section className="bf-crate-section">
              <div className="bf-crate-section-title"><span>05</span><div><h4>Additional item drops</h4><p>Independent chance for each selected item</p></div></div>
              <p className="bf-crate-help">Each item rolls separately on every opening. Chances do not need to total 100%, and multiple bonus items can drop alongside the normal card draws and other crate rewards.</p>
              <label className="bf-crate-field">
                <span>Search all reward items</span>
                <input type="search" value={rewardSearch} onChange={(event) => setRewardSearch(event.target.value)} placeholder="Cards, cosmetics, resources…" data-testid="input-crate-reward-search" />
              </label>
              <p className="bf-crate-help">Search by item name or category; up to 120 matches are shown at once.</p>
              <div className="bf-crate-drop-adder">
                <select value={dropSelection} onChange={(event) => setDropSelection(event.target.value)} aria-label="Choose a bonus reward item" data-testid="select-crate-bonus-item">
                  <option value="">Choose an available item</option>
                  {rewardOptions.map((option) => <option key={`${option.kind}:${option.key}`} value={`${option.kind}|${option.key}`}>{option.category} · {option.label}</option>)}
                </select>
                <button type="button" className="bf-crate-secondary" onClick={addBonusDrop} disabled={!dropSelection || draft.bonus_drops.some((drop) => `${drop.kind}|${drop.key}` === dropSelection) || busy} data-testid="button-crate-add-bonus-item"><Plus size={15} />Add item</button>
              </div>
              {!draft.bonus_drops.length ? <div className="bf-crate-inline-note">No additional item drops configured.</div> : <div className="bf-crate-drop-list">
                {draft.bonus_drops.map((drop, index) => {
                  const option = catalog?.reward_options.find((entry) => entry.kind === drop.kind && entry.key === drop.key);
                  return <div className="bf-crate-drop-row" key={`${drop.kind}:${drop.key}`}>
                    <div className="bf-crate-drop-name"><strong>{option?.label ?? drop.label}</strong><small>{option?.category ?? drop.kind}</small></div>
                    <label><span>Chance %</span><input type="number" min="0.01" max="100" step="0.01" value={(drop.chance_basis_points / 100).toFixed(2)} onChange={(event) => updateBonusDrop(index, { chance_basis_points: Math.round(Number(event.target.value) * 100) || 0 })} data-testid={`input-crate-bonus-chance-${index}`} /></label>
                    <label><span>Quantity</span><input type="number" min="1" max="1000000" step="1" value={drop.quantity} onChange={(event) => updateBonusDrop(index, { quantity: Number(event.target.value) || 0 })} data-testid={`input-crate-bonus-quantity-${index}`} /></label>
                    <button type="button" className="bf-crate-icon-button" aria-label={`Remove ${option?.label ?? drop.label}`} onClick={() => setField('bonus_drops', draft.bonus_drops.filter((_, i) => i !== index))} disabled={busy}><X size={15} /></button>
                  </div>;
                })}
              </div>}
            </section>
          </div>

          <aside className="bf-crate-aside">
            <section className="bf-crate-section bf-crate-art-section">
              <div className="bf-crate-section-title"><span>06</span><div><h4>Crate artwork</h4><p>Set separate closed and opened images</p></div></div>
              {renderArtSlots(['closed', 'open'])}
              <p className="bf-crate-help">PNG, JPEG, or WebP up to 8 MB each. Replacing or removing an image never deletes artwork already in use elsewhere.</p>
            </section>

            <section className="bf-crate-section bf-crate-art-section">
              <div className="bf-crate-section-title"><span>07</span><div><h4>Booster pack artwork</h4><p>Shown in pack-opening mode for this crate</p></div></div>
              {renderArtSlots(['pack_closed', 'pack_open'], 'bf-crate-pack-art-grid')}
              <p className="bf-crate-help">Upload a sealed and opened pack image. Missing images use the standard Beast Fusion pack artwork.</p>
            </section>

            <section className="bf-crate-summary">
              <div className="bf-crate-summary-top"><span>OFFER PREVIEW</span><Sparkles size={16} /></div>
              <strong>{draft.name.trim() || 'Unnamed crate'}</strong>
              <div className="bf-crate-summary-line"><span>Price</span><b><Coins size={14} />{Number(draft.cost || 0).toLocaleString()} coins</b></div>
              <div className="bf-crate-summary-line"><span>{draft.key === 'variant_pack' ? 'Variant' : 'Cards'}</span><b>{draft.key === 'variant_pack' ? '1 random non-exclusive' : `${draft.card_count || '0'} per opening`}</b></div>
              <div className="bf-crate-summary-line"><span>Focus</span><b>{draft.element === 'all' ? 'All elements' : draft.element}</b></div>
              <div className="bf-crate-summary-line"><span>New / duplicate guarantee</span><b>{draft.guaranteed_new_cards} / {draft.guaranteed_duplicate_cards}</b></div>
            </section>
          </aside>
        </fieldset>

        {(error || validationError) && <div className="bf-crate-form-error" role="alert" data-testid="error-crate-validation">{error || validationError}</div>}
        {confirmArchive && selected && <div className="bf-crate-confirm" role="alertdialog" aria-label="Archive crate confirmation">
          <div><strong>Archive {selected.name}?</strong><span>This crate will no longer be purchasable. Its ID, player grants, and opening history stay intact.</span></div>
          <button type="button" className="bf-crate-danger" disabled={busy} onClick={() => void archive(false)} data-testid="button-crate-confirm-archive">{busy ? 'Archiving…' : 'Archive crate'}</button>
          <button type="button" className="bf-crate-icon-button" onClick={() => setConfirmArchive(false)} disabled={busy} aria-label="Cancel archive" data-testid="button-crate-cancel-archive"><X size={15} /></button>
        </div>}
        <footer className="bf-crate-footer">
          <div>{editingSaved && selected && <span className="bf-crate-keyline">ID cannot be changed after creation</span>}</div>
          <div className="bf-crate-footer-actions">
            {editingSaved && selected && selected.enabled && <button type="button" className="bf-crate-secondary" disabled={busy} onClick={() => setConfirmArchive(true)} data-testid="button-crate-archive"><Archive size={15} />Disable &amp; archive</button>}
            {editingSaved && selected && !selected.enabled && <button type="button" className="bf-crate-secondary" disabled={busy} onClick={() => void archive(true)} data-testid="button-crate-enable"><Check size={15} />Enable crate</button>}
            <button type="button" className="bf-crate-primary" disabled={busy || !!validationError || (!isNew && (!selected?.offer || offerLoading))} onClick={() => void save()} data-testid="button-crate-save">{busy ? <LoaderCircle size={15} className="bf-crate-spin" /> : <Save size={15} />}{busy ? 'Saving…' : isNew ? 'Create crate' : !selected?.offer ? offerError ? 'Availability unavailable' : 'Checking crate…' : 'Save changes'}</button>
          </div>
        </footer>
      </main>
    </div>}
  </section>;
}
