import { COMPLEX_ABILITIES_ALPHABETICAL } from '@/lib/complex-mode/rules';

export function RaidComplexAbilityPicker({
  value,
  onChange,
  testId,
  label = 'Complex Mode ability',
  disabled = false,
}: {
  value?: string | null;
  onChange: (abilityId: string | null) => void;
  testId: string;
  label?: string;
  disabled?: boolean;
}) {
  const selected = COMPLEX_ABILITIES_ALPHABETICAL.find((ability) => ability.id === value);
  return <div className="field">
    <label htmlFor={testId}>{label}</label>
    <select
      id={testId}
      className="select"
      value={value ?? ''}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value || null)}
      data-testid={testId}
    >
      <option value="">Automatic default</option>
      <option value="none">No ability</option>
      {COMPLEX_ABILITIES_ALPHABETICAL.map((ability) => <option key={ability.id} value={ability.id}>{ability.name}</option>)}
    </select>
    <p className="row-sub">{value === 'none' ? 'This standalone variant will have no Complex Mode ability.' : selected?.description ?? 'Automatic default assigns the usual Complex Mode ability for this card.'}</p>
  </div>;
}
