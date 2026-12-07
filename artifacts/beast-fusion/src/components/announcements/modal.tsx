import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

/** Accessible modal: focus moves in, Tab is trapped, Escape closes, focus returns to the opener. */
export function Modal({ title, onClose, children, wide, testId }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const focusables = () => Array.from(node?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])') ?? []);
    (node?.querySelector<HTMLElement>('[data-autofocus]') ?? focusables()[1] ?? focusables()[0])?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); return; }
      if (e.key !== 'Tab') return;
      const f = focusables(); if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    node?.addEventListener('keydown', key);
    return () => { node?.removeEventListener('keydown', key); opener?.focus?.(); };
  }, []);
  const id = `ann-dlg-${title.replace(/\W+/g, '-').toLowerCase()}`;
  return <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div ref={ref} className={`dialog ann-dialog${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id} data-testid={testId}>
      <div className="dialog-head"><h2 id={id}>{title}</h2>
        <button type="button" className="btn secondary ann-icon" onClick={onClose} aria-label="Back to hub"><ArrowLeft size={15} />Back</button></div>
      {children}
    </div>
  </div>;
}
