import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, CircleOff, Eye, Lock, X } from 'lucide-react';
import { Link } from 'wouter';
import { AVATAR_BORDER_STYLES, avatarInitials, type AvatarHatStyle, type PlayerAvatarAppearance } from '@/lib/avatar-cosmetics';
import { useAvatarHatStyles } from '@/lib/avatar-hats-db';
import { requireDb } from '@/lib/beast-db';
import './player-avatar.css';
import './leaderboard-profile-links.css';
import { botAvatarFor } from '@/lib/bot-avatars';
import type { LeaderboardGame } from '@/lib/leaderboard-profiles';

type AvatarVars = CSSProperties & { '--pav-ring'?: string; '--pav-glow'?: string; '--pav-hat-size'?: string };
export type PlayerAvatarProps = {
  name: string;
  imageUrl?: string | null;
  borderKey?: string | null;
  hatKey?: string | null;
  reaction?: 'win' | 'loss';
  size?: number;
  className?: string;
  style?: CSSProperties;
  decorative?: boolean;
  bot?: boolean;
  showBotHat?: boolean;
  botKey?: string;
  responsive?: boolean;
  hatPreview?: AvatarHatStyle;
  previewable?: boolean;
  previewAsButton?: boolean;
  previewNameDark?: boolean;
  eagerImage?: boolean;
};

export function PlayerAvatar({ name, imageUrl, borderKey, hatKey, reaction, size = 36, className = '', style, decorative = false, bot = false, showBotHat = false, botKey, responsive = false, hatPreview, previewable, previewAsButton = false, previewNameDark = false, eagerImage = false }: PlayerAvatarProps) {
  const botArt = bot ? botAvatarFor(botKey ?? `${window.location.pathname}${window.location.search}:${name}`) : null;
  const photoUrl = imageUrl ?? botArt?.imageUrl;
  const [imageBroken, setImageBroken] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const closePreviewRef = useRef<HTMLButtonElement>(null);
  const canPreview = previewable ?? (!bot && !decorative && !hatPreview);
  const hatStyles = useAvatarHatStyles();
  useEffect(() => { setImageBroken(false); }, [photoUrl]);
  const border = AVATAR_BORDER_STYLES.find((x) => x.key === borderKey);
  const hat = hatPreview ?? hatStyles.find((x) => x.key === hatKey);
  const label = [name, border?.name && `${border.name} avatar border`, hat?.name && `wearing ${hat.name}`, bot && 'bot', reaction === 'win' ? 'celebrating a win' : reaction === 'loss' ? 'crying after a loss' : null].filter(Boolean).join(', ');
  const ring = border ? `conic-gradient(from 0deg, ${border.colors[0]} 0deg, ${border.colors[1]} 125deg, ${border.colors[2]} 240deg, ${border.colors[0]} 360deg)` : undefined;
  const hatSize = Math.max(15, size * .62 * (hat?.imageUrl ? 1 : hat?.scale ?? 1));
  const vars: AvatarVars = { ...(responsive ? {} : { width: size, height: size, fontSize: Math.max(10, size * .34) }), '--pav-ring': ring, '--pav-glow': border?.colors[1], '--pav-hat-size': `${hatSize}px`, ...style };
  const hatImageStyle = hat?.imageUrl ? {
    left: `calc(50% + ${(hat.imageOffsetX ?? 0) * hatSize}px)`,
    top: `${hatSize * -.58 + (hat.imageOffsetY ?? 0) * hatSize}px`,
    width: `${hatSize * 1.45 * (hat.imageScale ?? 1)}px`,
    height: `${hatSize * .92 * (hat.imageScale ?? 1)}px`,
  } : undefined;
  useEffect(() => {
    if (!previewOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const frame = window.requestAnimationFrame(() => closePreviewRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setPreviewOpen(false);
      } else if (event.key === 'Tab') {
        event.preventDefault();
        closePreviewRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus({ preventScroll: true });
    };
  }, [previewOpen]);
  const openPreview = (event: React.MouseEvent<HTMLElement>) => {
    if (!canPreview) return;
    event.preventDefault();
    event.stopPropagation();
    setPreviewOpen(true);
  };
  const onAvatarKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    setPreviewOpen(true);
  };
  const avatarContent = <>
    <span className="player-avatar-photo">{photoUrl && !imageBroken ? <img src={photoUrl} alt="" loading={eagerImage ? 'eager' : 'lazy'} onError={() => setImageBroken(true)} /> : bot ? <span aria-hidden="true">🐾</span> : avatarInitials(name)}</span>
    {hat && (!bot || showBotHat) && <span className={`player-avatar-hat hat-${hat.key}`} style={hatImageStyle} aria-hidden="true">
      {hat.imageUrl ? <img src={hat.imageUrl} alt="" loading="lazy" draggable={false} />
        : hat.key === 'birthday-party-hat' ? <svg viewBox="0 0 40 26"><path d="M8 22 19 3q1-2 2 0l12 19q-12 4-25 0Z" fill="#ef668f" stroke="#713151" strokeWidth="1.8" strokeLinejoin="round" /><path d="m12 16 16 1M16 9l9 1" stroke="#ffe575" strokeWidth="2.5" /><path d="m20 3 2 3-2 2-2-2Z" fill="#f9d34f" stroke="#9b622c" strokeWidth=".8" /><circle cx="20" cy="3" r="2.1" fill="#fff2a0" /><path d="M7 22q13 4 27 0" fill="none" stroke="#fff0b1" strokeWidth="1.3" /></svg>
        : hat.key === 'fedora' ? <svg viewBox="0 0 40 24"><path d="M5 17h30q1 3-2 4H8q-4-1-3-4Z" fill="#513521" /><path d="M11 17 15 5q5-4 10 0l4 12Z" fill="#302824" /><path d="M12 14h16l1.1 3H11Z" fill="#b67a32" /></svg>
        : hat.key === 'halo' ? <svg viewBox="0 0 40 24"><ellipse cx="20" cy="14" rx="15" ry="5" fill="none" stroke="#fff2a2" strokeWidth="4" /><ellipse cx="20" cy="14" rx="15" ry="5" fill="none" stroke="#fff" strokeWidth="1" /></svg>
          : hat.key === 'horns' ? <svg viewBox="0 0 40 26"><path d="M5 21C1 13 4 5 12 3c-2 6 0 10 6 12M35 21c4-8 1-16-7-18 2 6 0 10-6 12" fill="#f7e2cd" stroke="#773a38" strokeWidth="2.3" strokeLinejoin="round" /></svg>
            : hat.key === 'nest-egg' ? <><span className="pav-nest">🪺</span><i className="pav-egg">🥚</i></>
              : ['wizard', 'party-hat', 'cowboy', 'chef', 'jester', 'pirate', 'deer-antlers', 'turtle'].includes(hat.key)
                ? <svg viewBox="0 0 40 26" role="presentation">
                  {hat.key === 'wizard' && <><path d="M9 20 16 3q1-2 3 0l12 17Z" fill="#5844a1" stroke="#292345" strokeWidth="1.7" strokeLinejoin="round" /><path d="M17 13h10" stroke="#f4d879" strokeWidth="2" /><path d="m20 7 1.5 2.5L24 10l-2 1.4.5 2.4-2-1.2-2 1.2.5-2.4-2-1.4 2.5-.5Z" fill="#f9e68a" /><path d="M5 20q15 4 30 0l-2 3H7Z" fill="#443580" stroke="#292345" strokeWidth="1.3" /> </>}
                  {hat.key === 'party-hat' && <><path d="M8 22 19 3l13 19Z" fill="#ef7690" stroke="#682f63" strokeWidth="1.7" strokeLinejoin="round" /><path d="m12 15 16 1M16 9l7 1" stroke="#ffe27a" strokeWidth="2.2" /><circle cx="19" cy="3" r="2" fill="#ffda68" /></>}
                  {hat.key === 'cowboy' && <><path d="M4 20q3-4 9-3l2-9q4-5 9 0l2 9q6-1 10 3-2 4-16 4T4 20Z" fill="#b47a42" stroke="#593a28" strokeWidth="1.8" strokeLinejoin="round" /><path d="M14 17q6 2 12 0" fill="none" stroke="#e7c07e" strokeWidth="2" /></>}
                  {hat.key === 'chef' && <><path d="M9 20V12q-6-1-4-6 2-3 5-1 1-6 6-4 3-2 5 1 6-2 7 4 6 1 2 6v8Z" fill="#fffdf4" stroke="#59615c" strokeWidth="1.6" strokeLinejoin="round" /><path d="M9 17h21v6H9Z" fill="#f1eee2" stroke="#59615c" strokeWidth="1.5" /></>}
                  {hat.key === 'jester' && <><path d="M7 21Q5 8 12 6l7 9 7-10q9 2 7 16Z" fill="#56a77c" stroke="#364353" strokeWidth="1.7" /><path d="M12 6 10 3m9 12 1-13m6 4 3-2" stroke="#ded06d" strokeWidth="2.2" strokeLinecap="round" /><circle cx="10" cy="3" r="2" fill="#f08a67" /><circle cx="20" cy="2" r="2" fill="#f08a67" /><circle cx="30" cy="4" r="2" fill="#f08a67" /></>}
                  {hat.key === 'pirate' && <><path d="M5 19q4-3 8-2l1-9q6-7 12 0l1 9q5-1 8 2-1 4-15 4T5 19Z" fill="#323849" stroke="#191d29" strokeWidth="1.8" /><path d="M15 12q5-2 10 0" stroke="#e6e0cf" strokeWidth="2" /><path d="M5 20q15 3 30 0" fill="none" stroke="#cc4e45" strokeWidth="2" /></>}
                  {hat.key === 'deer-antlers' && <><path d="M10 22q-3-7-2-14M8 13 4 8m4 0 2-5m12 19q3-7 2-14m0 5 4-5m-4 0-2-5" fill="none" stroke="#986039" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round" /><path d="M8 18q12-4 24 0v5H8Z" fill="#ae7546" stroke="#69452e" strokeWidth="1.4" /></>}
                  {hat.key === 'turtle' && <><path d="M8 19q-2-3 0-7l5-4q6-2 11 2l3 7q-2 5-10 5t-9-3Z" fill="#65a75c" stroke="#365c3d" strokeWidth="1.7" /><path d="m8 14 5 2 1-7m0 7 5 4 5-6m-10-5 4 6 7 2" fill="none" stroke="#d9df9a" strokeWidth="1.25" strokeLinejoin="round" /><path d="M5 21 2 23m10-1-2 2m13-2 2 2m3-6 3 1" stroke="#477849" strokeWidth="2" strokeLinecap="round" /></>}
                </svg>
                : <span className="pav-hat-emoji">{hat.symbol}</span>}
    </span>}
    {reaction && <span className={`player-avatar-reaction is-${reaction}`} aria-hidden="true">{reaction === 'win' ? '😄' : '😭'}</span>}
  </>;
  const avatarClassName = `avatar player-avatar ${canPreview ? 'is-previewable' : ''} ${className}`;
  const avatarTestId = decorative && !canPreview ? undefined : 'player-avatar';
  const avatarAccessibility = {
    'aria-hidden': decorative && !canPreview || undefined,
    'aria-label': canPreview ? `View ${name}'s avatar larger` : decorative ? undefined : label,
    'aria-haspopup': canPreview ? 'dialog' as const : undefined,
    'aria-expanded': canPreview ? previewOpen : undefined,
    title: canPreview ? `View ${name}'s avatar larger` : decorative ? undefined : label,
    tabIndex: canPreview ? 0 : undefined,
    onClick: canPreview ? openPreview : undefined,
    onKeyDown: canPreview ? onAvatarKeyDown : undefined,
  };
  return <>
    {canPreview && previewAsButton
      ? <button type="button" className={`${avatarClassName} player-avatar-preview-button`} style={vars} data-testid={avatarTestId}
          data-avatar-border={border?.key ?? 'none'} data-avatar-hat={hat?.key ?? hatKey ?? 'none'} data-animated={border?.animated ? 'true' : 'false'}
          aria-hidden={avatarAccessibility['aria-hidden']} aria-label={avatarAccessibility['aria-label']}
          aria-haspopup={avatarAccessibility['aria-haspopup']} aria-expanded={avatarAccessibility['aria-expanded']}
          title={avatarAccessibility.title} onClick={openPreview}>{avatarContent}</button>
      : <span className={avatarClassName} style={vars} data-testid={avatarTestId}
          data-avatar-border={border?.key ?? 'none'} data-avatar-hat={hat?.key ?? hatKey ?? 'none'} data-animated={border?.animated ? 'true' : 'false'}
          role={canPreview ? 'button' : decorative ? undefined : 'img'}
          aria-hidden={avatarAccessibility['aria-hidden']} aria-label={avatarAccessibility['aria-label']}
          aria-haspopup={avatarAccessibility['aria-haspopup']} aria-expanded={avatarAccessibility['aria-expanded']}
          tabIndex={avatarAccessibility.tabIndex} title={avatarAccessibility.title}
          onClick={avatarAccessibility.onClick} onKeyDown={avatarAccessibility.onKeyDown}>{avatarContent}</span>}
    {previewOpen && createPortal(<div className="pav-preview-backdrop" onClick={(event) => { event.stopPropagation(); if (event.target === event.currentTarget) setPreviewOpen(false); }}>
      <section className={`pav-preview-dialog${previewNameDark ? ' has-dark-name' : ''}`} role="dialog" aria-modal="true" aria-label={`${name}'s avatar preview`} onClick={event => event.stopPropagation()}>
        <button ref={closePreviewRef} className="btn secondary pav-preview-close" type="button" onClick={() => setPreviewOpen(false)} aria-label="Back to profile" data-testid="button-close-player-avatar-preview"><ArrowLeft size={15} />Back</button>
        <div className="pav-preview-kicker">PLAYER AVATAR</div>
        <PlayerAvatar name={name} imageUrl={photoUrl && !imageBroken ? photoUrl : null} borderKey={borderKey} hatKey={hatKey} reaction={reaction} size={220} className="pav-preview-avatar" decorative previewable={false} />
        <h2 className="pav-preview-name">{name}</h2>
        <p className="pav-preview-hint">Tap outside or press Escape to close</p>
      </section>
    </div>, document.body)}
  </>;
}

export function usePlayerAvatars(userIds: string[], leaderboardWeek?: string, matchId?: string, game?: LeaderboardGame, scope?: 'market' | 'self') {
  const key = [...new Set(userIds.filter(Boolean))].sort().slice(0, 100).join(',');
  const week = leaderboardWeek ?? '';
  const [directory, setDirectory] = useState<Map<string, PlayerAvatarAppearance>>(() => new Map());
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!key) { if (alive) setDirectory(new Map()); return; }
      try {
        const db = requireDb();
        const { data } = await db.auth.getSession();
        const token = data.session?.access_token;
        if (!token) return;
        const query = new URLSearchParams({ ids: key });
        if (week) query.set('week', week);
        if (matchId) query.set('match_id', matchId);
        if (game) query.set('game', game);
        if (scope) query.set('scope', scope);
        const response = await fetch(`/api/beast/player-avatars?${query}`, { headers: { Authorization: `Bearer ${token}` } });
        if (!response.ok) throw new Error('Avatar styles unavailable');
        const body = await response.json() as { avatars?: PlayerAvatarAppearance[] };
        if (alive) setDirectory(new Map((body.avatars ?? []).map((x) => [x.user_id, x])));
      } catch { /* Keep initials visible if a public avatar lookup is temporarily unavailable. */ }
    };
    void load();
    const interval = window.setInterval(() => void load(), 45_000);
    const focus = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', focus);
    window.addEventListener('focus', focus);
    return () => { alive = false; window.clearInterval(interval); document.removeEventListener('visibilitychange', focus); window.removeEventListener('focus', focus); };
  }, [key, week, matchId, game, scope]);
  return directory;
}

export function AvatarCosmeticsPicker({ name, imageUrl, borderKey, hatKey, ownedBorderKeys, ownedHatKeys, inventoryLoading = false, onBorder, onHat }: {
  name: string; imageUrl?: string | null; borderKey: string | null; hatKey: string | null;
  ownedBorderKeys: string[]; ownedHatKeys: string[]; inventoryLoading?: boolean;
  onBorder: (key: string | null) => void; onHat: (key: string | null) => void;
}) {
  const hatStyles = useAvatarHatStyles();
  const ownedBorders = new Set(ownedBorderKeys);
  const ownedHats = new Set(ownedHatKeys);
  const sortedBorders = [...AVATAR_BORDER_STYLES].sort((a, b) => Number(ownedBorders.has(b.key)) - Number(ownedBorders.has(a.key)));
  const sortedHats = [...hatStyles].sort((a, b) => Number(ownedHats.has(b.key)) - Number(ownedHats.has(a.key)));
  return <details className="pav-picker" data-testid="panel-avatar-cosmetics">
    <summary><span><strong>Avatar borders & hats</strong><small>{ownedBorders.size}/{AVATAR_BORDER_STYLES.length} frames · {ownedHats.size}/{hatStyles.length} hats unlocked</small></span><span className="pav-picker-preview"><PlayerAvatar name={name} imageUrl={imageUrl} borderKey={borderKey} hatKey={hatKey} size={40} decorative /></span></summary>
    <div className="pav-picker-content">
      <p className="row-sub">{inventoryLoading ? 'Loading your unlocked avatar styles…' : 'Unlock a random border or hat at every 5-level milestone. Locked looks can be previewed but not equipped. These styles are cosmetic only.'} Save profile details below to apply your selections.</p>
      <Link href="/avatar-styles" className="text-link" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 4 }}><Eye size={14} />Open the full avatar style gallery</Link>
      <h3>Avatar border · {AVATAR_BORDER_STYLES.length} styles</h3>
      <div className="pav-option-grid" role="group" aria-label="Choose avatar border">
        <button type="button" className={`pav-option ${borderKey === null ? 'selected' : ''}`} onClick={() => onBorder(null)} aria-pressed={borderKey === null} disabled={inventoryLoading} data-testid="button-avatar-border-none"><span className="pav-none"><CircleOff size={20} /></span><span>No border</span>{borderKey === null && <Check size={14} />}</button>
         {sortedBorders.map((border) => {
          const unlocked = ownedBorders.has(border.key);
          return <button type="button" key={border.key} className={`pav-option ${borderKey === border.key ? 'selected' : ''} ${unlocked ? '' : 'locked'}`} onClick={() => unlocked && onBorder(border.key)} aria-pressed={borderKey === border.key} disabled={!unlocked || inventoryLoading} data-testid={`button-avatar-border-${border.key}`}>
            <PlayerAvatar name={name} imageUrl={imageUrl} borderKey={border.key} hatKey={hatKey} size={42} decorative /><span>{border.name}{unlocked && border.animated && <small>Animated</small>}{!unlocked && <small><Lock size={10} /> Level reward</small>}</span>{borderKey === border.key && <Check size={14} />}
          </button>;
        })}
      </div>
      <h3>Hat & headwear · {hatStyles.length} styles</h3>
      <div className="pav-option-grid hats" role="group" aria-label="Choose avatar hat">
        <button type="button" className={`pav-option ${hatKey === null ? 'selected' : ''}`} onClick={() => onHat(null)} aria-pressed={hatKey === null} disabled={inventoryLoading} data-testid="button-avatar-hat-none"><span className="pav-none"><CircleOff size={20} /></span><span>No hat</span>{hatKey === null && <Check size={14} />}</button>
         {sortedHats.map((hat) => {
          const unlocked = ownedHats.has(hat.key);
          return <button type="button" key={hat.key} className={`pav-option ${hatKey === hat.key ? 'selected' : ''} ${unlocked ? '' : 'locked'}`} onClick={() => unlocked && onHat(hat.key)} aria-pressed={hatKey === hat.key} disabled={!unlocked || inventoryLoading} data-testid={`button-avatar-hat-${hat.key}`}>
             <PlayerAvatar name={name} imageUrl={imageUrl} borderKey={borderKey} hatKey={hat.key} size={42} decorative /><span>{hat.name}{!unlocked && <small><Lock size={10} /> {hat.unlockLabel ?? 'Level reward'}</small>}</span>{hatKey === hat.key && <Check size={14} />}
          </button>;
        })}
      </div>
    </div>
  </details>;
}
