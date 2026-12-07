import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Search } from 'lucide-react';
import { COMPLEX_ABILITIES_ALPHABETICAL, type ComplexCardAbilityId } from '@/lib/complex-mode/rules';
import { complexAbilityMatchesQuery } from '@/lib/complex-mode/ability-search';
import './complex-ability-picker.css';

type Props = {
  label: string;
  value: ComplexCardAbilityId;
  onChange: (value: ComplexCardAbilityId) => void;
  disabled?: boolean;
  testId?: string;
};

function abilityLimitLabels(ability: typeof COMPLEX_ABILITIES_ALPHABETICAL[number]) {
  return [
    'deckLimit' in ability ? `Deck limit: ${ability.deckLimit}` : null,
    'laneLimit' in ability ? `Lane limit: ${ability.laneLimit}` : null,
  ].filter((label): label is string => Boolean(label));
}

export function ComplexAbilityPicker({ label, value, onChange, disabled = false, testId = 'complex-ability-picker' }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const standardAbilities = COMPLEX_ABILITIES_ALPHABETICAL.filter((item) => !('fakimalOnly' in item && item.fakimalOnly));
  const ability = standardAbilities.find((item) => item.id === value);
  const abilityLabel = value === 'none' ? 'No ability' : ability?.name ?? value;
  const filtered = standardAbilities.filter((item) => complexAbilityMatchesQuery(item, query));

  const close = () => {
    setOpen(false);
    setQuery('');
  };
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open]);
  useEffect(() => {
    if (open) wasOpen.current = true;
    else if (wasOpen.current) {
      wasOpen.current = false;
      triggerRef.current?.focus();
    }
  }, [open]);

  if (typeof document === 'undefined') return <button ref={triggerRef} type="button" disabled={disabled}>{abilityLabel}</button>;
  return <>
    <div className="complex-ability-picker-field">
      <span className="complex-ability-picker-label">{label}</span>
      <button
        ref={triggerRef}
        type="button"
        className="select complex-ability-picker-trigger"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        data-testid={testId}
      >
        <span>{abilityLabel}</span><span aria-hidden="true">⌄</span>
      </button>
    </div>
    {open && createPortal(<div className="complex-ability-picker-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <section className="complex-ability-picker-dialog" role="dialog" aria-modal="true" aria-labelledby={`${testId}-title`} data-testid={`${testId}-dialog`}>
        <header className="complex-ability-picker-header">
          <button type="button" className="complex-ability-picker-back" onClick={close} aria-label="Back to the previous screen">
            <ArrowLeft size={17} />Back
          </button>
          <h2 id={`${testId}-title`}>Choose a Complex Mode ability</h2>
        </header>
        <p className="complex-ability-picker-hint">Each ability’s description and any deck or lane limits are shown below.</p>
        <label className="complex-ability-picker-search">
          <Search size={16} aria-hidden="true" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search abilities" aria-label="Search abilities" data-testid={`${testId}-search`} />
        </label>
        <div className="complex-ability-picker-list" data-testid={`${testId}-options`}>
          {(!query.trim() || 'no ability'.includes(query.trim().toLocaleLowerCase())) && <button
            type="button"
            className={`complex-ability-picker-option${value === 'none' ? ' is-selected' : ''}`}
            onClick={() => {
              onChange('none');
              close();
            }}
            aria-pressed={value === 'none'}
            data-testid={`${testId}-option-none`}
          >
            <span className="complex-ability-picker-option-heading"><strong>No ability</strong>{value === 'none' && <Check size={18} aria-hidden="true" />}</span>
            <span className="complex-ability-picker-option-description">This card has no Complex Mode ability.</span>
          </button>}
          {filtered.map((item) => <button
            key={item.id}
            type="button"
            className={`complex-ability-picker-option${item.id === value ? ' is-selected' : ''}`}
            onClick={() => {
              onChange(item.id);
              close();
            }}
            aria-pressed={item.id === value}
            data-testid={`${testId}-option-${item.id}`}
          >
            <span className="complex-ability-picker-option-heading"><strong>{item.name}</strong>{item.id === value && <Check size={18} aria-hidden="true" />}</span>
            <span className="complex-ability-picker-option-description">{item.description}</span>
            {abilityLimitLabels(item).length > 0 && <span className="complex-ability-picker-limits">
              {abilityLimitLabels(item).map((limit) => <span key={limit}>{limit}</span>)}
            </span>}
          </button>)}
          {!filtered.length && <p className="complex-ability-picker-empty">No abilities match that search.</p>}
        </div>
      </section>
    </div>, document.body)}
  </>;
}
