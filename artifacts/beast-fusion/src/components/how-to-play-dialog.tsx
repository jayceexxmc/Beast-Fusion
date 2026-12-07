import { useEffect, useRef } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link } from 'wouter';
import { WELCOME_SECTIONS, WELCOME_SIGNOFF, WELCOME_TITLE } from '@/lib/welcome-guide';
import './bf-modal.css';

export function HowToPlayContent({ onNavigate }: { onNavigate?: () => void } = {}) {
  return <>
    <p className="notice" data-testid="text-howto-wiki-note">Check out the <Link href="/wiki" className="text-link" onClick={onNavigate} data-testid="link-howto-wiki">Wiki hub</Link> for more information about the game.</p>
    <ul className="howto-sections">
      {WELCOME_SECTIONS.map((s) => <li key={s.title}>
        <h3>{s.title}</h3>
        <p>{s.body}</p>
        {'modes' in s && <ul className="howto-mode-list">{s.modes.map((mode) => <li key={mode}>{mode}</li>)}</ul>}
        <div className="howto-media" role="group" aria-label={`${s.title} media`}>
          {'video' in s && <figure className="howto-shot howto-video-shot">
            <video src={s.video.src} aria-label={s.video.alt} controls autoPlay loop muted playsInline preload="metadata">
              Your browser does not support embedded video.
            </video>
            <figcaption>{s.video.caption}</figcaption>
          </figure>}
          {s.screenshots.map((shot) => {
            const isLandscape = 'orientation' in shot && shot.orientation === 'landscape';
            return <figure className={`howto-shot${isLandscape ? ' howto-shot-landscape' : ''}`} key={shot.src}>
              <a href={shot.src} target="_blank" rel="noopener noreferrer" aria-label={`Open full-size screenshot: ${shot.caption}`}>
                <img src={shot.src} alt={shot.alt} width={isLandscape ? 1400 : 540} height={isLandscape ? 788 : 880} loading="lazy" decoding="async" />
              </a>
              <figcaption>{shot.caption}</figcaption>
            </figure>;
          })}
        </div>
      </li>)}
    </ul>
    <p className="howto-signoff">{WELCOME_SIGNOFF}</p>
  </>;
}

export function HowToPlayDialog({ onClose, busy, error }: { onClose: () => void; busy: boolean; error: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => { if (d?.open) d.close(); prev?.focus?.(); };
  }, []);

  const onCancel = (e: React.SyntheticEvent) => { e.preventDefault(); if (!busyRef.current) closeRef.current(); };

  return <dialog ref={ref} className="bf-modal" aria-labelledby="howto-title" onCancel={onCancel} data-testid="dialog-how-to-play">
    <div className="bf-modal-panel panel">
      <div className="bf-modal-head">
        <h2 id="howto-title">{WELCOME_TITLE}</h2>
        <button type="button" className="btn secondary" aria-label="Back to hub" disabled={busy} onClick={() => onClose()} data-testid="button-howto-x"><ArrowLeft aria-hidden="true" />Back</button>
      </div>
      <div className="bf-modal-body" tabIndex={0}><HowToPlayContent onNavigate={onClose} /></div>
      <div className="bf-modal-foot">
        {error && <div className="notice error" role="alert">{error}</div>}
        <button type="button" className="btn" disabled={busy} onClick={() => onClose()} autoFocus data-testid="button-howto-close">
          {busy ? 'Saving...' : error ? 'Retry and close' : 'Let\u2019s play'}
        </button>
      </div>
    </div>
  </dialog>;
}
