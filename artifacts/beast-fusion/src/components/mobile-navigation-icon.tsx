import { useId } from 'react';
import type { LucideIcon } from 'lucide-react';

/** Decorative mobile-only artwork; the navigation link supplies its accessible name. */
export function MobileNavigationIcon({ href, fallback: Fallback }: { href: string; fallback: LucideIcon }) {
  const gradientId = useId().replaceAll(':', '');
  const common = { fill: 'none', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true as const, focusable: false as const };

  if (href === '/') return <svg {...common} viewBox="0 0 24 24" data-nav-art="home">
    <defs><linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stopColor="#5eead4" /><stop offset="45%" stopColor="#82e6a0" /><stop offset="100%" stopColor="#6cbaff" />
    </linearGradient></defs>
    <path stroke={`url(#${gradientId})`} d="M22 12h-4l-3 9L9 3l-3 9H2" />
  </svg>;

  if (href === '/bible') return <svg {...common} viewBox="0 -2 24 28" stroke="currentColor" data-nav-art="bible">
    <g className="mobile-nav-bible-rays" stroke="#ffe39c" strokeWidth="1.5">
      <path d="M12 3V-1M6 4 4 1M18 4l2-3M3 7 0 5M21 7l3-2" />
    </g>
    <path d="M12 11c-3-3-6-3-10-2v12c4-1 7-1 10 2 3-3 6-3 10-2V9c-4-1-7-1-10 2Zm0 0v12" />
    <path d="M5 12c1.5-.2 2.5 0 4 1M15 13c1.5-1 2.5-1.2 4-1" strokeWidth="1.3" />
  </svg>;

  if (href === '/minigames/care') return <svg {...common} viewBox="0 0 24 24" data-nav-art="care">
    <path data-care-heart="" fill="#d76498" stroke="#ffb0d3" strokeWidth="1.2"
      d="M12 22 3.5 13.5C-3 7 5-1 12 5.5 19-1 27 7 20.5 13.5Z" />
    <g data-care-paw="" fill="#ffffff" stroke="#76314f" strokeWidth="1.2" paintOrder="stroke fill"
      transform="translate(-1.2 -1.2) scale(1.1)">
      <ellipse cx="8.5" cy="9" rx="1.3" ry="1.7" transform="rotate(-20 8.5 9)" />
      <ellipse cx="15.5" cy="9" rx="1.3" ry="1.7" transform="rotate(20 15.5 9)" />
      <ellipse cx="5.7" cy="12.4" rx="1.1" ry="1.5" transform="rotate(-30 5.7 12.4)" />
      <ellipse cx="18.3" cy="12.4" rx="1.1" ry="1.5" transform="rotate(30 18.3 12.4)" />
      <path d="M8.7 14.4c1.8-3 4.8-3 6.6 0l1.1 1.8c1.5 2.8-1 3.9-3.2 2.6a2.5 2.5 0 0 0-2.4 0c-2.2 1.3-4.7.2-3.2-2.6Z" />
    </g>
  </svg>;

  if (href === '/raid') return <svg {...common} viewBox="0 0 28 28" data-nav-art="raid">
    <defs><linearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stopColor="#ff493e" /><stop offset="45%" stopColor="#ff9a38" /><stop offset="100%" stopColor="#f44b27" />
    </linearGradient></defs>
    <path data-raid-fire="" stroke={`url(#${gradientId})`} strokeWidth="1.7"
      style={{ filter: 'drop-shadow(0 0 1px #ff693c88)' }}
      d="M7 30C-1 28-4 21-1 14l2 4C-1 11 4 7 3 2l5 4C8 0 10-3 14-5c-1 6 5 7 6 12l4-4c0 5 4 8 3 14l3-4c4 10-2 17-9 17Z" />
    <g stroke="currentColor" strokeWidth="1.8">
      <path fill="#203a32" d="m6 14 4 4 4-7 4 7 4-4-2 9H8Z" />
      <path d="M9 25h10" />
    </g>
  </svg>;

  if (href === '/history') return <svg {...common} viewBox="0 0 24 24" data-nav-art="history">
    <circle cx="12" cy="12" r="9" stroke="currentColor" />
    <path d="M12 6v6h4" stroke="#c99461" strokeWidth="2.4" />
    <circle cx="12" cy="12" r="1.2" fill="#c99461" />
  </svg>;

  if (href === '/fusion') return <svg {...common} viewBox="0 0 24 24" data-nav-art="fusion">
    <defs><linearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stopColor="#ff7e8b" /><stop offset="18%" stopColor="#ffb96c" />
      <stop offset="35%" stopColor="#ffe66f" /><stop offset="52%" stopColor="#7ee6a5" />
      <stop offset="69%" stopColor="#7bcaff" /><stop offset="85%" stopColor="#bda0ff" />
      <stop offset="100%" stopColor="#ffa0d7" />
    </linearGradient></defs>
    <g stroke={`url(#${gradientId})`}>
      <path strokeWidth="1.6" opacity=".9" d="M6.2 3h11.6M8 5h8M8 9h8M6 12h12M8 15h8M8 19h8M6.2 21h11.6" />
      <path strokeWidth="2.2" d="M6 2c0 5 12 5 12 10s-12 5-12 10M18 2c0 5-12 5-12 10s12 5 12 10" />
    </g>
  </svg>;

  if (href === '/minigames') return <svg {...common} viewBox="0 0 24 24" data-nav-art="minigames">
    <rect x="10" y="3" width="11" height="11" rx="2" fill="#16394e" stroke="#80bfff" />
    <rect x="3" y="10" width="11" height="11" rx="2" fill="#542a2e" stroke="#ff8585" />
    <g fill="#fff" stroke="none">
      <circle cx="13.5" cy="6.5" r=".9" /><circle cx="17.5" cy="10.5" r=".9" />
      <circle cx="6.5" cy="13.5" r=".9" /><circle cx="8.5" cy="15.5" r=".9" /><circle cx="10.5" cy="17.5" r=".9" />
    </g>
  </svg>;

  // Crossed-sword geometry follows Lucide's Swords icon (ISC license).
  if (href === '/play') return <svg {...common} viewBox="0 0 24 24" stroke="currentColor" data-nav-art="battle">
    <polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5" />
    <polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5" />
    <g stroke="#c99461" data-sword-hilts="">
      <path d="m13 19 6-6m-3 3 4 4m-1 1 2-2M5 14l4 4m-2-1-3 3m-1-1 2 2" />
    </g>
  </svg>;

  return <Fallback aria-hidden="true" />;
}
