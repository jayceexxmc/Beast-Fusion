import type { ElementType } from '@/lib/beast-db';
import type { FusionElements } from '@/lib/fusion-elements';

export function FusionElementFields({ value, available, thirdEnabled, disabled, onChange, testPrefix = 'fusion' }: {
  value: FusionElements; available: ElementType[]; thirdEnabled: boolean; disabled: boolean;
  onChange: (value: FusionElements) => void; testPrefix?: string;
}) {
  const options = (current: string, excluded: string[]) => <>
    {current && !available.includes(current as ElementType) && <option value={current} disabled>{current} · not in the ingredients</option>}
    {available.filter(element => !excluded.includes(element)).map(element => <option key={element} value={element}>{element}</option>)}
  </>;
  return <div data-testid={`${testPrefix}-element-fields`}>
    <label className="field"><span>Choose an element</span><select className="select" disabled={disabled || !available.length} value={value.element} data-testid={`select-${testPrefix}-element`}
      onChange={event => { const element = event.target.value as ElementType; const secondaryElement = value.secondaryElement === element ? '' : value.secondaryElement;
        onChange({ element, secondaryElement, tertiaryElement: secondaryElement && value.tertiaryElement !== element ? value.tertiaryElement : '' }); }}>
      {!available.length && <option value={value.element}>Choose ingredients first</option>}
      {options(available.length ? value.element : '', [])}
    </select></label>
    <label className="field"><span>Optional second element</span><select className="select" disabled={disabled || !available.length} value={value.secondaryElement} data-testid={`select-${testPrefix}-second-element`}
      onChange={event => { const secondaryElement = event.target.value as ElementType | ''; onChange({ ...value, secondaryElement,
        tertiaryElement: secondaryElement && value.tertiaryElement !== secondaryElement ? value.tertiaryElement : '' }); }}>
      <option value="">None · single element</option>{options(value.secondaryElement, [value.element])}
    </select></label>
    {(thirdEnabled || value.tertiaryElement) && <label className="field"><span>Optional third element</span><select className="select" disabled={disabled || (!value.secondaryElement && !value.tertiaryElement)} value={value.tertiaryElement} data-testid={`select-${testPrefix}-third-element`}
      onChange={event => onChange({ ...value, tertiaryElement: event.target.value as ElementType | '' })}>
      <option value="">None · no third element</option>
      {options(value.tertiaryElement, thirdEnabled ? [value.element, value.secondaryElement] : available)}
    </select></label>}
    <p className="row-sub">Elements must come from your ingredients and cannot repeat.
      {thirdEnabled && available.length < 3 ? ' These ingredients do not contain three different elements.' : ''}</p>
  </div>;
}
