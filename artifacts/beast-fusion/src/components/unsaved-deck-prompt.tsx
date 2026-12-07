import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, X } from 'lucide-react';
import { lockPageScroll } from '@/lib/page-scroll-lock';
import './unsaved-deck-prompt.css';

type Props = {
  open: boolean;
  busy: boolean;
  canSave: boolean;
  error?: string;
  onSave: () => void;
  onDismiss: () => void;
};

export function UnsavedDeckPrompt({ open, busy, canSave, error, onSave, onDismiss }: Props) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    return lockPageScroll();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    closeButtonRef.current?.focus({ preventScroll: true });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onDismiss]);

  if (!open) return null;

  return createPortal(<div className="unsaved-deck-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onDismiss(); }}>
    <section className="unsaved-deck-dialog" role="alertdialog" aria-modal="true" aria-labelledby="unsaved-deck-title" aria-describedby="unsaved-deck-description" data-testid="dialog-unsaved-deck">
      <header className="unsaved-deck-heading">
        <span className="unsaved-deck-icon"><AlertTriangle size={20} /></span>
        <div>
          <span className="unsaved-deck-kicker">Deck changes</span>
          <h2 id="unsaved-deck-title">Your deck isn’t saved</h2>
        </div>
        <button ref={closeButtonRef} type="button" className="unsaved-deck-close" onClick={onDismiss} aria-label="Close warning" data-testid="button-close-unsaved-deck"><X size={18} /></button>
      </header>
      <p id="unsaved-deck-description">If you start a match or leave now, these deck changes won’t be saved. Save them here, or close this warning to decide what to do next.</p>
      {!canSave && <p className="unsaved-deck-error" role="status">This deck can’t be saved yet. Fix its card count or deck rules first.</p>}
      {error && <p className="unsaved-deck-error" role="alert" data-testid="text-unsaved-deck-error">{error}</p>}
      <div className="unsaved-deck-actions">
        <button type="button" className="btn secondary" onClick={onDismiss} data-testid="button-dismiss-unsaved-deck">Close warning</button>
        <button type="button" className="btn" onClick={onSave} disabled={busy || !canSave} data-testid="button-save-unsaved-deck">
          {busy ? 'Saving…' : <>Save and continue<Check size={15} /></>}
        </button>
      </div>
    </section>
  </div>, document.body);
}
