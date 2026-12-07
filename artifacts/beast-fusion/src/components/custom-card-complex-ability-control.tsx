import { useEffect, useState } from 'react';
import { Check, LoaderCircle, WandSparkles } from 'lucide-react';
import { playerErrorMessage } from '@/lib/player-message';
import {
  loadCustomCardComplexAbilityState,
  setCustomCardComplexAbility,
  type CustomCardAbilityState,
} from '@/lib/custom-card-abilities-db';
import { COMPLEX_ABILITIES } from '@/lib/complex-mode/rules';
import './custom-card-complex-ability-control.css';

const PLAYER_ABILITIES = COMPLEX_ABILITIES;

export function CustomCardComplexAbilityControl({
  cardId,
  onChanged,
}: {
  cardId: string;
  onChanged?: () => void;
}) {
  const [state, setState] = useState<CustomCardAbilityState | null>(null);
  const [abilityId, setAbilityId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setState(null);
    setError('');
    setNotice('');
    void loadCustomCardComplexAbilityState(cardId).then((next) => {
      if (!active) return;
      setState(next);
      setAbilityId(next.complex_ability_id ?? '');
    }).catch((reason) => {
      if (active) setError(playerErrorMessage(reason, 'Could not load this card’s ability setting.'));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [cardId]);

  if (loading) return <section className="custom-card-ability-editor" aria-label="Custom-card ability">
    <span className="row-sub"><LoaderCircle size={14} className="custom-card-ability-spinner" /> Checking ability options…</span>
  </section>;
  if (!state?.can_manage && !error) return null;

  const currentAbility = PLAYER_ABILITIES.find((ability) => ability.id === state?.complex_ability_id);
  const selectedAbility = PLAYER_ABILITIES.find((ability) => ability.id === abilityId);
  const selectedName = abilityId === 'none' ? 'No ability' : selectedAbility?.name;
  const save = async () => {
    if ((!selectedAbility && abilityId !== 'none') || busy || state?.change_used) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const updated = await setCustomCardComplexAbility(cardId, abilityId);
      setState(updated);
      setAbilityId(updated.complex_ability_id ?? '');
      setNotice(`Ability changed to ${selectedName}. This was the card’s one allowed change.`);
      onChanged?.();
    } catch (reason) {
      setError(playerErrorMessage(reason, 'Could not change this card’s ability.'));
    } finally {
      setBusy(false);
    }
  };

  return <section className="custom-card-ability-editor" aria-label="Custom-card ability" data-testid={`panel-custom-card-ability-${cardId}`}>
    <div className="custom-card-ability-editor-copy">
      <strong><WandSparkles size={15} /> Complex Mode ability</strong>
      {state?.change_used
        ? <p>This card’s one-time ability change has been used. Current ability: {state?.complex_ability_id === 'none' ? 'No ability' : currentAbility?.name ?? state?.complex_ability_id ?? 'None'}.</p>
        : <p>{currentAbility ? `Current ability: ${currentAbility.name}. You may change it once.` : 'Choose a supported Complex Mode ability. This card can be changed once.'}</p>}
    </div>
    {!state?.change_used && state?.can_manage && <>
      <label className="field">
        <span>Choose a different ability</span>
        <select
          className="select"
          value={abilityId}
          onChange={(event) => setAbilityId(event.target.value)}
          data-testid={`select-custom-card-ability-${cardId}`}
        >
          <option value="">Choose an ability</option>
          <option value="none">No ability</option>
          {PLAYER_ABILITIES.map((ability) => <option key={ability.id} value={ability.id}>{ability.name}</option>)}
        </select>
      </label>
      {abilityId === 'none' && <div className="custom-card-ability-description"><strong>No ability</strong><p>This card will not have a Complex Mode ability.</p></div>}
      {selectedAbility && <div className="custom-card-ability-description">
        <strong>{selectedAbility.name}</strong>
        <p>{selectedAbility.description}</p>
      </div>}
      <button
        type="button"
        className="btn secondary custom-card-ability-save"
        disabled={busy || (!selectedAbility && abilityId !== 'none') || abilityId === state.complex_ability_id}
        onClick={() => void save()}
        data-testid={`button-save-custom-card-ability-${cardId}`}
      >
        {busy ? <LoaderCircle size={15} className="custom-card-ability-spinner" /> : <Check size={15} />}
        {busy ? 'Saving…' : 'Use one-time change'}
      </button>
    </>}
    {notice && <p className="custom-card-ability-notice" role="status">{notice}</p>}
    {error && <p className="custom-card-ability-error" role="alert">{error}</p>}
  </section>;
}
