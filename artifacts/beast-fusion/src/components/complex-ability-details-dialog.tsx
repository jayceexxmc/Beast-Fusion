import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export type ComplexAbilityChoice = {
  label: string;
  value: string;
  ariaLabel: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
};

export function ComplexAbilityDetailsDialog({
  open,
  onOpenChange,
  abilityName,
  cardName,
  description,
  choice,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  abilityName: string;
  cardName: string;
  description: string;
  choice?: ComplexAbilityChoice;
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent
      className="complex-ability-details-dialog"
      aria-describedby="complex-ability-details-description"
      data-testid="dialog-complex-ability-details"
    >
      <DialogHeader className="complex-ability-details-header">
        <DialogTitle>{abilityName}</DialogTitle>
        <DialogDescription>{cardName} · full ability text and prompts</DialogDescription>
      </DialogHeader>
      <DialogDescription id="complex-ability-details-description" className="complex-ability-details-copy" data-testid="text-complex-ability-details">
        {description}
      </DialogDescription>
      {choice && <label className="complex-ability-details-choice">
        <span>{choice.label}</span>
        <select
          className="select"
          value={choice.value}
          onChange={(event) => choice.onChange(event.currentTarget.value)}
          aria-label={choice.ariaLabel}
          data-testid="select-complex-ability-side-details"
        >
          {choice.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>}
    </DialogContent>
  </Dialog>;
}
