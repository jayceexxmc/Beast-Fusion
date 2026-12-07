import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Maximize, Minimize } from 'lucide-react';
import { setGameFullscreenActive } from '@/lib/game-fullscreen-state';
import './game-fullscreen.css';

/** Reparents one stable portal host: boards, inputs, refs and game state never remount. */
const MOBILE_GAME_QUERY = '(max-width: 760px), (max-width: 1000px) and (max-height: 540px)';

export function GameFullscreen({ game, title, scope, children, expandedExtra, expandedBackground, autoExpandOnMobile = false }: {
  game: 'chess' | 'beastdoku' | 'checkers' | 'youknow' | 'blackjack' | 'beast-peggle' | 'word-rush'; title: string; scope: string; children: ReactNode;
  /** Optional controls shown in the toolbar only while expanded (unmounted on close). */
  expandedExtra?: (host: HTMLDivElement, mobile: boolean) => ReactNode;
  /** Optional decorative background mounted inside the full-viewport host. */
  expandedBackground?: ReactNode;
  /** Start active card games in the app's full-viewport mode on phones. */
  autoExpandOnMobile?: boolean;
}) {
  const [mobile, setMobile] = useState(() => window.matchMedia(MOBILE_GAME_QUERY).matches);
  const [host] = useState(() => document.createElement('div'));
  const [expanded, setExpanded] = useState(() => autoExpandOnMobile && window.matchMedia(MOBILE_GAME_QUERY).matches);
  const fullscreenToken = useId();
  const slot = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const nativeEntered = useRef(false);
  const oldScroll = useRef({ left: 0, top: 0 });
  const close = useCallback(() => {
    if (document.fullscreenElement === host) void document.exitFullscreen().catch(() => undefined);
    setExpanded(false);
    requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
  }, [host]);
  useEffect(() => {
    const query = window.matchMedia(MOBILE_GAME_QUERY);
    const update = () => {
      setMobile(query.matches);
      if (autoExpandOnMobile && query.matches) setExpanded(true);
    };
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [autoExpandOnMobile]);
  useEffect(() => {
    if (!expanded) return;
    setGameFullscreenActive(fullscreenToken, true);
    return () => setGameFullscreenActive(fullscreenToken, false);
  }, [expanded, fullscreenToken]);
  useLayoutEffect(() => {
    slot.current?.appendChild(host);
    return () => {
      if (document.fullscreenElement === host) void document.exitFullscreen().catch(() => undefined);
      host.remove();
    };
  }, [host]);
  useLayoutEffect(() => {
    const inlineHeight = host.getBoundingClientRect().height;
    host.className = `gsf-shell gsf-${game} ${scope}${expanded ? ' gsf-expanded' : ''}`;
    host.dataset.testid = expanded ? `fullscreen-${game}` : `fullscreen-shell-${game}`;
    if (expanded) {
      if (slot.current) slot.current.style.minHeight = `${inlineHeight}px`;
      host.setAttribute('role', 'dialog'); host.setAttribute('aria-modal', 'true');
      host.setAttribute('aria-label', `Full-screen ${title}`);
      document.body.appendChild(host);
    } else {
      host.removeAttribute('role'); host.removeAttribute('aria-modal'); host.removeAttribute('aria-label');
      slot.current?.appendChild(host);
      if (slot.current) slot.current.style.minHeight = '';
    }
  }, [expanded, game, host, scope, title]);
  useEffect(() => {
    if (!expanded) return;
    const overflow = document.body.style.overflow;
    const siblings = Array.from(document.body.children).filter((n): n is HTMLElement => n instanceof HTMLElement && n !== host);
    const inert = siblings.map(n => n.inert);
    siblings.forEach(n => { n.inert = true; });
    document.body.style.overflow = 'hidden';
    button.current?.focus({ preventScroll: true });
    const change = () => {
      if (document.fullscreenElement === host) nativeEntered.current = true;
      else if (nativeEntered.current) { nativeEntered.current = false; close(); }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close(); }
      if (e.key !== 'Tab') return;
      const targets = Array.from(host.querySelectorAll<HTMLElement>(
        'button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),[tabindex]',
      )).filter(n => n.tabIndex >= 0 && n.getClientRects().length > 0);
      const first = targets[0], last = targets.at(-1);
      if (!host.contains(document.activeElement)) { e.preventDefault(); first?.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener('fullscreenchange', change);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('fullscreenchange', change); document.removeEventListener('keydown', key);
      siblings.forEach((n, i) => { n.inert = inert[i]; });
      document.body.style.overflow = overflow;
      nativeEntered.current = false;
      window.scrollTo({ ...oldScroll.current, behavior: 'instant' });
    };
  }, [close, expanded, host]);
  const open = () => {
    oldScroll.current = { left: window.scrollX, top: window.scrollY };
    flushSync(() => setExpanded(true));
    if (document.fullscreenEnabled && host.requestFullscreen) {
      // Call synchronously during the click; a rejected/unsupported API keeps the mobile fallback.
      void host.requestFullscreen().catch(() => undefined);
    }
  };
  return <>
    <div ref={slot} className="gsf-slot" />
    {createPortal(<>
      <div className="gsf-frame" data-testid={`fullscreen-frame-${game}`}>
        {expanded ? expandedBackground : null}
        <div className="gsf-toolbar">
          <strong>{title}</strong>
          {expanded && expandedExtra ? <span className="gsf-extra">{expandedExtra(host, mobile)}</span> : null}
          <button ref={button} type="button" className="btn secondary" aria-expanded={expanded}
            aria-label={expanded ? 'Exit full screen' : 'Enter full screen'}
            onClick={expanded ? close : open} data-testid={`button-${game}-${expanded ? 'exit-fullscreen' : 'fullscreen'}`}>
            {expanded ? <Minimize size={17} /> : <Maximize size={17} />}
            {expanded ? 'Exit full screen' : 'Full screen'}
          </button>
        </div>
        <div className="gsf-content">{children}</div>
      </div>
    </>, host)}
  </>;
}
