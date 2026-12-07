import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ScrollText } from 'lucide-react';
import { lockPageScroll } from '@/lib/page-scroll-lock';
import './complex-match-log-dialog.css';

export type ComplexMatchLogEntry = { id: string; text: string; details: string[] };
export type ComplexMatchLogTurn = { turn: number; title: string; entries: ComplexMatchLogEntry[] };

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const DETAIL_LABELS = new Set(['Power', 'Ability', 'Effect', 'Lanes']);

export function ComplexMatchLogDialog({ log, fallbackEvents, currentTurn, onClose }: {
  log: ComplexMatchLogTurn[] | undefined;
  fallbackEvents: string[];
  currentTurn: number;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const releaseScrollLock = lockPageScroll();
    dialogRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onCloseRef.current(); return; }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (active === last || !dialogRef.current.contains(active))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      releaseScrollLock();
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, []);

  const hasServerLog = Array.isArray(log);
  const turns = hasServerLog ? [...log].sort((a, b) => b.turn - a.turn) : [];
  const usingFallback = !hasServerLog && fallbackEvents.length > 0;
  const isEmpty = hasServerLog ? turns.every((turn) => !turn.entries.length) : !usingFallback;

  return createPortal(<div className="cml-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={dialogRef} className="cml-dialog" role="dialog" aria-modal="true" aria-labelledby="cml-title" aria-describedby="cml-sub" data-testid="dialog-complex-match-log">
      <header className="cml-head">
        <button type="button" className="btn secondary cml-close" onClick={onClose} data-autofocus aria-label="Close match log and return to match" data-testid="button-close-match-log"><ArrowLeft size={15} aria-hidden="true" />Back</button>
        <div className="cml-heading">
          <span className="cml-heading-icon" aria-hidden="true"><ScrollText size={22} /></span>
          <div>
            <span className="eyebrow">Turn {currentTurn} · newest first</span>
            <h2 id="cml-title">Match log</h2>
          </div>
        </div>
        <p id="cml-sub" className="cml-sub">Each play shows its lane and Power. Effect lines show what changed.</p>
      </header>
      <div className="cml-body" tabIndex={0} aria-label="Match log entries" data-testid="list-match-log">
        {isEmpty && <div className="cml-empty" data-testid="text-match-log-empty">
          <span className="cml-empty-mark" aria-hidden="true"><ScrollText size={24} /></span>
          <strong>Nothing resolved yet</strong>
          <p>After the first turn, plays, Power changes, and ability effects appear here.</p>
        </div>}
        {usingFallback && <>
          <p className="cml-note" role="note" data-testid="text-match-log-limited">Detailed history is not available for this match. Showing recent events only; older records may be missing.</p>
          <section className="cml-turn" aria-labelledby="cml-turn-recent">
            <h3 id="cml-turn-recent" className="cml-turn-head"><span className="cml-turn-badge">Recent</span><span>Latest events</span></h3>
            <ol className="cml-entries">
              {fallbackEvents.map((text, index) => <li key={`${index}-${text}`} className="cml-entry" data-testid={`row-match-log-fallback-${index}`}><p className="cml-entry-text">{text}</p></li>)}
            </ol>
          </section>
        </>}
        {!isEmpty && hasServerLog && turns.map((turn) => <section key={turn.turn} className={`cml-turn${turn.turn === 0 ? ' is-setup' : ''}`} aria-labelledby={`cml-turn-${turn.turn}`} data-testid={`group-match-log-turn-${turn.turn}`}>
          <h3 id={`cml-turn-${turn.turn}`} className="cml-turn-head">
            <span className="cml-turn-badge">{turn.turn === 0 ? 'Setup' : `Turn ${turn.turn}`}</span>
            <span>{turn.title}</span>
          </h3>
          {turn.entries.length
            ? <ol className="cml-entries">
                {turn.entries.map((entry) => <li key={entry.id} className="cml-entry" data-testid={`row-match-log-${entry.id}`}>
                  <p className="cml-entry-text">{entry.text}</p>
                  {entry.details.length > 0 && <ul className="cml-details">
                    {entry.details.map((detail, index) => {
                      const separator = detail.indexOf(' · ');
                      const label = separator > 0 ? detail.slice(0, separator) : '';
                      const value = separator > 0 ? detail.slice(separator + 3) : detail;
                      const isLabeled = DETAIL_LABELS.has(label);
                      return <li key={index} className={isLabeled ? `cml-detail-row is-${label.toLowerCase()}` : undefined}>
                        {isLabeled && <span className="cml-detail-label">{label}</span>}
                        <span>{value}</span>
                      </li>;
                    })}
                  </ul>}
                </li>)}
              </ol>
            : <p className="cml-turn-empty">No recorded interactions this turn.</p>}
        </section>)}
      </div>
    </section>
  </div>, document.body);
}
