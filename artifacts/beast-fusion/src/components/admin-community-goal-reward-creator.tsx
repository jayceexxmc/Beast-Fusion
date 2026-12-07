import { useEffect, useState, type FormEvent } from 'react';
import { ImagePlus, Plus, Trash2 } from 'lucide-react';
import { ComplexAbilityPicker } from '@/components/complex-ability-picker';
import { QuickArtDialog } from '@/components/admin-quick-art';
import { ART_TYPES, adminCatalogFiltered, adminCreateAnimal, adminSetArt, discardFreshUpload, invalidateAdminCatalog, uploadSharedArt, validateArt } from '@/lib/admin-db';
import { loadAdminTrophyMachines, saveAdminTrophy } from '@/lib/trophies-db';
import { COMPLEX_ABILITIES, type ComplexCardAbilityId } from '@/lib/complex-mode/rules';
import type { ElementType, Rarity } from '@/lib/beast-db';
import type { TrophyMachine } from '@/components/trophies-ui';
import type { CommunityGoalRewardOption } from '@/lib/community-goal-db';

type RewardKind = 'card' | 'trophy';
type CreatedReward = { kind: RewardKind; option: CommunityGoalRewardOption };

export function AdminCommunityGoalRewardCreator({ kind, onCreated, onCancel }: {
  kind: RewardKind;
  onCreated: (reward: CreatedReward) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [species, setSpecies] = useState('');
  const [element, setElement] = useState<ElementType>('Air');
  const [power, setPower] = useState('5');
  const [rarity, setRarity] = useState<Rarity>('common');
  const [ability, setAbility] = useState<ComplexCardAbilityId>(COMPLEX_ABILITIES[0].id);
  const [machines, setMachines] = useState<TrophyMachine[]>([]);
  const [machineId, setMachineId] = useState('');
  const [machineError, setMachineError] = useState('');
  const [loadingMachines, setLoadingMachines] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [cropSource, setCropSource] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (kind !== 'trophy') return;
    let active = true;
    setLoadingMachines(true);
    setMachineError('');
    loadAdminTrophyMachines().then(entries => {
      if (!active) return;
      setMachines(entries);
      setMachineId(current => entries.some(entry => entry.id === current)
        ? current
        : entries.find(entry => entry.active)?.id ?? entries[0]?.id ?? '');
    }).catch(cause => {
      if (active) setMachineError(cause instanceof Error ? cause.message : 'Could not load Trophy Machines.');
    }).finally(() => { if (active) setLoadingMachines(false); });
    return () => { active = false; };
  }, [kind]);

  const chooseArt = (selected?: File) => {
    if (!selected) return;
    const validation = validateArt(selected);
    if (validation) { setError(validation); return; }
    setError('');
    setCropSource(selected);
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) { setError('Enter a name for this reward.'); return; }
    if (!file) { setError(kind === 'trophy' ? 'Upload and crop the trophy artwork first.' : 'Upload and crop the card artwork first.'); return; }
    if (kind === 'trophy' && !machineId) { setError('Choose a Trophy Machine for this reward.'); return; }

    setBusy(true);
    setError('');
    let uploadedPath: string | null = null;
    try {
      uploadedPath = await uploadSharedArt(file);
      if (kind === 'card') {
        const created = await adminCreateAnimal({
          name: trimmedName,
          element,
          power: Number(power),
          rarity,
          exclusive: true,
          complex_ability_id: ability,
          ...(species.trim() ? { species: species.trim() } : {}),
        });
        if (!created.identity) throw new Error('The exclusive card was created, but its catalog identity was not returned. Search the reward list before trying again.');
        try {
          await adminSetArt(created.identity, uploadedPath);
          uploadedPath = null;
        } catch (cause) {
          invalidateAdminCatalog();
          let savedPath: string | null = null;
          try {
            const current = await adminCatalogFiltered('animal', trimmedName, 1);
            savedPath = current.entries.find(entry => entry.identity === created.identity)?.shared_image_path ?? null;
          } catch {
            uploadedPath = null;
            throw new Error(`The exclusive card was created, but the artwork save could not be confirmed. Its upload was preserved. Search for "${trimmedName}" and check its art before retrying. ${cause instanceof Error ? cause.message : String(cause)}`);
          }
          if (savedPath === uploadedPath) uploadedPath = null;
          else throw new Error(`The exclusive card was created, but its artwork could not be confirmed. Search for "${trimmedName}" before retrying. ${cause instanceof Error ? cause.message : String(cause)}`);
        }
        const id = created.id ?? created.identity.replace(/^animal:/, '');
        onCreated({ kind, option: { id, name: trimmedName, rarity, power: Number(power) } });
        return;
      }

      let created;
      try {
        created = await saveAdminTrophy({
          machine_id: machineId,
          name: trimmedName,
          image_path: uploadedPath,
          active: true,
        });
      } catch (saveError) {
        let entries;
        try {
          entries = await import('@/lib/trophies-db').then(module => module.loadAdminTrophyCatalog(machineId));
        } catch {
          uploadedPath = null;
          throw new Error(`The trophy save could not be confirmed. Its uploaded artwork was preserved. Search the trophy catalog before retrying. ${saveError instanceof Error ? saveError.message : String(saveError)}`);
        }
        const existing = entries.find(entry => entry.name === trimmedName && entry.image_path === uploadedPath);
        if (!existing) throw saveError;
        created = existing;
      }
      uploadedPath = null;
      onCreated({ kind, option: { id: created.id, name: created.name } });
    } catch (cause) {
      if (uploadedPath) {
        try { await discardFreshUpload(uploadedPath); }
        catch { /* Preserve the save error; unreferenced uploads can be cleaned up later. */ }
      }
      setError(cause instanceof Error ? cause.message : 'The reward could not be created.');
    } finally {
      setBusy(false);
    }
  };

  const isCard = kind === 'card';
  return <>
    <section className="community-admin-variant-create" data-testid={`community-goal-create-${kind}`}>
      <div className="community-admin-variant-create-copy">
        <strong>{isCard ? 'Create an exclusive card here' : 'Create a trophy here'}</strong>
        <span>{isCard
          ? 'Create a reward-only animal card, add its shared artwork, and select it for this goal.'
          : 'Create an active shared trophy, add its artwork, and select it for this goal.'}</span>
      </div>
      <form className="community-admin-variant-create-fields" onSubmit={event => void create(event)}>
        <label className="community-admin-field">
          <span>{isCard ? 'Card name' : 'Trophy name'}</span>
          <input value={name} maxLength={isCard ? 60 : 80} onChange={event => setName(event.target.value)} required data-testid={`community-goal-new-${kind}-name`} />
        </label>
        {isCard ? <>
          <label className="community-admin-field">
            <span>Species (optional)</span>
            <input value={species} maxLength={60} onChange={event => setSpecies(event.target.value)} />
          </label>
          <label className="community-admin-field">
            <span>Element</span>
            <select value={element} onChange={event => setElement(event.target.value as ElementType)}>
              {(['Air', 'Water', 'Earth'] as const).map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label className="community-admin-field">
            <span>Power</span>
            <input type="number" min="0" max="10" step="1" value={power} onChange={event => setPower(event.target.value)} required />
          </label>
          <label className="community-admin-field">
            <span>Rarity</span>
            <select value={rarity} onChange={event => setRarity(event.target.value as Rarity)}>
              {(['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'] as const).map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
            </select>
          </label>
          <div className="community-admin-full"><ComplexAbilityPicker label="Complex Mode ability" value={ability} onChange={setAbility} disabled={busy} /></div>
        </> : <label className="community-admin-field">
          <span>Trophy Machine</span>
          <select value={machineId} onChange={event => setMachineId(event.target.value)} disabled={loadingMachines || busy} required>
            <option value="">{loadingMachines ? 'Loading machines…' : 'Choose a machine'}</option>
            {machines.map(machine => <option key={machine.id} value={machine.id}>{machine.name}{machine.active ? '' : ' · Inactive'}</option>)}
          </select>
          {machineError && <small role="alert">{machineError}</small>}
        </label>}
        <div className="community-admin-field community-admin-full">
          <span>{isCard ? 'Card artwork' : 'Trophy artwork'}</span>
          <div className="community-admin-art-pick">
            {file && <span className="row-sub">{file.name} · {(file.size / 1048576).toFixed(2)} MB</span>}
            <label className="btn ghost">
              <ImagePlus size={15} />{file ? 'Replace art' : 'Upload art'}
              <input type="file" hidden accept={ART_TYPES.join(',')} disabled={busy} onChange={event => {
                const selected = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                chooseArt(selected);
              }} data-testid={`community-goal-new-${kind}-art`} />
            </label>
            {file && <button type="button" className="btn ghost" disabled={busy} onClick={() => setFile(null)}><Trash2 size={15} />Remove</button>}
          </div>
          <small>Upload a still image and crop it to a square before creating this reward.</small>
        </div>
        {error && <div className="notice error community-admin-full" role="alert" data-testid={`community-goal-create-${kind}-error`}>{error}</div>}
        <div className="community-admin-variant-create-actions">
          <button type="button" className="btn ghost" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="submit" className="btn" disabled={busy || (kind === 'trophy' && (loadingMachines || !machineId)) || !file}>
            <Plus size={15} />{busy ? 'Creating…' : isCard ? 'Create exclusive card' : 'Create trophy'}
          </button>
        </div>
      </form>
    </section>
    {cropSource && <QuickArtDialog
      entry={{ name: name.trim() || (isCard ? 'New exclusive card' : 'New trophy'), category: isCard ? 'Animal' : 'Trophy' }}
      file={cropSource}
      close={() => setCropSource(null)}
      done={() => setCropSource(null)}
      onSave={async cropped => { setFile(cropped); }}
      outputFormat="image/webp"
      saveLabel="Use cropped image"
      contextLabel={isCard ? 'Exclusive card artwork' : 'Trophy artwork'}
      successMessage="Cropped artwork ready."
      footerNote="The square crop is staged locally and uploads only when you create the reward."
    />}
  </>;
}
