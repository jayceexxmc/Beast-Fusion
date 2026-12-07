import { useEffect, useRef, useState, type ReactNode, type KeyboardEvent, type PointerEvent } from 'react';
import { ArrowLeft, Maximize2 } from 'lucide-react';
import { SpecimenCard, type SpecimenLike } from '@/components/specimen-card';
import { CardArtReportButton } from '@/components/card-art-report-button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { ALL_COMPLEX_ABILITIES } from '@/lib/complex-mode/rules';
import './reward-card-preview.css';

export function RewardCardAbilityName({ name }: { name: string }) {
  return <div className="reward-card-ability-name">
    <span>Ability</span>
    <strong>{name}</strong>
  </div>;
}

export function RewardCardPreview({
  item,
  children,
  largePreview,
  className = '',
  testId = 'button-reward-card-preview',
  disabled = false,
  holdToOpen = false,
  autoOpen = false,
  showComplexAbilityFooter = false,
  showFinishStamp = false,
  showHint = true,
  cardAbilityName,
  previewLabel,
  afterPreview,
  onTap,
  onRevealAnimationEnd,
  onDialogOpenChange,
}: {
  item: SpecimenLike;
  children: ReactNode;
  largePreview?: ReactNode;
  className?: string;
  testId?: string;
  disabled?: boolean;
  holdToOpen?: boolean;
  autoOpen?: boolean;
  showComplexAbilityFooter?: boolean;
  showFinishStamp?: boolean;
  showHint?: boolean;
  cardAbilityName?: string;
  previewLabel?: ReactNode;
  afterPreview?: ReactNode;
  onTap?: () => void;
  onRevealAnimationEnd?: () => void;
  onDialogOpenChange?: (open: boolean) => void;
}) {
  const [openedOnce, setOpenedOnce] = useState(false);
  const [holdOpen, setHoldOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const complexAbility = showComplexAbilityFooter
    ? ALL_COMPLEX_ABILITIES.find((ability) => ability.id === item.complex_ability_id)
    : undefined;
  const cardAbilityDetails = cardAbilityName
    ? <RewardCardAbilityName name={cardAbilityName} />
    : undefined;
  const holdTimer = useRef<number | null>(null);
  const held = useRef(false);
  useEffect(() => {
    if (!autoOpen) return;
    setOpenedOnce(true);
    setDialogOpen(true);
  }, [autoOpen, item.id]);
  const clearHoldTimer = () => {
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
    holdTimer.current = null;
  };
  const startHold = (event: PointerEvent<HTMLButtonElement>) => {
    if (!holdToOpen || (event.pointerType === 'mouse' && event.button !== 0)) return;
    held.current = false;
    clearHoldTimer();
    holdTimer.current = window.setTimeout(() => {
      held.current = true;
      setHoldOpen(true);
      setOpenedOnce(true);
    }, 500);
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (holdToOpen) {
        setOpenedOnce(true);
        setHoldOpen(true);
      } else {
        event.currentTarget.click();
      }
    }
  };

  const trigger = <button
    type="button"
    className={`reward-card-preview-trigger ${className}`}
    disabled={disabled}
    aria-label={holdToOpen ? `${item.name}. Tap to continue; hold to view larger` : `View ${item.name} card larger`}
    aria-disabled={disabled || undefined}
    data-testid={testId}
    onKeyDown={handleKeyDown}
    onPointerDown={holdToOpen && !disabled ? startHold : undefined}
    onPointerUp={holdToOpen && !disabled ? clearHoldTimer : undefined}
    onPointerCancel={holdToOpen && !disabled ? clearHoldTimer : undefined}
    onPointerLeave={holdToOpen && !disabled ? clearHoldTimer : undefined}
    onContextMenu={holdToOpen ? (event) => event.preventDefault() : undefined}
    onAnimationEnd={(event) => {
      if (event.target === event.currentTarget) onRevealAnimationEnd?.();
    }}
    onClick={holdToOpen && !disabled ? (event) => {
      event.preventDefault();
      clearHoldTimer();
      if (held.current) {
        held.current = false;
        return;
      }
      onTap?.();
    } : undefined}
  >
    {children}
    {showHint && <span className="reward-card-preview-hint"><Maximize2 size={12} aria-hidden="true" /> {holdToOpen ? 'Hold to view larger' : 'Tap to view larger'}</span>}
  </button>;

  return <Dialog
    open={holdToOpen ? holdOpen : dialogOpen}
    onOpenChange={(open) => {
      if (open) setOpenedOnce(true);
      if (holdToOpen) setHoldOpen(open);
      else setDialogOpen(open);
      onDialogOpenChange?.(open);
    }}
  >
    {holdToOpen ? trigger : <DialogTrigger asChild>{trigger}</DialogTrigger>}
    <DialogContent
      className="reward-card-preview-dialog"
      overlayClassName="reward-card-preview-overlay"
      showBackButton={false}
      data-testid="dialog-reward-card-preview"
    >
      <DialogHeader className="reward-card-preview-header">
        <div className="reward-card-preview-heading">
          <DialogTitle className="reward-card-preview-title">{item.name}</DialogTitle>
          <DialogDescription className="reward-card-preview-description">{item.element}{item.secondary_element ? ` + ${item.secondary_element}` : ''} element · Power {item.power}. Close this preview to return to your rewards.</DialogDescription>
        </div>
        <DialogClose asChild>
          <button type="button" className="reward-card-preview-back"><ArrowLeft size={16} aria-hidden="true" /> Back</button>
        </DialogClose>
      </DialogHeader>
      <div className="reward-card-preview-large">
         {previewLabel}
         {largePreview ?? <SpecimenCard item={item} details={cardAbilityDetails} showFinishStamp={showFinishStamp} testId={`large-preview-${item.id}`} alwaysShowEffects particleRevealToken={openedOnce ? `preview:${item.id}:${item.cosmetics?.particle ?? ''}` : undefined} />}
         <CardArtReportButton card={item} testId={`button-report-card-art-${item.id}`} />
      </div>
      {showComplexAbilityFooter && <footer className="reward-card-preview-ability" data-testid="text-reward-card-complex-ability">
        <span className="reward-card-preview-ability-label">Complex Mode ability</span>
        {complexAbility
          ? <><strong>{complexAbility.name}</strong><p>{complexAbility.description}</p></>
          : <p>No Complex Mode ability is assigned to this card.</p>}
      </footer>}
      {afterPreview}
    </DialogContent>
  </Dialog>;
}
