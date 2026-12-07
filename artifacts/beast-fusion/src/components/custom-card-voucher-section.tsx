import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { playerErrorMessage } from '@/lib/player-message';
import { rankedCustomArtUrl, loadRanked, rankedAction, loadCustomCardRewardExclusion, setCustomCardRewardExclusion, type RankedCustomRequest, type RankedState } from '@/lib/ranked-db';
import { COMPLEX_ABILITIES } from '@/lib/complex-mode/rules';
import { ComplexAbilityRequestSection } from '@/components/complex-ability-request-section';
import {
  CUSTOM_VOUCHER_ART_TYPES,
  uploadCustomVoucherArt,
  validateCustomVoucherArt,
} from '@/lib/admin-db';
import './custom-card-voucher-section.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
type Element = 'Air' | 'Water' | 'Earth';
type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythical';
type FormState = {
  name: string;
  description: string;
  power: number;
  rarity: Rarity;
  element: Element;
  secondary_element: Element | '';
  tertiary_element: Element | '';
  complex_ability_id: string;
  crop_x: number;
  crop_y: number;
  is_public: boolean;
};

const ELEMENTS: Element[] = ['Air', 'Water', 'Earth'];
const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'];
const normalizeRarity = (value?: string | null): Rarity => RARITIES.includes(value as Rarity) ? value as Rarity : 'mythical';

function VoucherArtPreview({ path, alt, position }: { path: string; alt: string; position: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let active = true;
    setSrc('');
    void rankedCustomArtUrl(path).then((url) => { if (active) setSrc(url ?? ''); }).catch(() => { if (active) setSrc(''); });
    return () => { active = false; };
  }, [path]);
  const isVideo = path.toLowerCase().split('?')[0].endsWith('.mp4');
  return src
    ? isVideo
      ? <video className="custom-voucher-art-preview" src={src} muted loop playsInline autoPlay preload="metadata" aria-label={alt} style={{ objectPosition: position }} />
      : <img className="custom-voucher-art-preview" src={src} alt={alt} style={{ objectPosition: position }} />
    : <div className="custom-voucher-art-placeholder">Loading artwork…</div>;
}

function VoucherProposalForm({
  request,
  notify,
  onState,
  refresh,
}: {
  request: RankedCustomRequest;
  notify: Notify;
  onState: (state: RankedState) => void;
  refresh?: () => void;
}) {
  const [form, setForm] = useState<FormState>(() => ({
    name: request.name ?? '',
    description: request.description ?? '',
    power: request.power ?? 5,
    rarity: normalizeRarity(request.rarity),
    element: (request.element as Element) || 'Air',
    secondary_element: (request.secondary_element as Element) || '',
    tertiary_element: (request.tertiary_element as Element) || '',
    complex_ability_id: request.complex_ability_id ?? '',
    crop_x: request.crop_x ?? 50,
    crop_y: request.crop_y ?? 50,
    is_public: request.is_public ?? false,
  }));
  const [artFile, setArtFile] = useState<File | null>(null);
  const [artPreview, setArtPreview] = useState('');
  const [artError, setArtError] = useState('');
  const [busy, setBusy] = useState(false);
  const uploadedArt = useRef<{ file: File; path: string } | null>(null);
  const artInput = useRef<HTMLInputElement | null>(null);

  useEffect(() => () => {
    if (artPreview.startsWith('blob:')) URL.revokeObjectURL(artPreview);
  }, [artPreview]);

  const updateForm = (patch: Partial<FormState>) => setForm((current) => ({ ...current, ...patch }));
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const power = Math.round(Number(form.power));
    if (!form.name.trim() || !form.description.trim()) {
      notify('Name and description are required.', 'error');
      return;
    }
    if (form.complex_ability_id !== 'none' && !COMPLEX_ABILITIES.some((ability) => ability.id === form.complex_ability_id)) {
      notify('Choose an implemented regular Complex Mode ability or no ability.', 'error');
      return;
    }
    if (!Number.isInteger(power) || power < 0 || power > 10) {
      notify('Power must be 0 to 10.', 'error');
      return;
    }
    if (form.secondary_element && form.secondary_element === form.element) {
      notify('Choose different elements for each card element.', 'error');
      return;
    }
    if (form.tertiary_element && (!form.secondary_element || form.tertiary_element === form.element || form.tertiary_element === form.secondary_element)) {
      notify('Choose three different elements for a third element.', 'error');
      return;
    }
    if (artError) {
      notify(artError, 'error');
      return;
    }
    if (!artFile && !request.image_path) {
      notify('Add artwork before submitting this custom-card proposal.', 'error');
      return;
    }

    setBusy(true);
    try {
      let image_path = request.image_path ?? '';
      if (artFile) {
        if (uploadedArt.current?.file === artFile) image_path = uploadedArt.current.path;
        else {
          image_path = await uploadCustomVoucherArt(artFile);
          uploadedArt.current = { file: artFile, path: image_path };
        }
      }
      const result = await rankedAction('submit_custom', {
        id: request.id,
        name: form.name.trim(),
        description: form.description.trim(),
        power,
        rarity: form.rarity,
        element: form.element,
        secondary_element: form.secondary_element || null,
        tertiary_element: form.tertiary_element || null,
        complex_ability_id: form.complex_ability_id,
        crop_x: form.crop_x,
        crop_y: form.crop_y,
        image_path,
        is_public: form.is_public,
      });
      onState(result.state);
      refresh?.();
      notify('Proposal sent for review.', 'success');
    } catch (error) {
      notify(playerErrorMessage(error, 'Could not submit the custom-card proposal.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const objectPosition = `${form.crop_x}% ${form.crop_y}%`;
  return <form className="custom-voucher-form" onSubmit={(event) => void submit(event)}>
    <p className="row-sub">Proposal for {request.source === 'level' ? 'your account level voucher' : request.source === 'raffle' ? 'your weekly raffle voucher' : request.source === 'raid' ? 'your weekly boss raid voucher' : request.month || 'your Store voucher'}. An admin reviews the name and artwork.</p>
    <label className="field"><span>Name</span><input className="input" maxLength={40} value={form.name} onChange={(event) => updateForm({ name: event.target.value })} required data-testid="input-custom-name" /></label>
    <label className="field"><span>Description</span><textarea className="input" maxLength={280} rows={3} value={form.description} onChange={(event) => updateForm({ description: event.target.value })} required data-testid="input-custom-description" /></label>
    <section className="custom-voucher-ability" aria-label="Custom card Complex Mode ability">
      <label className="field"><span>Complex Mode ability</span>
        <select className="select" value={form.complex_ability_id} onChange={(event) => updateForm({ complex_ability_id: event.target.value })} required data-testid="select-custom-card-proposal-ability">
          <option value="">Choose an ability</option>
          <option value="none">No ability</option>
          {COMPLEX_ABILITIES.map((ability) => <option key={ability.id} value={ability.id}>{ability.name}</option>)}
        </select>
      </label>
      {form.complex_ability_id === 'none'
        ? <p className="row-sub">This custom card will have no Complex Mode ability.</p>
        : COMPLEX_ABILITIES.find((ability) => ability.id === form.complex_ability_id)?.description
          && <p className="row-sub">{COMPLEX_ABILITIES.find((ability) => ability.id === form.complex_ability_id)?.description}</p>}
      <p className="row-sub">Choose from implemented regular abilities. Fakimal-only abilities and requested designs are not selectable.</p>
    </section>
    <label className="field" style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
      <input type="checkbox" checked={form.is_public} onChange={(event) => updateForm({ is_public: event.target.checked })} data-testid="checkbox-custom-card-public" />
      <span>Include this card in public rewards and crates. If unchecked, it stays exclusive to your collection.</span>
    </label>
    <div className="custom-voucher-stats">
      <label className="field"><span>Power 0–10</span><input className="input" type="number" inputMode="numeric" min={0} max={10} value={form.power} onChange={(event) => updateForm({ power: Number(event.target.value) })} data-testid="input-custom-power" /></label>
      <label className="field"><span>Rarity</span><select className="select" value={form.rarity} onChange={(event) => updateForm({ rarity: event.target.value as Rarity })} data-testid="select-custom-rarity">{RARITIES.map((rarity) => <option key={rarity} value={rarity}>{rarity[0].toUpperCase() + rarity.slice(1)}</option>)}</select></label>
      <label className="field"><span>Primary element</span><select className="select" value={form.element} onChange={(event) => {
        const element = event.target.value as Element;
        updateForm({
          element,
          secondary_element: form.secondary_element === element ? '' : form.secondary_element,
          tertiary_element: form.secondary_element === element ? '' : form.tertiary_element,
        });
      }} data-testid="select-custom-element">{ELEMENTS.map((element) => <option key={element}>{element}</option>)}</select></label>
      <label className="field"><span>Second element (optional)</span><select className="select" value={form.secondary_element} onChange={(event) => {
        const secondary_element = event.target.value as Element | '';
        updateForm({ secondary_element, tertiary_element: !secondary_element || form.tertiary_element === secondary_element ? '' : form.tertiary_element });
      }} data-testid="select-custom-secondary-element"><option value="">None</option>{ELEMENTS.filter((element) => element !== form.element).map((element) => <option key={element}>{element}</option>)}</select></label>
      <label className="field"><span>Third element (optional)</span><select className="select" disabled={!form.secondary_element} value={form.tertiary_element} onChange={(event) => updateForm({ tertiary_element: event.target.value as Element | '' })} data-testid="select-custom-tertiary-element"><option value="">None</option>{ELEMENTS.filter((element) => element !== form.element && element !== form.secondary_element).map((element) => <option key={element}>{element}</option>)}</select></label>
    </div>
    <label className="field"><span>Card artwork {request.image_path ? '(optional replacement)' : '(required)'}</span><input ref={artInput} className="input" type="file" accept={CUSTOM_VOUCHER_ART_TYPES.join(',')} onChange={(event) => {
      const file = event.currentTarget.files?.[0] ?? null;
      uploadedArt.current = null;
      setArtFile(file);
      setArtError(file ? validateCustomVoucherArt(file) ?? '' : '');
      setArtPreview(file ? URL.createObjectURL(file) : '');
    }} data-testid="input-custom-art" /></label>
    <p className="row-sub">PNG, JPEG, WebP, GIF, or MP4 up to 4 MB. The portrait preview uses the card’s crop framing; GIF and MP4 animation is preserved.</p>
    {artError && <div className="notice error" role="alert">{artError}</div>}
    {(artPreview || request.image_path) && <div className="custom-voucher-preview-wrap">
      {artPreview
        ? artFile?.type === 'video/mp4'
          ? <video className="custom-voucher-art-preview" src={artPreview} muted loop playsInline autoPlay preload="metadata" aria-label="Selected custom-card artwork preview" style={{ objectPosition }} />
          : <img className="custom-voucher-art-preview" src={artPreview} alt="Selected custom-card artwork preview" style={{ objectPosition }} />
        : <VoucherArtPreview path={request.image_path!} alt="Current custom-card artwork preview" position={objectPosition} />}
    </div>}
    <div className="custom-voucher-crop">
      <label className="field"><span>Image left / right · {form.crop_x}%</span><input type="range" min={0} max={100} value={form.crop_x} onChange={(event) => updateForm({ crop_x: Number(event.target.value) })} data-testid="input-custom-crop-x" /></label>
      <label className="field"><span>Image up / down · {form.crop_y}%</span><input type="range" min={0} max={100} value={form.crop_y} onChange={(event) => updateForm({ crop_y: Number(event.target.value) })} data-testid="input-custom-crop-y" /></label>
    </div>
    <button className="btn" type="submit" disabled={busy} data-testid="button-custom-submit">{busy ? 'Sending…' : 'Submit for review'}</button>
  </form>;
}

export function CustomCardVoucherSection({
  requests: suppliedRequests,
  onState,
  notify,
  refresh,
}: {
  requests?: RankedCustomRequest[];
  onState?: (state: RankedState) => void;
  notify: Notify;
  refresh?: () => void;
}) {
  const [state, setState] = useState<RankedState | null>(null);
  const [loading, setLoading] = useState(suppliedRequests === undefined);
  const [error, setError] = useState('');
  const [excludePublicCustomCards, setExcludePublicCustomCards] = useState(false);
  const [preferenceLoading, setPreferenceLoading] = useState(true);
  const [preferenceSaving, setPreferenceSaving] = useState(false);
  const [preferenceError, setPreferenceError] = useState('');
  const [selectedAvailableId, setSelectedAvailableId] = useState('');
  const [expanded, setExpanded] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setState(await loadRanked());
      setError('');
    } catch (loadError) {
      setError(playerErrorMessage(loadError, 'Could not load custom-card vouchers.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRewardPreference = useCallback(async () => {
    setPreferenceLoading(true);
    try {
      setExcludePublicCustomCards(await loadCustomCardRewardExclusion());
      setPreferenceError('');
    } catch (loadError) {
      setPreferenceError(playerErrorMessage(loadError, 'Could not load your custom-card reward setting.'));
    } finally {
      setPreferenceLoading(false);
    }
  }, []);

  useEffect(() => {
    if (suppliedRequests === undefined) void load();
  }, [load, suppliedRequests]);
  useEffect(() => { void loadRewardPreference(); }, [loadRewardPreference]);

  const requests = suppliedRequests ?? state?.custom_requests ?? [];
  const available = requests.filter((request) => request.status === 'available' || request.status === 'rejected');
  const history = requests.filter((request) => request.status !== 'available' && request.status !== 'rejected');
  const selectedAvailable = available.find((request) => request.id === selectedAvailableId) ?? available[0] ?? null;
  const selectedAvailableIndex = selectedAvailable ? available.findIndex((request) => request.id === selectedAvailable.id) : -1;
  useEffect(() => {
    const nextId = selectedAvailable?.id ?? '';
    if (nextId !== selectedAvailableId) setSelectedAvailableId(nextId);
  }, [selectedAvailable?.id, selectedAvailableId]);
  const applyState = (next: RankedState) => {
    setState(next);
    onState?.(next);
  };
  const saveRewardPreference = async (excluded: boolean) => {
    const previous = excludePublicCustomCards;
    setExcludePublicCustomCards(excluded);
    setPreferenceSaving(true);
    setPreferenceError('');
    try {
      setExcludePublicCustomCards(await setCustomCardRewardExclusion(excluded));
    } catch (saveError) {
      setExcludePublicCustomCards(previous);
      setPreferenceError(playerErrorMessage(saveError, 'Could not save your custom-card reward setting.'));
    } finally {
      setPreferenceSaving(false);
    }
  };

  return <section className="panel custom-voucher-section" id="custom-card" data-testid="section-custom-card-vouchers">
    <div className="section-head custom-voucher-section-head" style={{ marginTop: 0 }}>
      <div>
        <h2>Custom-card vouchers</h2>
        <p className="row-sub">{loading && suppliedRequests === undefined
          ? 'Loading voucher details…'
          : available.length
            ? `${available.length} unused voucher${available.length === 1 ? '' : 's'} available`
            : 'Manage vouchers, proposal history, and custom-card rewards.'}</p>
      </div>
      <button
        type="button"
        className="btn secondary"
        aria-expanded={expanded}
        aria-controls="custom-card-voucher-content"
        onClick={() => setExpanded((current) => !current)}
        data-testid="button-toggle-custom-voucher-section"
      >{expanded ? 'Collapse' : 'Expand'}</button>
    </div>
    <div id="custom-card-voucher-content" className="custom-voucher-content" hidden={!expanded}>
      <div className="custom-card-reward-setting" data-testid="panel-custom-card-reward-preference">
        <label>
          <input type="checkbox" checked={!excludePublicCustomCards}
            disabled={preferenceLoading || preferenceSaving || !!preferenceError}
            onChange={(event) => void saveRewardPreference(!event.target.checked)}
            data-testid="checkbox-include-public-custom-rewards" />
          <span><strong>Include approved public custom cards in random rewards and Crates</strong>
            <small>Turn this off to leave them out of random card rewards you receive. Custom cards can still be bred.</small></span>
        </label>
        {preferenceLoading && <small role="status">Loading your setting…</small>}
        {preferenceError && <div className="notice error" role="alert" data-testid="error-custom-card-reward-preference">
          {preferenceError}<button type="button" className="btn secondary" onClick={() => void loadRewardPreference()} data-testid="button-retry-custom-card-reward-preference">Try again</button>
        </div>}
      </div>
      {loading && !state && suppliedRequests === undefined
        ? <div className="loading-shimmer" style={{ height: 56 }} />
        : error && suppliedRequests === undefined && !state
          ? <div className="notice error" role="alert">{error}<button type="button" className="btn secondary" onClick={() => void load()} data-testid="button-retry-custom-vouchers">Try again</button></div>
          : <>
            {available.length > 1 && <label className="field custom-voucher-picker">
              <span>Choose a voucher · {selectedAvailableIndex + 1} of {available.length}</span>
              <select className="select" value={selectedAvailable?.id ?? ''} onChange={(event) => setSelectedAvailableId(event.target.value)} data-testid="select-custom-voucher-entry">
                {available.map((request, index) => {
                  const source = request.source === 'level' ? 'Level reward'
                    : request.source === 'raffle' ? 'Raffle reward'
                      : request.source === 'raid' ? 'Weekly raid reward'
                      : request.source === 'paid' ? 'Store voucher'
                        : request.source === 'coin_shop' ? 'Shop voucher'
                          : 'Simple Mode reward';
                  return <option key={request.id} value={request.id}>
                    Voucher {index + 1} · {source}{request.status === 'rejected' ? ' · needs changes' : ''}
                  </option>;
                })}
              </select>
            </label>}
            {available.map((request) => <div key={request.id} hidden={request.id !== selectedAvailable?.id}>
              <VoucherProposalForm request={request} notify={notify} refresh={refresh} onState={applyState} />
            </div>)}
            {!available.length && history.length > 0 && <p className="row-sub">No unused vouchers are available right now.</p>}
            {history.length > 0 && <details className="custom-voucher-history-list" data-testid="details-custom-voucher-history">
              <summary>Submitted proposals and results · {history.length}</summary>
              <div className="custom-voucher-history-items">
                {history.map((request) => <div key={request.id} className="eco-row custom-voucher-history">
                  <div className="row-main"><div className="row-title">{request.name || 'Custom card'} · {request.status}</div>
                    <div className="row-sub">{request.rarity || 'mythical'} · {[request.element, request.secondary_element, request.tertiary_element].filter(Boolean).join(' / ')} · power {request.power ?? '—'} · {request.is_public ? 'Public rewards and crates' : 'Exclusive to your collection'}{request.admin_note ? ` · ${request.admin_note}` : ''}</div>
                  </div>
                </div>)}
              </div>
            </details>}
            {!available.length && !history.length && <p className="row-sub">You do not have an available voucher yet. Earn one from Simple Mode, a level-50 milestone or the weekly raffle, buy one daily for 20,000 coins in the Shop, or use the Store.</p>}
            <Link className="btn secondary" href="/ranked" data-testid="link-custom-voucher-ranked">How to earn vouchers</Link>
          </>}
      <ComplexAbilityRequestSection notify={notify} />
    </div>
  </section>;
}
