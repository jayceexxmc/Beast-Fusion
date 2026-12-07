import { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { cardImageUrl, SHARED_ART_PREFIX, type ElementType, type Rarity } from '@/lib/beast-db';
import {
  adminFakimalCatalog, adminFakimalCreate, adminFakimalUpdate,
  discardFreshUpload, uploadFakimalArt, validateFakimalArt, type AdminFakimal,
} from '@/lib/admin-db';
import { ElementPills, RarityBadge } from '@/components/card-traits';
import { QuickArtDialog } from '@/components/admin-quick-art';
import { ALL_COMPLEX_ABILITIES, ALL_COMPLEX_ABILITIES_ALPHABETICAL, FAKIMAL_ABILITIES, type ComplexCardAbilityId } from '@/lib/complex-mode/rules';
import './admin-fakimal-catalog.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
type AbilitySet = 'all' | 'regular' | 'fakimal';
const isFakimalAbility = (id: string) => FAKIMAL_ABILITIES.some((ability) => ability.id === id);
const abilityMatchesSet = (id: string, set: AbilitySet) => set === 'all' || (set === 'fakimal' ? isFakimalAbility(id) : !isFakimalAbility(id));
const ELEMENTS: ElementType[] = ['Air', 'Water', 'Earth'];
const RARITIES: { value: Rarity; label: string }[] = [
  { value: 'common', label: 'Common' },
  { value: 'uncommon', label: 'Uncommon' },
  { value: 'rare', label: 'Rare' },
  { value: 'epic', label: 'Epic' },
  { value: 'legendary', label: 'Legendary' },
  { value: 'mythical', label: 'Mythical' },
  { value: 'one_of_one', label: '1/1' },
];
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const ABILITY_COUNT_PAGE_SIZE = 100;

async function loadFakimalAbilityCounts() {
  const firstPage = await adminFakimalCatalog('', 0, ABILITY_COUNT_PAGE_SIZE);
  const entries = [...(firstPage.entries ?? [])];
  const pageCount = Math.ceil((firstPage.total ?? 0) / ABILITY_COUNT_PAGE_SIZE);
  for (let firstPageInBatch = 1; firstPageInBatch < pageCount; firstPageInBatch += 5) {
    const batchPages = Array.from(
      { length: Math.min(5, pageCount - firstPageInBatch) },
      (_, index) => firstPageInBatch + index,
    );
    const results = await Promise.all(batchPages.map((page) =>
      adminFakimalCatalog('', page, ABILITY_COUNT_PAGE_SIZE),
    ));
    for (const result of results) entries.push(...(result.entries ?? []));
  }

  return entries.reduce<Record<string, number>>((counts, entry) => {
    counts[entry.complex_ability_id] = (counts[entry.complex_ability_id] ?? 0) + 1;
    return counts;
  }, {});
}

export function AdminFakimalCatalogTab({ notify, onChanged }: { notify: Notify; onChanged: () => void }) {
  const [rows, setRows] = useState<AdminFakimal[] | null>(null);
  const [total, setTotal] = useState(0);
  const [usedAbilityIds, setUsedAbilityIds] = useState<string[]>([]);
  const [abilityCounts, setAbilityCounts] = useState<Record<string, number> | null>(null);
  const [abilityCountError, setAbilityCountError] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [name, setName] = useState('');
  const [element, setElement] = useState<ElementType>('Earth');
  const [secondaryElement, setSecondaryElement] = useState<ElementType | ''>('');
  const [tertiaryElement, setTertiaryElement] = useState<ElementType | ''>('');
  const [power, setPower] = useState(1);
  const [rarity, setRarity] = useState<Rarity>('common');
  const [abilitySet, setAbilitySet] = useState<AbilitySet>('all');
  const [complexAbilityId, setComplexAbilityId] = useState<ComplexCardAbilityId | ''>('');
  const [createStillFile, setCreateStillFile] = useState<File | null>(null);
  const [createAnimatedFile, setCreateAnimatedFile] = useState<File | null>(null);
  const [createCropFile, setCreateCropFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(crypto.randomUUID());
  const createStillInputRef = useRef<HTMLInputElement>(null);
  const createAnimatedInputRef = useRef<HTMLInputElement>(null);
  const pageSize = 20;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const getCreateAbilities = (set: AbilitySet, nextRarity: Rarity) => ALL_COMPLEX_ABILITIES_ALPHABETICAL
    .filter((ability) => abilityMatchesSet(ability.id, set)
      && (nextRarity !== 'one_of_one' || !usedAbilityIds.includes(ability.id)));
  const availableCreateAbilities = getCreateAbilities(abilitySet, rarity);

  const refreshAbilityCounts = useCallback(async () => {
    setAbilityCountError('');
    try {
      setAbilityCounts(await loadFakimalAbilityCounts());
    } catch (cause) {
      setAbilityCountError(`Ability counts could not be loaded: ${message(cause)}`);
    }
  }, []);

  const load = useCallback(async () => {
    setError('');
    try {
      const result = await adminFakimalCatalog(search, page, pageSize);
      setRows(result.entries ?? []);
      setTotal(result.total ?? 0);
      setUsedAbilityIds(result.used_ability_ids ?? []);
    } catch (cause) {
      setError(message(cause));
      setRows((current) => current ?? []);
    }
  }, [search, page]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void refreshAbilityCounts(); }, [refreshAbilityCounts]);
  const reloadCatalogAndCounts = useCallback(async (refreshCounts = true) => {
    await load();
    if (refreshCounts) await refreshAbilityCounts();
  }, [load, refreshAbilityCounts]);
  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(query.trim()); setPage(0); }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (creating || name.trim().length < 2 || !complexAbilityId) return;
    setCreating(true);
    setError('');
    let created: AdminFakimal | null = null;
    let artworkAttached = false;
    try {
      created = await adminFakimalCreate({
        name: name.trim(), element, secondary_element: secondaryElement || null, tertiary_element: tertiaryElement || null,
        power, rarity, complex_ability_id: complexAbilityId, request_id: requestId.current,
      });
      requestId.current = crypto.randomUUID();
      let stillPath: string | undefined;
      let animatedPath: string | undefined;
      if (createStillFile) {
        stillPath = await uploadFakimalArt(createStillFile);
        try {
          await adminFakimalUpdate({ id: created.id, still_image_path: stillPath });
        } catch (saveError) {
          const state = await adminFakimalCatalog(created.name, 0, 100);
          if (state.entries.find((entry) => entry.id === created!.id)?.still_image_path !== stillPath) {
            await discardFreshUpload(stillPath);
            throw saveError;
          }
        }
      }
      if (createAnimatedFile) {
        animatedPath = await uploadFakimalArt(createAnimatedFile);
        try {
          await adminFakimalUpdate({ id: created.id, animated_image_path: animatedPath });
        } catch (saveError) {
          const state = await adminFakimalCatalog(created.name, 0, 100);
          if (state.entries.find((entry) => entry.id === created!.id)?.animated_image_path !== animatedPath) {
            await discardFreshUpload(animatedPath);
            throw saveError;
          }
        }
      }
      artworkAttached = true;
      setName('');
      setElement('Earth');
      setSecondaryElement('');
      setTertiaryElement('');
      setPower(1);
      setRarity('common');
      setComplexAbilityId('');
      setCreateStillFile(null);
      setCreateAnimatedFile(null);
      if (createStillInputRef.current) createStillInputRef.current.value = '';
      if (createAnimatedInputRef.current) createAnimatedInputRef.current.value = '';
      setPage(0);
      notify(`Fakimal “${created.name}” created${stillPath || animatedPath ? ' with artwork' : ''} in the admin-only catalog.`, 'success');
      onChanged();
      const refreshed = await adminFakimalCatalog(search, 0, pageSize);
      setRows(refreshed.entries ?? []);
      setTotal(refreshed.total ?? 0);
      setUsedAbilityIds(refreshed.used_ability_ids ?? []);
      await refreshAbilityCounts();
    } catch (cause) {
      if (created && !artworkAttached) {
        requestId.current = crypto.randomUUID();
        setName('');
        setElement('Earth');
        setSecondaryElement('');
        setTertiaryElement('');
        setPower(1);
        setRarity('common');
        setComplexAbilityId('');
        setCreateStillFile(null);
        setCreateAnimatedFile(null);
        if (createStillInputRef.current) createStillInputRef.current.value = '';
        if (createAnimatedInputRef.current) createAnimatedInputRef.current.value = '';
        setPage(0);
        try {
          const refreshed = await adminFakimalCatalog(search, 0, pageSize);
          setRows(refreshed.entries ?? []);
          setTotal(refreshed.total ?? 0);
          setUsedAbilityIds(refreshed.used_ability_ids ?? []);
        } catch {
          setRows((current) => [created!, ...(current ?? []).filter((entry) => entry.id !== created!.id)]);
        }
        await refreshAbilityCounts();
        onChanged();
        setError(`Fakimal “${created.name}” was created, but its artwork could not be fully attached: ${message(cause)}. You can finish adding artwork from its catalog row.`);
      } else {
        setError(message(cause));
      }
    } finally {
      setCreating(false);
    }
  };

  const chooseCreateStill = (file?: File) => {
    if (!file) return;
    const invalid = validateFakimalArt(file);
    if (invalid) { setError(invalid); return; }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Choose a still PNG, JPEG, or WebP image for the still artwork.');
      return;
    }
    setError('');
    setCreateCropFile(file);
  };

  const chooseCreateAnimated = (file?: File) => {
    if (!file) return;
    const invalid = validateFakimalArt(file);
    if (invalid) { setError(invalid); return; }
    if (file.type !== 'image/gif' && file.type !== 'video/mp4') {
      setError('Choose an animated GIF or MP4 file for the animated artwork.');
      return;
    }
    setError('');
    setCreateAnimatedFile(file);
  };

  return <section className="admin-fakimal" aria-label="Fakimal catalog" data-testid="admin-fakimal-catalog">
    <div className="soft-panel admin-fakimal-intro">
      <div className="row-title">Fakimals · admin-only catalog</div>
      <p className="row-sub">Create and maintain Fakimals separately from public Animals. These entries are not included in the Bestiary, crates, or public reward pools.</p>
    </div>

    <form className="panel admin-fakimal-create" onSubmit={(event) => void create(event)} data-testid="form-create-fakimal">
      <div><div className="eyebrow">New Fakimal</div><h2>Create a Fakimal card</h2></div>
      <label className="field"><span>Name</span><input className="input" value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={60} required placeholder="Name this Fakimal" data-testid="input-fakimal-name" /></label>
      <FakimalElementFields
        element={element} secondaryElement={secondaryElement} tertiaryElement={tertiaryElement}
        onChange={(next) => { setElement(next.element); setSecondaryElement(next.secondary); setTertiaryElement(next.tertiary); }}
        prefix="fakimal"
      />
      <div className="admin-fakimal-stat-fields">
        <label className="field"><span>Power</span><input className="input" type="number" min={0} max={10} step={1} value={power} onChange={(event) => setPower(Number(event.target.value))} data-testid="input-fakimal-power" /></label>
        <label className="field"><span>Rarity</span><select className="input" value={rarity} onChange={(event) => {
          const nextRarity = event.target.value as Rarity;
          const choices = getCreateAbilities(abilitySet, nextRarity);
          setRarity(nextRarity);
          if (complexAbilityId !== 'none' && !choices.some((ability) => ability.id === complexAbilityId)) {
            setComplexAbilityId(choices[0]?.id as ComplexCardAbilityId ?? '');
          }
        }} data-testid="select-fakimal-rarity">{RARITIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
      </div>
      <label className="field"><span>Ability set</span><select className="input" value={abilitySet} onChange={(event) => { setAbilitySet(event.target.value as AbilitySet); setComplexAbilityId(''); }} data-testid="select-fakimal-ability-set"><option value="all">All ability sets</option><option value="regular">Regular abilities</option><option value="fakimal">Fakimal abilities</option></select></label>
      <label className="field"><span>Complex Mode ability</span><select className="input" value={complexAbilityId} onChange={(event) => setComplexAbilityId(event.target.value as ComplexCardAbilityId | '')} required data-testid="select-fakimal-ability">
        <option value="">Choose an ability</option>
        <option value="none">No ability</option>
        {availableCreateAbilities.map((ability) => <option key={ability.id} value={ability.id}>
          {ability.name}{abilityCounts ? ` (${abilityCounts[ability.id] ?? 0})` : ''}
        </option>)}
      </select></label>
      {abilityCountError && <p className="row-sub" role="status">{abilityCountError}</p>}
      {complexAbilityId && <p className="row-sub">{complexAbilityId === 'none' ? 'This card has no Complex Mode ability.' : ALL_COMPLEX_ABILITIES.find((ability) => ability.id === complexAbilityId)?.description}</p>}
      <p className="row-sub">Each 1/1 Fakimal has a unique selected ability; no-ability cards may be shared. Other rarities can share abilities.</p>
      <div className="admin-fakimal-create-art-fields">
        <div className="admin-fakimal-create-art-option">
          <div className="row-title">Still artwork</div>
          <div className="admin-fakimal-create-art-preview">
            {createStillFile ? <LocalStillArt file={createStillFile} /> : <span>Optional</span>}
          </div>
          <button type="button" className="btn secondary" onClick={() => createStillInputRef.current?.click()} disabled={creating} data-testid="button-create-fakimal-still-art">
            <ImagePlus size={15} />{createStillFile ? 'Replace still art' : 'Add still art'}
          </button>
          <input ref={createStillInputRef} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(event) => { chooseCreateStill(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} data-testid="input-create-fakimal-still-art" />
          {createStillFile && <button type="button" className="btn ghost" onClick={() => setCreateStillFile(null)} disabled={creating} data-testid="button-remove-create-fakimal-still-art">Remove still art</button>}
          <p className="row-sub">PNG, JPEG, or WebP · up to 8 MB. You can crop before creating.</p>
        </div>
        <div className="admin-fakimal-create-art-option">
          <div className="row-title">Animated artwork</div>
          <div className="admin-fakimal-create-art-preview">
            {createAnimatedFile ? <LocalAnimatedArt file={createAnimatedFile} /> : <span>Optional</span>}
          </div>
          <button type="button" className="btn secondary" onClick={() => createAnimatedInputRef.current?.click()} disabled={creating} data-testid="button-create-fakimal-animated-art">
            <ImagePlus size={15} />{createAnimatedFile ? 'Replace animation' : 'Add animation'}
          </button>
          <input ref={createAnimatedInputRef} type="file" hidden accept="image/gif,video/mp4" onChange={(event) => { chooseCreateAnimated(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} data-testid="input-create-fakimal-animated-art" />
          {createAnimatedFile && <button type="button" className="btn ghost" onClick={() => setCreateAnimatedFile(null)} disabled={creating} data-testid="button-remove-create-fakimal-animated-art">Remove animation</button>}
          <p className="row-sub">GIF or MP4 · up to 8 MB. Still art remains available when effects are off.</p>
        </div>
      </div>
      <button className="btn" type="submit" disabled={creating || name.trim().length < 2 || !complexAbilityId} data-testid="button-create-fakimal"><Plus size={15} />{creating ? 'Creating…' : 'Create Fakimal'}</button>
    </form>
    {createCropFile && <QuickArtDialog
      entry={{ name: name.trim() || 'New Fakimal', category: 'Fakimal' }}
      file={createCropFile}
      close={() => setCreateCropFile(null)}
      done={() => setCreateCropFile(null)}
      onSave={async (cropped) => setCreateStillFile(cropped)}
      saveLabel="Use this still art"
      footerNote="Crop the still image now. It will be uploaded when you create the Fakimal."
      successMessage="Still artwork is ready for the new Fakimal."
    />}

    <div className="toolbar admin-fakimal-toolbar">
      <label className="admin-fakimal-search"><Search size={16} /><input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search Fakimals" aria-label="Search Fakimals" data-testid="input-search-fakimals" /></label>
      <span className="pill" data-testid="text-fakimal-count">{total.toLocaleString()} Fakimals</span>
      <button type="button" className="btn secondary" onClick={() => void reloadCatalogAndCounts()} data-testid="button-refresh-fakimals"><RefreshCw size={15} />Refresh</button>
    </div>
    {error && <div className="notice error" role="alert" data-testid="error-fakimal-catalog">{error}</div>}
    {rows === null
      ? <div className="grid">{[0, 1, 2].map((index) => <div className="loading-shimmer" key={index} style={{ height: 130 }} />)}</div>
      : !rows.length
        ? <div className="empty-state" data-testid="empty-fakimal-catalog"><div className="empty-mark">F</div><h3>{search ? 'No matching Fakimals' : 'No Fakimals yet'}</h3><p>{search ? 'Try another name.' : 'Create the first Fakimal above, and add its artwork in the same step if you have it.'}</p></div>
        : <div className="admin-fakimal-list">{rows.map((item) => <FakimalRow key={item.id} item={item} usedAbilityIds={usedAbilityIds} abilityCounts={abilityCounts} notify={notify} onSaved={reloadCatalogAndCounts} onChanged={onChanged} />)}</div>}
    {pages > 1 && <div className="eco-pager">
      <button type="button" className="btn secondary" disabled={page === 0} onClick={() => setPage((current) => current - 1)} data-testid="button-fakimals-previous">Previous</button>
      <span className="row-sub" data-testid="text-fakimal-page">Page {page + 1} of {pages}</span>
      <button type="button" className="btn secondary" disabled={page + 1 >= pages} onClick={() => setPage((current) => current + 1)} data-testid="button-fakimals-next">Next</button>
    </div>}
  </section>;
}

function FakimalRow({ item, usedAbilityIds, abilityCounts, notify, onSaved, onChanged }: {
  item: AdminFakimal; usedAbilityIds: string[]; abilityCounts: Record<string, number> | null;
  notify: Notify; onSaved: (refreshCounts?: boolean) => Promise<void>; onChanged: () => void;
}) {
  const [name, setName] = useState(item.name);
  const [element, setElement] = useState(item.element);
  const [secondaryElement, setSecondaryElement] = useState<ElementType | ''>(item.secondary_element ?? '');
  const [tertiaryElement, setTertiaryElement] = useState<ElementType | ''>(item.tertiary_element ?? '');
  const [power, setPower] = useState(item.power);
  const [rarity, setRarity] = useState(item.rarity);
  const [complexAbilityId, setComplexAbilityId] = useState<ComplexCardAbilityId>(item.complex_ability_id as ComplexCardAbilityId);
  const [abilitySet, setAbilitySet] = useState<AbilitySet>(isFakimalAbility(item.complex_ability_id) ? 'fakimal' : 'regular');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [animatedFile, setAnimatedFile] = useState<File | null>(null);
  const stillInputRef = useRef<HTMLInputElement>(null);
  const animatedInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(item.name);
    setElement(item.element);
    setSecondaryElement(item.secondary_element ?? '');
    setTertiaryElement(item.tertiary_element ?? '');
    setPower(item.power);
    setRarity(item.rarity);
    setComplexAbilityId(item.complex_ability_id as ComplexCardAbilityId);
    setAbilitySet(isFakimalAbility(item.complex_ability_id) ? 'fakimal' : 'regular');
  }, [item]);

  const getEditAbilities = (set: AbilitySet, nextRarity: Rarity) => ALL_COMPLEX_ABILITIES_ALPHABETICAL.filter((ability) =>
    abilityMatchesSet(ability.id, set)
    && (nextRarity !== 'one_of_one'
      || (item.rarity === 'one_of_one' && ability.id === item.complex_ability_id)
      || !usedAbilityIds.includes(ability.id)),
  );
  const availableEditAbilities = getEditAbilities(abilitySet, rarity);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const updated = await adminFakimalUpdate({
        id: item.id, name: name.trim(), element,
        secondary_element: secondaryElement || null, tertiary_element: tertiaryElement || null,
        power, rarity, complex_ability_id: complexAbilityId,
      });
      setName(updated.name);
      notify(`${updated.name} saved.`, 'success');
      await onSaved(complexAbilityId !== item.complex_ability_id);
      onChanged();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  };

  const uploadStill = (file?: File) => {
    if (!file) return;
    const invalid = validateFakimalArt(file);
    if (invalid) { setError(invalid); return; }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Choose a still PNG, JPEG, or WebP image for the still artwork.');
      return;
    }
    setError('');
    setCropFile(file);
  };

  const uploadAnimated = (file?: File) => {
    if (!file) return;
    const invalid = validateFakimalArt(file);
    if (invalid) { setError(invalid); return; }
    if (file.type !== 'image/gif' && file.type !== 'video/mp4') {
      setError('Choose an animated GIF or MP4 file for the animated artwork.');
      return;
    }
    setError('');
    setAnimatedFile(file);
  };

  const saveArt = async (file: File, field: 'still_image_path' | 'animated_image_path') => {
    const path = await uploadFakimalArt(file);
    try {
      await adminFakimalUpdate(field === 'still_image_path'
        ? { id: item.id, still_image_path: path }
        : { id: item.id, animated_image_path: path });
    } catch (saveError) {
      try {
        const state = await adminFakimalCatalog(item.name, 0, 100);
        if (state.entries.find((entry) => entry.id === item.id)?.[field] === path) {
          notify(`Art saved for ${item.name}.`, 'success');
          await onSaved(false);
          onChanged();
          return;
        }
      } catch {
        throw new Error(`The art save could not be confirmed. The uploaded file was kept; check ${item.name} before retrying. ${message(saveError)}`);
      }
      await discardFreshUpload(path);
      throw saveError;
    }
    notify(`Art saved for ${item.name}.`, 'success');
    await onSaved(false);
    onChanged();
  };

  const saveStillArt = async (cropped: File) => {
    await saveArt(cropped, 'still_image_path');
  };

  const saveAnimatedArt = async () => {
    if (!animatedFile || busy) return;
    setBusy(true);
    setError('');
    try {
      await saveArt(animatedFile, 'animated_image_path');
      setAnimatedFile(null);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  };

  return <>
    <article className="panel admin-fakimal-row" data-testid={`row-fakimal-${item.id}`}>
      <FakimalArt imagePath={item.animated_image_path ?? item.still_image_path ?? item.image_path} name={item.name} />
      <div className="admin-fakimal-fields">
        <label className="field"><span>Name</span><input className="input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} aria-label={`Fakimal name ${item.name}`} data-testid={`input-fakimal-edit-name-${item.id}`} /></label>
        <FakimalElementFields
          element={element} secondaryElement={secondaryElement} tertiaryElement={tertiaryElement}
          onChange={(next) => { setElement(next.element); setSecondaryElement(next.secondary); setTertiaryElement(next.tertiary); }}
          prefix={`fakimal-edit-${item.id}`}
        />
        <div className="admin-fakimal-stat-fields">
          <label className="field"><span>Power</span><input className="input" type="number" min={0} max={10} step={1} value={power} onChange={(event) => setPower(Number(event.target.value))} data-testid={`input-fakimal-edit-power-${item.id}`} /></label>
          <label className="field"><span>Rarity</span><select className="input" value={rarity} onChange={(event) => {
            const nextRarity = event.target.value as Rarity;
            const choices = getEditAbilities(abilitySet, nextRarity);
            setRarity(nextRarity);
            if (!choices.some((ability) => ability.id === complexAbilityId)) {
              setComplexAbilityId(choices[0]?.id as ComplexCardAbilityId ?? '');
            }
          }} data-testid={`select-fakimal-edit-rarity-${item.id}`}>{RARITIES.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}</select></label>
        </div>
        <label className="field"><span>Ability set</span><select className="input" value={abilitySet} onChange={(event) => {
          const nextSet = event.target.value as AbilitySet;
          const choices = getEditAbilities(nextSet, rarity);
          setAbilitySet(nextSet);
          if (complexAbilityId !== 'none' && !choices.some((ability) => ability.id === complexAbilityId)) setComplexAbilityId(choices[0]?.id as ComplexCardAbilityId ?? complexAbilityId);
        }} data-testid={`select-fakimal-edit-ability-set-${item.id}`}><option value="all">All ability sets</option><option value="regular">Regular abilities</option><option value="fakimal">Fakimal abilities</option></select></label>
        <label className="field"><span>Complex Mode ability</span><select className="input" value={complexAbilityId} onChange={(event) => setComplexAbilityId(event.target.value as ComplexCardAbilityId)} data-testid={`select-fakimal-edit-ability-${item.id}`}>
          <option value="none">No ability</option>
          {availableEditAbilities.map((ability) => <option key={ability.id} value={ability.id}>
            {ability.name}{abilityCounts ? ` (${abilityCounts[ability.id] ?? 0})` : ''}
          </option>)}
        </select></label>
        <p className="row-sub">{complexAbilityId === 'none' ? 'This card has no Complex Mode ability.' : ALL_COMPLEX_ABILITIES.find((ability) => ability.id === complexAbilityId)?.description}</p>
        <div className="admin-fakimal-card-traits"><RarityBadge rarity={item.rarity} fakimal /><ElementPills card={item} power={item.power} small /></div>
        <div className="admin-fakimal-actions">
          <button type="button" className="btn secondary" onClick={() => void save()} disabled={busy || !name.trim()} data-testid={`button-save-fakimal-${item.id}`}>{busy ? 'Saving…' : 'Save changes'}</button>
          <button type="button" className="btn" onClick={() => stillInputRef.current?.click()} disabled={busy} data-testid={`button-upload-fakimal-still-art-${item.id}`}><ImagePlus size={15} />{item.still_image_path ? 'Replace still art' : 'Upload still art'}</button>
          <input ref={stillInputRef} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(event) => { uploadStill(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} data-testid={`input-fakimal-still-art-${item.id}`} />
          <button type="button" className="btn" onClick={() => animatedInputRef.current?.click()} disabled={busy} data-testid={`button-upload-fakimal-animated-art-${item.id}`}><ImagePlus size={15} />{item.animated_image_path ? 'Replace animation' : 'Upload animation'}</button>
          <input ref={animatedInputRef} type="file" hidden accept="image/gif,video/mp4" onChange={(event) => { uploadAnimated(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} data-testid={`input-fakimal-animated-art-${item.id}`} />
          {item.still_image_path && <button type="button" className="btn ghost" onClick={() => void (async () => {
            setBusy(true);
            try { await adminFakimalUpdate({ id: item.id, still_image_path: null }); notify(`Still artwork removed from ${item.name}.`, 'success'); await onSaved(false); onChanged(); }
            catch (cause) { setError(message(cause)); }
            finally { setBusy(false); }
          })()} disabled={busy} data-testid={`button-remove-fakimal-still-art-${item.id}`}><Trash2 size={14} />Remove still art</button>}
          {item.animated_image_path && <button type="button" className="btn ghost" onClick={() => void (async () => {
            setBusy(true);
            try { await adminFakimalUpdate({ id: item.id, animated_image_path: null }); notify(`Animated artwork removed from ${item.name}.`, 'success'); await onSaved(false); onChanged(); }
            catch (cause) { setError(message(cause)); }
            finally { setBusy(false); }
          })()} disabled={busy} data-testid={`button-remove-fakimal-animated-art-${item.id}`}><Trash2 size={14} />Remove animation</button>}
        </div>
        <p className="row-sub admin-fakimal-art-mode-note">
          Still art: {item.still_image_path ? 'uploaded' : 'not set'} · Animated art: {item.animated_image_path ? 'uploaded' : 'not set'}.
          Card FX on uses animation when available; Card FX off uses still art when available. If one version is missing, the available artwork remains in use.
        </p>
        {animatedFile && <div className="admin-fakimal-animation-preview" data-testid={`preview-fakimal-animation-${item.id}`}>
          <div className="admin-fakimal-animation-art"><LocalAnimatedArt file={animatedFile} /></div>
          <div className="admin-fakimal-animation-copy">
            <div className="row-title">Animated art preview</div>
            <p className="row-sub">{animatedFile.name} · {(animatedFile.size / 1048576).toFixed(2)} MB. The original animation will be kept.</p>
            <div className="admin-fakimal-actions">
              <button type="button" className="btn" onClick={() => void saveAnimatedArt()} disabled={busy} data-testid={`button-save-fakimal-animation-${item.id}`}>{busy ? 'Saving…' : 'Save animated art'}</button>
              <button type="button" className="btn secondary" onClick={() => setAnimatedFile(null)} disabled={busy} data-testid={`button-cancel-fakimal-animation-${item.id}`}>Cancel</button>
            </div>
          </div>
        </div>}
        <p className="row-sub">Art is admin-managed and excluded from the public Bestiary and reward pools.</p>
        {error && <div className="notice error" role="alert" data-testid={`error-fakimal-${item.id}`}>{error}</div>}
      </div>
    </article>
    {cropFile && <QuickArtDialog
      entry={{ name: item.name, category: 'Fakimal' }}
      file={cropFile}
      close={() => setCropFile(null)}
      done={() => { setCropFile(null); }}
      onSave={saveStillArt}
      saveLabel="Save still artwork"
      footerNote="Crop and zoom the still image. It will be shown when Card FX is off."
      successMessage={`Cropped art saved for ${item.name}.`}
    />}
  </>;
}

type FakimalElements = { element: ElementType; secondary: ElementType | ''; tertiary: ElementType | '' };
function FakimalElementFields({ element, secondaryElement, tertiaryElement, onChange, prefix }: {
  element: ElementType; secondaryElement: ElementType | ''; tertiaryElement: ElementType | '';
  onChange: (value: FakimalElements) => void; prefix: string;
}) {
  const selectOptions = (excluded: string[]) => ELEMENTS.filter((value) => !excluded.includes(value));
  return <div className="admin-fakimal-elements">
    <label className="field"><span>Element</span><select className="input" value={element} onChange={(event) => {
      const next = event.target.value as ElementType;
      onChange({ element: next, secondary: secondaryElement === next ? '' : secondaryElement, tertiary: tertiaryElement === next ? '' : tertiaryElement });
    }} data-testid={`select-${prefix}-element`}>{ELEMENTS.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
    <label className="field"><span>Additional element</span><select className="input" value={secondaryElement} onChange={(event) => {
      const next = event.target.value as ElementType | '';
      onChange({ element, secondary: next, tertiary: next === tertiaryElement ? '' : tertiaryElement });
    }} data-testid={`select-${prefix}-second-element`}>
      <option value="">None</option>{selectOptions([element]).map((value) => <option key={value} value={value}>{value}</option>)}
    </select></label>
    <label className="field"><span>Third element</span><select className="input" value={tertiaryElement} disabled={!secondaryElement} onChange={(event) => {
      onChange({ element, secondary: secondaryElement, tertiary: event.target.value as ElementType | '' });
    }} data-testid={`select-${prefix}-third-element`}>
      <option value="">None</option>{selectOptions([element, secondaryElement]).map((value) => <option key={value} value={value}>{value}</option>)}
    </select></label>
  </div>;
}

function FakimalArt({ imagePath, name }: { imagePath: string | null; name: string }) {
  const [source, setSource] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setSource(null);
    if (imagePath) cardImageUrl(`${SHARED_ART_PREFIX}${imagePath}`).then((url) => { if (active) setSource(url); }).catch(() => undefined);
    return () => { active = false; };
  }, [imagePath]);
  return <div className="admin-fakimal-art" aria-label={`${name} artwork`}>
    {source ? imagePath?.toLowerCase().endsWith('.mp4')
      ? <video src={source} muted loop playsInline autoPlay preload="metadata" />
      : <img src={source} alt="" />
      : <span>{imagePath ? 'Loading art…' : 'No art'}</span>}
  </div>;
}

function LocalAnimatedArt({ file }: { file: File }) {
  const [source, setSource] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setSource(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  if (!source) return <span>Loading preview…</span>;
  return file.type === 'video/mp4'
    ? <video src={source} muted loop playsInline autoPlay preload="metadata" aria-label="MP4 Fakimal art preview" />
    : <img src={source} alt="GIF Fakimal art preview" />;
}

function LocalStillArt({ file }: { file: File }) {
  const [source, setSource] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setSource(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return source ? <img src={source} alt="Still Fakimal artwork preview" /> : <span>Loading preview…</span>;
}
