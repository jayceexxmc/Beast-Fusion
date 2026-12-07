import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { useGameVictory } from '@/components/game-audio';
import { createRefreshQueue } from '@/lib/performance';
import { prepareOfflineArenaRoom } from '@/lib/offline-arena';
import { Link, useLocation, useParams, useSearch } from 'wouter';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Dices, Layers, Bot, Check, Clock3, Copy, Crown, Globe2, Link2, LogOut, Play, RefreshCw, Swords, Trash2, Users, Wifi, WifiOff, X, AlertTriangle, Lock } from 'lucide-react';
import { cardImageUrl, cardDisplayArtPath, cardHasElement, type ElementType } from '@/lib/beast-db';
import { CardArtworkMedia } from '@/components/card-artwork-media';
import { ArenaObjective } from '@/components/arena-objective';
import { ArenaAudioControls } from '@/components/arena-audio';
import { BattlePoints, CardPointEstimate } from '@/components/battle-points';
import { ArenaForfeitButton, ArenaPlayHint } from '@/components/arena-forfeit';
import { ArenaHand } from '@/components/arena-hand';
import { ArenaPlayAgain } from '@/components/arena-play-again';
import { arenaPlace, ordinal, cardPointParts, cardPointPreview, highestPowerInHand } from '@/lib/arena-scoring';
import './arena-improvements.css';
import { ProceduralArt, RaritySymbol, hasProceduralArt } from '@/components/card-traits';
import { coinsForMatch, useEconomy } from '@/components/economy-provider';
import type { CardCosmetics } from '@/lib/cosmetics-db';
import { borderClass, CardEffects, CardParticles, CosmeticSticker, footerClass, nameClass } from '@/components/cosmetics';
import { onlineAction, onlineForfeit, onlineState, onlineHistory, watchOnline, type OnlineCard, type OnlineHistoryEntry, type OnlineMode, type OnlineProps, type OnlineState } from '@/lib/online-db';
import { PlayerAvatar, usePlayerAvatars } from '@/components/player-avatar';
import { loadOnlineOpponentProfile, sendFriendRequest, type FriendProfile } from '@/lib/friends-db';
import { GameBackdrop, useArenaBackground } from '@/components/game-backdrop';
import { PublicRoomList } from '@/components/public-rooms';
import { PUBLIC_ARENA_HOST_ROOM_KEY } from '@/components/public-lobby-request-monitor';
import { requestPublicLobbyJoin } from '@/lib/public-lobby-requests-db';
import type { PublicLobby } from '@/lib/public-lobbies-db';
import './online.css';
import { CompletionBonus } from '@/components/completion-bonus';
import { HumanMatchBonusNote, HumanRewardMultiplierDisclosure } from '@/components/human-match-reward';
import { validateDeck } from '@/lib/deck-rules';
import { ArenaFeatsGuide, BattleStreakChip, MatchCoinBreakdown } from '@/components/battle-streak';

const errText = playerErrorMessage;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(n) || lo)));
const MODES: { id: OnlineMode; label: string; note: string }[] = [
  { id: '1v1', label: 'Duel', note: 'Two players, one winner' },
  { id: '2v2', label: '2v2', note: 'Seats 1 & 3 are Team 1; seats 2 & 4 are Team 2' },
  { id: 'battle-royale', label: 'Free for all', note: 'Four seats; top two places win' },
];
function appUrl(path: string) {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
  return `${window.location.origin}${base}${path}`;
}
async function copy(text: string, notify: OnlineProps['notify'], label: string) {
  try { await navigator.clipboard.writeText(text); notify(`${label} copied.`, 'success'); }
  catch { notify(`Could not copy. ${label}: ${text}`, 'error'); }
}
const deckOk = (d: OnlineProps['decks'][number], cards: OnlineProps['cards']) => cards ? validateDeck(d.card_ids, cards).valid : d.card_ids.length === 12;
function DeckPicker({ decks, cards, value, onChange, id }: { decks: OnlineProps['decks']; cards: OnlineProps['cards']; value: string; onChange: (v: string) => void; id: string }) {
  const valid = decks.filter((d) => deckOk(d, cards));
  const invalid = decks.length - valid.length;
  if (!valid.length) return <div className="notice" data-testid="notice-no-deck">{decks.length ? 'None of your saved decks meet the arena rules (12 owned cards, max 2 per Power, max 2 triple-element). ' : 'Online play needs a saved 12-card deck. '}<Link href="/decks" className="text-link">{decks.length ? 'Repair a deck' : 'Build one in Decks'}</Link>.</div>;
  return <label className="field"><span>Deck</span><select className="select" value={value} onChange={(e) => onChange(e.target.value)} data-testid={`select-deck-${id}`}>
    <option value="">Choose a saved deck</option>
    {decks.map((d) => { const ok = deckOk(d, cards); return <option key={d.id} value={d.id} disabled={!ok}>{d.name}{ok ? '' : ' · needs repair'}</option>; })}
  </select>{invalid > 0 && <span className="row-sub" data-testid={`text-invalid-decks-${id}`}>{invalid} deck{invalid === 1 ? '' : 's'} need repair. <Link href="/decks" className="text-link">Open Decks</Link></span>}</label>;
}
function useDefaultDeck(decks: OnlineProps['decks'], cards: OnlineProps['cards']) {
  const [deckId, setDeckId] = useState('');
  useEffect(() => {
    const cur = decks.find((x) => x.id === deckId);
    if (!deckId || (cur && !deckOk(cur, cards))) { const d = decks.find((x) => deckOk(x, cards)); setDeckId(d ? d.id : ''); }
  }, [decks, cards, deckId]);
  return [deckId, setDeckId] as const;
}

/* ---------------- Play page entry banner ---------------- */
export function OnlinePlayBanner() {
  return <Link href="/online?ranked=1" className="ol-banner" data-testid="link-online-play">
    <span className="ol-banner-icon"><Globe2 size={20} /></span>
    <span className="row-main"><span className="ol-banner-title">Play Simple Mode online</span><span className="row-sub">Quick Match, private rooms and invite links with real players.</span></span>
    <ArrowRight size={16} />
  </Link>;
}

/* ---------------- Menu ---------------- */
export function OnlineMenu({ decks, cards, notify }: OnlineProps) {
  const [, setLocation] = useLocation();
  const rankedMode = true;
  const [deckId, setDeckId] = useDefaultDeck(decks, cards);
  const [checking, setChecking] = useState(true);
  const [setupError, setSetupError] = useState('');
  const [tab, setTab] = useState<'quick' | 'public' | 'private' | 'join'>('quick');
  const [mode, setMode] = useState<OnlineMode>('1v1');
  const [wait, setWait] = useState(60); const [turn, setTurn] = useState(30); const [grace, setGrace] = useState(45);
  const [autoFill, setAutoFill] = useState(true);
  const [joinId, setJoinId] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const check = useCallback(async () => {
    setChecking(true); setSetupError('');
    try { const s = await onlineState(); if (s?.room && (s.room.status === 'waiting' || s.room.status === 'active')) { notify('Reconnecting to your open room.', 'success'); setLocation(`/online/room/${s.room.id}`); return; } }
    catch (e) { setSetupError(errText(e)); }
    setChecking(false);
  }, [notify, setLocation]);
  useEffect(() => { void check(); }, [check]);

  const settings = () => ({ ranked: rankedMode, mode, deck_id: deckId, difficulty: 'normal', wait_seconds: clamp(wait, 5, 180), auto_fill: tab === 'quick' ? true : tab === 'public' ? false : autoFill, turn_seconds: clamp(turn, 10, 120), grace_seconds: clamp(grace, 15, 180) });
  const run = async (action: string, payload: Record<string, unknown>) => {
    if (!deckId) { setError('Choose a saved 12-card deck first.'); return; }
    setBusy(action); setError('');
    try {
      const s = await onlineAction(action, payload);
      if (!s?.room) throw new Error('We could not open this room. Please try again.');
      if (action === 'create_public_room') {
        window.localStorage.setItem(PUBLIC_ARENA_HOST_ROOM_KEY, JSON.stringify({ roomId: s.room.id, ownerId: s.room.host_id }));
      }
      setLocation(`/online/room/${s.room.id}`);
    } catch (e) { setError(errText(e)); }
    finally { setBusy(''); }
  };
  const joinPublic = async (room: PublicLobby) => {
    setJoinId(room.id); setError('');
    try {
      if (room.kind === 'quick') {
        await run('join_public', { room_id: room.id, deck_id: deckId });
      } else {
        await requestPublicLobbyJoin('arena', room.id, deckId);
        setLocation('/minigames?waitingLobby=1');
      }
    } catch (cause) {
      setError(errText(cause));
    } finally { setJoinId(''); }
  };

  return <div className="page-wrap ol">
    <div className="page-heading"><div><div className="eyebrow">Simple Mode · live arena</div><h1>Play online</h1><p className="subhead">Bring your 12-card deck into quick matches, rooms, and weekly league play.</p></div><Link href="/simple-mode" className="btn ghost" data-testid="link-solo-play"><ArrowLeft size={15} /> Simple Mode hub</Link></div>
    {checking ? <div className="grid"><div className="loading-shimmer" /><p className="eyebrow">Checking for a room to resume...</p></div> : <>
      {setupError && <div className="notice error" role="alert" data-testid="error-online-setup"><strong>Online service unavailable</strong><br />{setupError}<div style={{ marginTop: 10 }}><button className="btn secondary" onClick={() => void check()} data-testid="button-retry-online"><RefreshCw size={15} /> Retry</button></div></div>}
      <BattleStreakChip />
      <ArenaFeatsGuide />
      <div className="ol-tabs" role="tablist">
        {([['quick', 'Quick Match', Swords], ['public', 'Public room', Globe2], ['private', 'Private room', Lock], ['join', 'Join by code', Link2]] as const).map(([id, label, Icon]) => <button key={id} role="tab" aria-selected={tab === id} className={`ol-tab ${tab === id ? 'on' : ''}`} onClick={() => setTab(id)} data-testid={`tab-${id}`}><Icon size={15} />{label}</button>)}
      </div>
      <Link className="btn secondary" href="/arena-tutorial?ranked=1" data-testid="link-online-tutorial">Simple Mode tutorial</Link>
      <section className="panel ol-form">
        <DeckPicker decks={decks} cards={cards} value={deckId} onChange={setDeckId} id={tab} />
        {tab !== 'join' && <>
          <HumanMatchBonusNote />
          <div className="field"><span>Mode</span><div className="ol-seg">{MODES.map((m) => <button key={m.id} type="button" className={`choice ${mode === m.id ? 'selected' : ''}`} aria-pressed={mode === m.id} onClick={() => setMode(m.id)} data-testid={`button-mode-${m.id}`}><strong>{mode === m.id ? '✓ ' : ''}{m.label}</strong><span>{m.note}</span></button>)}</div><span role="status" className="row-sub">Selected: {MODES.find(m => m.id === mode)?.label}</span></div>
            <p className="row-sub">Simple Mode bot decks are random, not tailored to objectives. Rookie bots play randomly; higher leagues make smarter choices from their existing hands. Rooms use the highest human league.</p>
          <div className="ol-nums">
            <NumField label="Wait for players" unit="sec" value={wait} set={setWait} min={5} max={180} id="wait" />
            <NumField label="Multiplayer turn timer" unit="sec" value={turn} set={setTurn} min={10} max={120} id="turn" />
            <NumField label="Reconnect grace" unit="sec" value={grace} set={setGrace} min={15} max={180} id="grace" />
          </div>
          {tab === 'private' ? <label className="ol-toggle"><input type="checkbox" checked={autoFill} onChange={(e) => setAutoFill(e.target.checked)} data-testid="toggle-autofill" /><span>Auto-fill empty seats with bots when the wait ends</span></label> : tab === 'public' ? <div className="notice ol-public-waiting-guide" data-testid="notice-public-waiting-guide">
            <strong>Host a public waiting room.</strong> If another player requests to join, you’ll see their name and avatar. Accept within 30 seconds to return to the battle lobby; declining or not responding closes the room and notifies them. While you wait, you can play offline minigames against bots. YouKnow is excluded because its match timer may continue if you leave.
          </div> : <p className="subhead">Quick Match searches for real players in the same mode, then fills remaining seats with bots when the wait ends.</p>}
          <p className="row-sub">Turns include three-number Power targets, Highest/Lowest Power, single/dual elements, Mythic +1, and Fusion/non-fusion objectives. Every new schedule includes a number target and a dual-element turn. Element hits earn +2. Reveals last 6.5 seconds.</p>
        </>}
        {tab === 'join' && <>
          <HumanMatchBonusNote />
          <label className="field"><span>Room code</span><input className="input ol-code-input" value={code} onChange={(e) => setCode(e.target.value.replace(/\s+/g, '').toUpperCase().slice(0, 16))} placeholder="e.g. K7QF2" maxLength={16} autoCapitalize="characters" autoComplete="off" spellCheck={false} data-testid="input-room-code" /></label>
        </>}
        {error && <div className="notice error" role="alert" data-testid="error-online-action">{error}</div>}
        <button className="btn ol-cta" disabled={!!busy || !deckId || (tab === 'join' && !code)} data-testid={`button-submit-${tab}`}
          onClick={() => tab === 'quick' ? run('quick_match', settings()) : tab === 'public' ? run('create_public_room', settings()) : tab === 'private' ? run('create_room', settings()) : run('join', { code: code.trim().toUpperCase(), deck_id: deckId })}>
          {busy ? 'Connecting…' : tab === 'quick' ? <>Find a match <Swords size={15} /></> : tab === 'public' ? <>Create public room <Globe2 size={15} /></> : tab === 'private' ? <>Create private room <Lock size={15} /></> : <>Join room <ArrowRight size={15} /></>}
        </button>
        <PublicRoomList game="arena" title="Simple Mode open rooms" testPrefix="arena" matches={(r) => r.mode === mode && Boolean(r.ranked)} disabled={!!busy || !deckId} busyId={joinId} onJoin={(r) => void joinPublic(r)} />
        {!deckId && <p className="row-sub">Choose a saved 12-card deck to join an open room.</p>}
      </section>
    </>}
  </div>;
}
function NumField({ label, unit, value, set, min, max, id }: { label: string; unit: string; value: number; set: (n: number) => void; min: number; max: number; id: string }) {
  return <label className="field"><span>{label}</span><div className="ol-num"><input className="input" type="number" inputMode="numeric" min={min} max={max} value={value} onChange={(e) => set(Number(e.target.value))} onBlur={() => set(clamp(value, min, max))} data-testid={`input-${id}`} /><em>{unit} · {min}-{max}</em></div></label>;
}

/* ---------------- Invite join ---------------- */
export function OnlineJoin({ decks, cards }: OnlineProps) {
  const search = useSearch();
  const token = new URLSearchParams(search).get('token') || '';
  const [, setLocation] = useLocation();
  const [deckId, setDeckId] = useDefaultDeck(decks, cards);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const join = async () => {
    setBusy(true); setError('');
    try { const s = await onlineAction('join', { token, deck_id: deckId }); if (!s?.room) throw new Error('We could not open this room. Please try again.'); setLocation(`/online/room/${s.room.id}`); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return <div className="page-wrap ol"><div className="ol-invite panel">
    <div className="eyebrow">Private invitation</div><h1>You were called to the field.</h1>
    {!token ? <div className="notice error" data-testid="error-no-token">This invite link is incomplete. Ask the host for a fresh link, or join by room code.</div> : <>
      <p className="subhead">Pick the deck you will bring. The host sees your name as soon as you take a seat.</p>
      <DeckPicker decks={decks} cards={cards} value={deckId} onChange={setDeckId} id="invite" />
      <HumanMatchBonusNote />
      {error && <div className="notice error" role="alert" data-testid="error-join">{error}</div>}
      <button className="btn ol-cta" disabled={busy || !deckId} onClick={join} data-testid="button-accept-invite">{busy ? 'Taking a seat...' : <>Accept and join <ArrowRight size={15} /></>}</button>
    </>}
    <Link href="/online" className="text-link" data-testid="link-online-menu">Back to online menu</Link>
  </div></div>;
}

/* ---------------- Room ---------------- */
type ArtCard = { name: string; element: string; secondary_element?: string | null; tertiary_element?: string | null; power: number; category: string; image_path: string | null; shared_image_path?: string | null; crop_x?: number | null; crop_y?: number | null; rarity?: string | null; species?: string | null; art_seed?: number | null; cosmetics?: CardCosmetics | null; variant_id?: string | null; is_golden?: boolean | null; is_monochrome?: boolean | null };
function CardArt({ card }: { card: ArtCard }) {
  const [src, setSrc] = useState<string | null>(null);
  const artPath = cardDisplayArtPath(card);
  useEffect(() => { let a = true; setSrc(null); if (artPath) cardImageUrl(artPath).then((u) => { if (a) setSrc(u); }).catch(() => undefined); return () => { a = false; }; }, [artPath]);
  return <div className={`ol-art ${card.element.toLowerCase()}`}>{src ?
    <CardArtworkMedia className="arena-art-image" src={src} path={artPath} alt="" draggable={false} style={{ objectPosition: `${card.crop_x ?? 50}% ${card.crop_y ?? 50}%` }} />
    : card.category !== 'Fusion' && hasProceduralArt(card) ? <ProceduralArt species={card.species || card.name} seed={card.art_seed} element={card.element} secondary={card.secondary_element} /> : <span>{card.name.slice(0, 2)}</span>}</div>;
}
/* Compact illustrated arena card, shared by solo and online battles. */
export function ArenaCard({ card, selected = false, hit = false, disabled = false, onClick, testId, footer, style }: { card: ArtCard; selected?: boolean; hit?: boolean; disabled?: boolean; onClick?: () => void; testId?: string; footer?: React.ReactNode; style?: React.CSSProperties }) {
  const artRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const art = artRef.current;
    if (!art) return;
    const measure = () => art.parentElement?.style.setProperty('--arena-art-height', `${art.offsetTop + art.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(art);
    return () => observer.disconnect();
  }, []);
  const els = [...new Set([card.element, card.secondary_element, card.tertiary_element].filter(Boolean))] as string[];
  const rarity = card.variant_id ? 'variant' : (card.rarity || 'common').toLowerCase();
  const colors: Record<string, string> = { common: '#a8744d', uncommon: '#61b875', rare: '#5d9fe6', epic: '#a56bd4', legendary: '#d4a52e', mythical: '#b65ad3', mythic: '#b65ad3', variant: '#87f5ea' };
  const cardStyle = { ...style, '--arena-rarity': colors[rarity] || colors.common } as React.CSSProperties;
  const body = <>
    <span className="bt-card-art" ref={artRef}><CardArt card={card} /><CardParticles cosmetics={card.cosmetics} /></span>
    <span className="bt-card-stats">
      <span className="bt-card-rar"><RaritySymbol rarity={card.rarity} variant={Boolean(card.variant_id)} size={13} /></span>
      {card.cosmetics?.sticker && <span className="bt-card-sticker"><CosmeticSticker cosmetics={card.cosmetics} size="sm" /></span>}
      <span className="bt-card-pow" aria-label={`Power ${card.power}`}>{card.power}</span>
    </span>
    <span className={`bt-card-name ${nameClass(card.cosmetics)}`}>{card.name}</span>
    <span className="bt-card-els">{els.map((e) => <i key={e} className={`bt-el ${e.toLowerCase()}`}>{e}</i>)}</span>
    {footer && <span className="bt-card-foot">{footer}</span>}
    <CardEffects card={card} />
  </>;
  const cls = `bt-card ${card.is_golden ? 'is-golden' : ''} ${card.is_monochrome ? 'is-monochrome' : ''} ${borderClass(card.cosmetics)} ${footerClass(card.cosmetics, Boolean(card.is_golden || card.is_monochrome))} ${selected ? 'sel' : ''} ${hit ? 'hit' : ''} ${card.element.toLowerCase()}`;
  if (!onClick) return <div className={cls} style={cardStyle} data-rarity={rarity} data-testid={testId}>{body}</div>;
  return <button type="button" className={cls} style={cardStyle} data-rarity={rarity} disabled={disabled} onClick={onClick} aria-pressed={selected} aria-label={`${card.name}, power ${card.power}, ${els.join(' and ')}${hit ? ', biome match' : ''}`} data-testid={testId}>{body}</button>;
}
export function RankIcon({ rank }: { rank: string }) { return rank === 'Range' ? <Dices size={14} /> : rank === 'Lowest' ? <ArrowDown size={14} /> : <ArrowUp size={14} />; }
const CHANNEL_LABEL: Record<string, string> = { SUBSCRIBED: 'Live', CHANNEL_ERROR: 'Channel error', TIMED_OUT: 'Timed out', CLOSED: 'Closed', connecting: 'Connecting' };

export function OnlineRoom({ profile, decks, cards, refresh, notify }: OnlineProps) {
  const { id = '' } = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const [state, setState] = useState<OnlineState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [gone, setGone] = useState(false);
  const [channel, setChannel] = useState('connecting');
  const [netOnline, setNetOnline] = useState(navigator.onLine);
  const [busy, setBusy] = useState('');
  const [picked, setPicked] = useState<number | null>(null);
  const [offlineError, setOfflineError] = useState('');
  const offlineHandoff = useRef(false);
  const [now, setNow] = useState(Date.now());
  const offset = useRef(0);
  const refreshed = useRef(false);
  const refreshRef = useRef(refresh); refreshRef.current = refresh;
  const avatars = usePlayerAvatars(state?.match ? state.seats.flatMap(s => s.user_id ? [s.user_id] : []) : [], undefined, state?.match?.id);

  const loader = useRef<ReturnType<typeof createRefreshQueue<OnlineState | null>> | null>(null);
  const load = useCallback(() => loader.current?.request() ?? Promise.resolve(), []);
  const prepareLocal = useCallback(async () => {
    if (!profile?.id || offlineHandoff.current) return;
    offlineHandoff.current = true;
    setBusy('preparing-local'); setOfflineError('');
    try {
      setLocation(await prepareOfflineArenaRoom(profile.id, id));
    } catch (cause) {
      // A human may have joined immediately before the atomic server check.
      const latest = await onlineState(id).catch(() => null);
      if (latest && latest.seats.filter(seat => !seat.is_bot).length > 1) {
        setState(latest); offlineHandoff.current = false;
      } else setOfflineError(`Could not prepare local play. ${errText(cause)}`);
    } finally { setBusy(''); }
  }, [profile?.id, id, setLocation]);
  const botOnlyRoom = !!state && state.seats.filter(seat => !seat.is_bot).length === 1;
  useEffect(() => {
    if (!state || !botOnlyRoom) return;
    const starting = state.room.status === 'active' || (state.room.status === 'closed' && !!state.match);
    const autoStart = state.room.status === 'waiting' && state.room.auto_fill
      && new Date(state.room.fill_at).getTime() <= now + offset.current;
    if (starting || autoStart) void prepareLocal();
  }, [state, botOnlyRoom, now, prepareLocal]);

  useEffect(() => {
    const queue = createRefreshQueue(() => onlineState(id), s => {
      if (!s) { setGone(true); setState(null); }
      else {
        offset.current = new Date(s.server_time).getTime() - Date.now();
        setState((current) => !current || new Date(s.server_time) >= new Date(current.server_time) ? s : current);
        setGone(false);
      }
      setError('');
      setLoading(false);
    }, e => { setError(errText(e)); setLoading(false); });
    loader.current = queue;
    void queue.request();
    let cleanup = () => {};
    try { cleanup = watchOnline(id, () => void queue.request(true), setChannel); } catch (e) { setChannel('CHANNEL_ERROR'); setError(errText(e)); }
    const poll = window.setInterval(() => { if (!offlineHandoff.current && document.visibilityState === 'visible') void queue.request(); }, 3000);
    const beat = window.setInterval(() => { if (!offlineHandoff.current && navigator.onLine) onlineAction('heartbeat', { room_id: id }).catch(() => undefined); }, 5000);
    const tick = window.setInterval(() => { if (document.visibilityState === 'visible') setNow(Date.now()); }, 250);
    const wake = () => { setNetOnline(navigator.onLine); if (navigator.onLine) { void queue.request(true); onlineAction('heartbeat', { room_id: id }).catch(() => undefined); } };
    const vis = () => { if (document.visibilityState === 'visible') wake(); };
    window.addEventListener('online', wake); window.addEventListener('offline', wake); document.addEventListener('visibilitychange', vis);
    if (navigator.onLine) onlineAction('heartbeat', { room_id: id }).catch(() => undefined);
    return () => { queue.dispose(); cleanup(); clearInterval(poll); clearInterval(beat); clearInterval(tick); window.removeEventListener('online', wake); window.removeEventListener('offline', wake); document.removeEventListener('visibilitychange', vis); };
  }, [id]);

  useEffect(() => { if (state?.room.status === 'completed' && !refreshed.current) { refreshed.current = true; refreshRef.current(); } }, [state?.room.status]);
  const turnNo = state?.match?.turn;
  useEffect(() => { setPicked(null); }, [turnNo]);

  const act = async (action: string, payload: Record<string, unknown> = {}, after?: string) => {
    if (botOnlyRoom && (action === 'start' || action === 'start_with_bots')) { await prepareLocal(); return; }
    setBusy(action);
    try {
      const s = await onlineAction(action, { room_id: id, ...payload });
      if (action === 'leave' || action === 'close') { notify(action === 'close' ? 'Room closed.' : 'You left the room.', 'success'); setLocation('/online'); return; }
      if (s) { offset.current = new Date(s.server_time).getTime() - Date.now(); setState(s); }
      if (after) notify(after, 'success');
    } catch (e) { notify(errText(e), 'error'); }
    finally { setBusy(''); }
  };
  const forfeit = async () => {
    if (busy) return;
    setBusy('forfeit');
    try { await onlineForfeit(id); refresh(); notify('Match forfeited. No rewards will be granted.', 'success'); setLocation('/online'); }
    catch (e) { notify(errText(e), 'error'); }
    finally { setBusy(''); }
  };

  const serverNow = now + offset.current;
  const workerStale = state ? (!state.worker_last_seen || serverNow - new Date(state.worker_last_seen).getTime() > 10000) : false;

  const StatusBar = <div className="ol-status" data-testid="status-connection">
    <span className={`ol-dot ${channel === 'SUBSCRIBED' && netOnline ? 'ok' : channel === 'connecting' ? 'wait' : 'bad'}`} />
    {netOnline ? <Wifi size={13} /> : <WifiOff size={13} />}
    <span>{netOnline ? `Realtime: ${CHANNEL_LABEL[channel] || channel}` : 'Offline: reconnecting when your network returns'}</span>
    <span className="ol-status-sub">{channel !== 'SUBSCRIBED' && netOnline ? 'polling every 3s' : ''}</span>
  </div>;

  if (botOnlyRoom && (state?.room.status === 'active' || offlineHandoff.current)) return <div className="page-wrap ol"><section className="panel" data-testid="panel-offline-handoff">
    <h2>{offlineError ? 'Local battle needs attention' : 'Preparing your offline battle'}</h2>
     <p>{offlineError || 'Only bots are in this room. Your battle is saved on this device, so you can keep playing without an internet connection.'}</p>
    {offlineError && <button className="btn" data-testid="button-retry-offline-handoff" onClick={() => { offlineHandoff.current = false; void prepareLocal(); }}>Retry local preparation</button>}
    <Link href="/simple-mode" className="btn secondary" style={{ marginTop: 12 }}>Back to Simple Mode</Link>
  </section></div>;
  if (loading) return <div className="page-wrap ol"><div className="loading-shimmer" /><p className="eyebrow" style={{ marginTop: 14 }}>Connecting to room...</p></div>;
  if (gone || !state) return <div className="page-wrap ol">{StatusBar}{error ? <div className="notice error" role="alert" data-testid="error-room"><strong>Could not load this room</strong><br />{error}<div style={{ marginTop: 10 }}><button className="btn secondary" onClick={() => { setLoading(true); void load(); }} data-testid="button-retry-room"><RefreshCw size={15} /> Retry</button></div></div>
    : <div className="empty-state"><div className="empty-mark"><X size={22} /></div><h3>This room has closed</h3><p>The host closed it, or you are no longer seated here.</p><Link href="/online" className="btn" data-testid="link-back-online">Back to online menu</Link></div>}</div>;

  const { room, seats, self, match } = state;
  const isHost = profile?.id === room.host_id;
  const team2 = room.mode === '2v2';
  const scores = match?.scores ?? [];
  const teamTotal = (t: number) => seats.filter((s) => s.team === t || (s.team == null && s.seat % 2 === t)).reduce((a, s) => a + (scores[s.seat] ?? 0), 0);
  const finalReveal = Boolean(room.status === 'completed' && match?.reveal_until && new Date(match.reveal_until).getTime() > serverNow);

  return <div className={`page-wrap ol ${room.status === 'active' && match ? 'ol-in-arena' : ''}`}>
    {StatusBar}
    {error && <div className="notice error" role="alert" data-testid="error-room-refresh">Last refresh failed: {error}</div>}
    {workerStale && room.status === 'active' && <div className="notice" role="alert" data-testid="warning-worker"><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> <strong>Match worker unavailable.</strong> The server turn resolver has not checked in for over 10 seconds, so bot moves and card reveals may stall. Your submissions are still saved.</div>}
    {room.status === 'waiting' && <Lobby state={state} isHost={isHost} busy={busy} act={act} decks={decks} cards={cards} notify={notify} serverNow={serverNow} />}
    {(room.status === 'active' || finalReveal) && match && <Battle state={state} picked={picked} setPicked={setPicked} busy={busy} act={act} serverNow={serverNow} team2={team2} teamTotal={teamTotal} live={channel === 'SUBSCRIBED' && netOnline} liveLabel={netOnline ? (CHANNEL_LABEL[channel] || channel) : 'Offline'} avatars={avatars} forfeit={forfeit} />}
    {room.status === 'active' && !match && <div className="panel ol-center"><div className="eyebrow">Ready</div><h2>Dealing hands...</h2><p className="subhead">The server is preparing the first turn.</p></div>}
    {room.status === 'completed' && !finalReveal && <Results state={state} team2={team2} teamTotal={teamTotal} avatars={avatars} notify={notify} />}
    {room.status === 'closed' && <div className="empty-state"><h3>Room closed</h3><Link href="/online" className="btn">Back to online menu</Link></div>}
    <section className="panel ol-events"><div className="eyebrow">Room feed</div>
      {state.events.length ? <ul>{state.events.slice(-8).reverse().map((e) => <li key={e.id} data-testid={`event-${e.id}`}><time>{new Date(e.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>{e.message}</li>)}</ul> : <p className="row-sub">No events yet.</p>}
    </section>
    {self && room.status !== 'completed' && <p className="row-sub ol-foot">Seat {self.seat + 1} · room {room.code} · {room.kind} {room.mode}</p>}
  </div>;
}

type ActFn = (action: string, payload?: Record<string, unknown>, after?: string) => Promise<void>;

function SeatCard({ s, me, host, canRemove, onRemove, score, showSubmit }: { s: OnlineState['seats'][number]; me: boolean; host: boolean; canRemove: boolean; onRemove: () => void; score?: number; showSubmit?: boolean }) {
  return <div className={`ol-seat ${me ? 'me' : ''} ${!s.connected && !s.is_bot ? 'dc' : ''} team-${s.team}`} data-testid={`seat-${s.seat}`}>
    <span className="avatar">{s.is_bot ? <Bot size={15} /> : s.username.slice(0, 2).toUpperCase()}</span>
    <div className="row-main"><div className="row-title">{s.username}{me && ' (you)'}</div>
      <div className="ol-badges">
        {host && <span className="ol-badge host"><Crown size={10} />Host</span>}
        {s.is_bot && <span className="ol-badge bot"><Bot size={10} />Bot</span>}
        {!s.is_bot && s.bot_controlled && <span className="ol-badge warn"><Bot size={10} />Bot took over</span>}
        {!s.is_bot && !s.connected && <span className="ol-badge warn"><WifiOff size={10} />Disconnected</span>}
        {showSubmit && <span className={`ol-badge ${s.submitted ? 'ok' : ''}`}>{s.submitted ? <><Check size={10} />Locked in</> : 'Choosing'}</span>}
      </div>
    </div>
    {score != null && <span className="ol-score">{score}</span>}
    {canRemove && <button className="icon-btn" onClick={onRemove} aria-label={`Remove ${s.username}`} data-testid={`button-remove-${s.seat}`}><Trash2 size={14} /></button>}
  </div>;
}

function Lobby({ state, isHost, busy, act, decks, cards, notify, serverNow }: { state: OnlineState; isHost: boolean; busy: string; act: ActFn; decks: OnlineProps['decks']; cards: OnlineProps['cards']; notify: OnlineProps['notify']; serverNow: number }) {
  const { room, seats, self } = state;
  const filled = seats.filter((s) => s.user_id || s.is_bot).length;
  const fillIn = Math.max(0, Math.ceil((new Date(room.fill_at).getTime() - serverNow) / 1000));
  const quick = room.kind === 'quick';
  const pub = room.kind === 'public';
  const full = filled >= room.capacity;
  const phase = full ? 'Ready' : filled > 1 ? 'Players found' : 'Searching';
  const [deckId, setDeckId] = useState('');
  const inviteLink = room.invite_token ? appUrl(`/online/join?token=${encodeURIComponent(room.invite_token)}`) : '';
  const slots = Array.from({ length: room.capacity }, (_, i) => seats.find((s) => s.seat === i));
  return <>
    <div className="ol-hero">
      <div className="eyebrow">{room.ranked ? 'Simple Mode' : 'Casual'} · {quick ? 'Quick Match · searching' : pub ? 'Public room' : 'Private room'} · {room.mode} · {room.ranked ? 'League-scaled bots' : 'Normal bots'}</div>
      <h1 data-testid="text-lobby-phase">{quick ? phase : full ? 'Table is full' : 'Waiting for explorers'}</h1>
      <div className="ol-steps">{['Searching', 'Players found', 'Ready'].map((p, i) => <span key={p} className={['Searching', 'Players found', 'Ready'].indexOf(phase) >= i ? 'on' : ''}>{p}</span>)}</div>
      <p className="ol-hero-sub">{filled}/{room.capacity} seats taken · {room.auto_fill ? (fillIn > 0 ? `bots fill empty seats in ${fillIn}s` : 'filling with bots now') : 'auto-fill off'} · {room.turn_seconds}s turns with human opponents · No turn limit against only bots</p>
      {quick && !full && <div className="ol-radar" aria-hidden="true"><span /><span /><span /></div>}
    </div>
    {pub && <div className="notice ol-public-waiting-guide" data-testid="notice-public-room">
      <Globe2 size={14} style={{ verticalAlign: -2 }} /> <strong>Public table.</strong> Listed in Open rooms, no code required. Join requests show the player’s name and avatar; accept within 30 seconds or the room closes. You can play offline minigames against bots while waiting, but not YouKnow because its timer may continue if you leave.
      <Link className="btn secondary" href="/minigames?waitingLobby=1" data-testid="link-public-room-offline-games">Play offline minigames</Link>
    </div>}
    {!quick && <section className="panel ol-share">
      <div><div className="eyebrow">Room code</div><div className="ol-code" data-testid="text-room-code">{room.code}</div></div>
      <div className="ol-share-btns">
        <button className="btn secondary" onClick={() => copy(room.code, notify, 'Room code')} data-testid="button-copy-code"><Copy size={14} />Copy code</button>
        {isHost && inviteLink && <button className="btn secondary" onClick={() => copy(inviteLink, notify, 'Invite link')} data-testid="button-copy-link"><Link2 size={14} />Copy invite link</button>}
      </div>
      {isHost && inviteLink && <code className="ol-link" data-testid="text-invite-link">{inviteLink}</code>}
    </section>}
    <section className="panel"><div className="section-head" style={{ marginTop: 0 }}><h2><Users size={18} /> Roster</h2><span className="pill">{filled}/{room.capacity}</span></div>
      <div className="ol-seats">{slots.map((s, i) => s && (s.user_id || s.is_bot)
        ? <SeatCard key={i} s={s} me={i === self.seat} host={s.user_id === room.host_id} canRemove={isHost && !quick && i !== self.seat} onRemove={() => act('remove', { seat: i }, 'Seat cleared.')} />
        : <div key={i} className="ol-seat empty" data-testid={`seat-empty-${i}`}><span className="avatar">{i + 1}</span><div className="row-main"><div className="row-title">Open seat</div><div className="row-sub">{room.mode === '2v2' ? `Team ${i % 2 === 0 ? 'A' : 'B'}` : 'Waiting...'}</div></div></div>)}</div>
    </section>
    <section className="panel ol-controls">
      <div className="ol-deckswap"><DeckPicker decks={decks} cards={cards} value={deckId} onChange={setDeckId} id="lobby" /><button className="btn ghost" disabled={!deckId || !!busy} onClick={() => act('deck', { deck_id: deckId }, 'Deck changed.')} data-testid="button-change-deck">Swap deck</button></div>
      <div className="ol-actions">
        {quick && <button className="btn" disabled={!!busy} onClick={() => act('start_with_bots')} data-testid="button-start-bots"><Bot size={15} />Start with bots</button>}
        {!quick && isHost && <>
          <button className="btn" disabled={!!busy || !full} onClick={() => act('start')} data-testid="button-start"><Play size={15} />Start match</button>
          <button className="btn secondary" disabled={!!busy || full} onClick={() => act('fill_bots', {}, 'Empty seats filled with bots.')} data-testid="button-fill-bots"><Bot size={15} />Fill with bots</button>
          <button className="btn secondary" disabled={!!busy} onClick={() => act('start_with_bots')} data-testid="button-start-with-bots"><Swords size={15} />Start with bots</button>
          <button className="btn danger" disabled={!!busy} onClick={() => { if (confirm('Close this room for everyone?')) void act('close'); }} data-testid="button-close-room"><X size={15} />Close room</button>
        </>}
        <button className="btn ghost" disabled={!!busy} onClick={() => act('leave')} data-testid="button-leave"><LogOut size={15} />{quick ? 'Cancel search' : 'Leave'}</button>
      </div>
      {!quick && !isHost && <p className="row-sub">Only the host can start, fill or remove seats. The roster locks once the match starts.</p>}
    </section>
  </>;
}

type AvatarDirectory = ReturnType<typeof usePlayerAvatars>;
function Battle({ state, picked, setPicked, busy, act, serverNow, team2, teamTotal, live, liveLabel, avatars, forfeit }: { state: OnlineState; picked: number | null; setPicked: (n: number | null) => void; busy: string; act: ActFn; serverNow: number; team2: boolean; teamTotal: (t: number) => number; live: boolean; liveLabel: string; avatars: AvatarDirectory; forfeit: () => Promise<void> }) {
  const { room, seats, self, match } = state;
  const lastTap = useRef<{ slot: number; turn: number; at: number } | null>(null);
  const shownBiome = match ? ((match.state === 'revealing' || (match.state === 'completed' && Boolean(match.reveal_until) && new Date(match.reveal_until!).getTime() > serverNow)) && match.last_reveal ? match.last_reveal.challenge : (room.schedule[match.turn - 1] || room.schedule[room.schedule.length - 1]))?.biome : null;
  const shownTurn = match && (match.state === 'revealing' || (match.state === 'completed' && Boolean(match.reveal_until) && new Date(match.reveal_until!).getTime() > serverNow)) && match.last_reveal ? match.last_reveal.turn : match?.turn ?? 0;
  const arenaBg = useArenaBackground(shownBiome, match?.id ?? '', shownTurn);
  if (!match) return null;
  const total = room.schedule.length;
  const challenge = room.schedule[match.turn - 1] || room.schedule[total - 1];
  const timed = match.turn_timed !== false;
  const left = timed ? Math.max(0, Math.ceil((new Date(match.deadline).getTime() - serverNow) / 1000)) : 0;
  const revealing = match.state === 'revealing' || (match.state === 'completed' && Boolean(match.reveal_until) && new Date(match.reveal_until!).getTime() > serverNow);
  const revealSeconds = Math.max(0, Math.ceil((new Date(match.reveal_until || '').getTime() - serverNow) / 1000));
  const reveal = match.last_reveal;
  const highestHandPower = highestPowerInHand(self.hand);
  const pointMultiplier = revealing && reveal ? (reveal.point_multiplier ?? 1) : match.turn === 6 ? 2 : 1;
  const lowestSlot = self.hand.length ? Math.min(...self.hand.map((c) => c.slot)) : null;
  const pct = Math.min(100, (left / room.turn_seconds) * 100);
  const chosen = self.submitted ? (self.submitted_slot ?? picked) : picked;
  const played = revealing ? match.turn : match.turn - 1;
  const handSize = Number(match.starting_hand_size) > 0 ? Number(match.starting_hand_size) : 12;
  const drawPile = self.draw_pile_count ?? Math.max(0, 12 - Math.min(12, handSize + Math.min(match.turn - 1, total - 1)));
  const waiting = seats.filter((s) => !s.submitted).length;
  const hits = (c: { element: string; secondary_element?: string | null }, biome: ElementType) => cardHasElement({ element: c.element as ElementType, secondary_element: (c.secondary_element || null) as ElementType | null }, biome);
  const showReveal = revealing && reveal;
  const tapCard = (slot: number) => {
    if (busy || revealing || self.submitted || self.forfeited) return;
    const at = Date.now(); const previous = lastTap.current;
    setPicked(slot);
    if (previous?.slot === slot && previous.turn === match.turn && at - previous.at <= 700) {
      lastTap.current = null; void act('submit', { turn: match.turn, slot });
    } else lastTap.current = { slot, turn: match.turn, at };
  };
  return <div className={`bt-arena ${arenaBg ? 'gbg-host' : ''}`} data-testid="online-arena">
    <GameBackdrop entry={arenaBg} tone="arena" />
    <header className="bt-top">
      <div className="bt-turn"><span className="eyebrow">{room.ranked ? 'Simple Mode' : 'Casual'} · {room.mode} · {room.ranked ? 'League-scaled bots' : 'Normal bots'}</span><strong data-testid="text-turn">Turn {match.turn}<small>/{total}</small></strong></div>
      {room.status === 'active' && !self.forfeited && <ArenaForfeitButton online disabled={!!busy} onConfirm={forfeit} testId="button-online-forfeit" />}
      <div className="bt-dots" aria-hidden="true">{room.schedule.map((_, i) => <span key={i} className={i < match.turn - 1 ? 'done' : i === match.turn - 1 ? 'now' : ''} />)}</div>
      <span className={`bt-live ${live ? 'ok' : 'bad'}`} title={`Realtime: ${liveLabel}`} data-testid="status-live">{live ? <Wifi size={13} /> : <WifiOff size={13} />}<em>{liveLabel}</em></span>
      <div className={`ol-timer bt-timer ${timed && left <= 5 && !revealing ? 'hot' : ''}`} data-testid="text-timer" title={!timed ? 'Take as long as you need to choose a card.' : undefined}>{(timed || revealing) && <Clock3 size={13} />}{revealing ? `Reveal · ${revealSeconds}s` : timed ? `${left}s` : 'No timer'}</div>
    </header>
    <ArenaAudioControls gameKey={`online:${match.id}`} active={match.state !== 'completed' && !self.forfeited} won={match.state === 'completed' && !self.forfeited && !!match.winners?.includes(self.seat)} revealKey={showReveal ? `${match.id}-${reveal.turn}` : undefined} cards={showReveal ? reveal.cards : []} />
    {(timed || revealing) && <div className="ol-timebar"><span style={{ transform: `scaleX(${revealing ? 1 : pct / 100})` }} /></div>}
    <ArenaObjective challenge={showReveal ? reveal.challenge : challenge} multiplier={pointMultiplier} heading={showReveal ? `Turn ${reveal.turn} result` : challenge.ranked ? 'Simple Mode objectives' : 'Objectives'} />
    {team2 && <div className="bt-teams" data-testid="text-team-totals"><span>Team 1 <b>{teamTotal(0)}</b></span><span>Team 2 <b>{teamTotal(1)}</b></span></div>}
    <div className={`bt-scores n${seats.length}`}>{seats.map((s) => <div key={s.seat} className={`bt-score ${s.seat === self.seat ? 'me' : ''} ${!s.is_bot && !s.connected ? 'dc' : ''}`} data-testid={`seat-${s.seat}`}>
      <span className="bt-score-name"><PlayerAvatar name={s.username} bot={s.is_bot} imageUrl={s.user_id ? avatars.get(s.user_id)?.avatar_url : null} borderKey={s.user_id ? avatars.get(s.user_id)?.avatar_border : null} hatKey={s.user_id ? avatars.get(s.user_id)?.avatar_hat : null} size={25} />{s.seat === self.seat ? 'You' : s.username}{team2 && <small className="pill">Team {(s.team ?? s.seat % 2) + 1}</small>}</span>
      <span className="bt-score-state">{revealing ? (reveal ? `+${reveal.points[s.seat] ?? 0}` : '') : s.submitted ? <><Check size={10} />in</> : '...'}</span>
      <b>{match.scores[s.seat] ?? 0}</b>
    </div>)}</div>
    {self.bot_controlled && <div className="notice bt-note" data-testid="notice-bot-control">A bot took over after a disconnect. Reconnecting restores your next choice.</div>}
    {!revealing && match.turn === 1 && !self.submitted && !self.forfeited && <ArenaPlayHint />}
    <div className="bt-stage" aria-live="polite">
      {showReveal ? <div className={`bt-hand reveal n${reveal.cards.length} ${!team2 && reveal.cards.length === 4 ? 'ffa' : ''}`} key={reveal.turn} data-testid="panel-reveal" aria-label="Cards revealed this turn">{reveal.cards.map((c, i) => { const seat = seats.find((s) => s.seat === c.seat); return <ArenaCard key={`${c.seat}-${c.id}`} card={c} hit={hits(c, reveal.challenge.biome)} selected={c.seat === self.seat} style={{ animationDelay: `${i * 110}ms` }} testId={`reveal-${c.seat}`} footer={<><span>{c.seat === self.seat ? 'You' : seat?.username || `Seat ${c.seat + 1}`}{team2 && seat ? ` · Team ${(seat.team ?? seat.seat % 2) + 1}` : ''}{c.automatic ? ' · auto' : ''}</span><BattlePoints compact={!team2 && reveal.cards.length === 4} awarded={reveal.points[c.seat] ?? 0} parts={cardPointParts(c, reveal.challenge, reveal.turn, reveal.cards.filter(other => other.seat !== c.seat))} /></>} />; })}</div>
        : <ArenaHand>{self.hand.map((c) => <ArenaCard key={c.slot} card={c} selected={chosen === c.slot} hit={hits(c, challenge.biome)} disabled={self.forfeited || self.submitted || revealing || !!busy} onClick={() => tapCard(c.slot)} footer={<CardPointEstimate preview={cardPointPreview(c, challenge, match.turn)} strongestInHand={room.ranked && highestHandPower !== null && c.power === highestHandPower} />} testId={`button-card-${c.slot}`} />)}
          {!self.hand.length && <p className="row-sub">Waiting for the server to deal your hand.</p>}</ArenaHand>}
    </div>
    <div className="bt-foot">
      <div className="bt-piles" data-testid="text-piles"><span><Layers size={12} />Deck {drawPile}</span><span>Played {played}</span><span>Hand {self.hand.length}</span></div>
      {revealing ? <div className="bt-msg">Cards on the table. {match.turn === 6 ? 'Results' : 'Next turn'} in {revealSeconds}s.</div>
        : self.forfeited ? <div className="bt-msg">Forfeited · no rewards</div>
        : self.submitted ? <div className="bt-msg ok" data-testid="notice-submitted"><Check size={14} />Locked in. Waiting for {waiting} seat{waiting === 1 ? '' : 's'}.</div>
        : <button className="btn bt-submit" disabled={picked == null || !!busy} onClick={() => act('submit', { turn: match.turn, slot: picked })} data-testid="button-submit-card">{busy === 'submit' ? 'Sending...' : picked == null ? `Choose a card${timed && lowestSlot != null ? ' · timeout plays lowest drawn slot' : ''}` : <>Lock in {self.hand.find((c) => c.slot === picked)?.name} <Check size={15} /></>}</button>}
    </div>
    <p className="bt-rule">Start with 5 cards and draw 1 before turns 2 to 6.</p>
  </div>;
}

function Results({ state, team2, teamTotal, avatars, notify }: { state: OnlineState; team2: boolean; teamTotal: (t: number) => number; avatars: AvatarDirectory; notify: OnlineProps['notify'] }) {
  const { seats, self, match, reward, room } = state;
  const scores = match?.scores ?? [];
  const ranked = [...seats].sort((a, b) => (scores[b.seat] ?? 0) - (scores[a.seat] ?? 0));
  const winners = match?.winners ?? [];
  const outcome = reward?.outcome;
  useGameVictory(match ? `online:${match.id}` : undefined, outcome === 'win', false);
  const eco = useEconomy();
  const [viewing, setViewing] = useState<OnlineState['seats'][number] | null>(null);
  const [friendStatus, setFriendStatus] = useState<Record<string, string>>({});
  const addFriend = async (s: OnlineState['seats'][number]) => {
    if (!s.user_id) return;
    setFriendStatus(old => ({ ...old, [s.user_id!]: 'Sending…' }));
    try {
      const result = await sendFriendRequest(s.username);
      const label = result.status === 'already_friends' || result.status === 'accepted' ? 'Friends' : 'Request sent';
      setFriendStatus(old => ({ ...old, [s.user_id!]: label })); notify(label, 'success');
    } catch (e) { setFriendStatus(old => { const next = { ...old }; delete next[s.user_id!]; return next; }); notify(errText(e), 'error'); }
  };
  const ecoReload = eco.reload;
  useEffect(() => { void ecoReload(); }, [reward?.xp, ecoReload]);
  const coins = coinsForMatch(eco.state, [match?.id, room.id]);
  return <>
    {reward && match && <CompletionBonus source="online" id={match.id} />}
    <div className={`ol-hero result ${outcome || ''}`}><div className="eyebrow">Match complete · {room.mode}</div>
      <h1 data-testid="text-outcome">{outcome === 'win' ? 'Victory.' : outcome === 'draw' ? 'A dead heat.' : outcome === 'loss' ? 'Outplayed this time.' : 'Results recorded.'}</h1>
      {room.mode === 'battle-royale' && <p data-testid="arena-result-placement">You placed {ordinal(arenaPlace(scores, self.seat))} of 4. Top two places count as wins.</p>}
       {reward ? <div className="ol-reward"><span className="pill" data-testid="text-xp">+{reward.xp} Account XP</span>{coins && <span className="pill" data-testid="text-coins">{coins.total > 0 ? '+' : ''}{coins.total} coins</span>}{reward.level_after > reward.level_before && <span className="level-up" data-testid="text-levelup"><Crown size={14} />Level {reward.level_before} to {reward.level_after}</span>}</div>
         : <p className="ol-hero-sub">{self.forfeited ? 'You forfeited. No rewards were granted.' : 'Confirming your reward…'}</p>}
       {reward && (reward.xp > 0 || (coins?.total ?? 0) > 0) && <HumanRewardMultiplierDisclosure
         receipt={{ ...reward, human_match_coin_bonus: reward.human_match_coin_bonus
           ?? (coins?.events.find(e => e.kind === 'match')?.details?.human_match_coin_bonus as number | undefined) }}
         testId="text-online-reward-multipliers"
       />}
      {coins && <MatchCoinBreakdown events={coins.events} />}
    </div>
    <ArenaFeatsGuide />
    {team2 && <div className="ol-teams light"><span>Team 1 <b>{teamTotal(0)}</b></span><span>Team 2 <b>{teamTotal(1)}</b></span></div>}
    <section className="panel"><div className="ol-seats">{ranked.map((s) => <div key={s.seat} className={`ol-seat ${s.seat === self.seat ? 'me' : ''}`} data-testid={`result-${s.seat}`}>
      <PlayerAvatar name={s.username} bot={s.is_bot} imageUrl={s.user_id ? avatars.get(s.user_id)?.avatar_url : null} borderKey={s.user_id ? avatars.get(s.user_id)?.avatar_border : null} hatKey={s.user_id ? avatars.get(s.user_id)?.avatar_hat : null} size={38} />
      <div className="row-main"><div className="row-title">{s.username}</div><div className="ol-badges">{team2 && <span className="ol-badge">Team {(s.team ?? s.seat % 2) + 1}</span>}{winners.includes(s.seat) && !s.forfeited && <span className="ol-badge ok">Winner</span>}{s.is_bot && <span className="ol-badge bot">Bot</span>}{s.forfeited && <span className="ol-badge warn">Forfeited</span>}</div>{!s.is_bot && s.user_id && s.seat !== self.seat && match && <div className="ol-result-social"><button className="btn ghost" onClick={() => setViewing(s)} data-testid={`button-match-profile-${s.seat}`}>View profile</button><button className="btn secondary" disabled={Boolean(friendStatus[s.user_id])} onClick={() => void addFriend(s)} data-testid={`button-match-friend-${s.seat}`}>{friendStatus[s.user_id] || 'Add friend'}</button></div>}</div>
      <span className="ol-score">{scores[s.seat] ?? 0}</span></div>)}</div></section>
    <div className="ol-actions"><ArenaPlayAgain
      userId={seats.find(s => s.seat === self.seat)?.user_id}
      source={{ roomId: room.id }}
      ranked={room.ranked}
      previousOpponents={seats
        .filter((seat) => seat.seat !== self.seat && seat.user_id && !seat.is_bot && !seat.forfeited)
        .map((seat) => ({ userId: seat.user_id!, username: seat.username }))}
      notify={notify}
    /><Link href="/" className="btn secondary" data-testid="link-home">Home</Link><Link href="/history" className="btn ghost" data-testid="link-history">Match log</Link></div>
    {viewing?.user_id && match && <OpponentProfile matchId={match.id} seat={viewing} avatars={avatars} onClose={() => setViewing(null)} />}
  </>;
}

function OpponentProfile({ matchId, seat, avatars, onClose }: { matchId: string; seat: OnlineState['seats'][number]; avatars: AvatarDirectory; onClose: () => void }) {
  const [profile, setProfile] = useState<FriendProfile | null>(null);
  const [error, setError] = useState('');
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    let alive = true;
    loadOnlineOpponentProfile(matchId, seat.user_id!).then(value => { if (alive) setProfile(value); }).catch(e => { if (alive) setError(errText(e)); });
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', key);
    return () => { alive = false; window.removeEventListener('keydown', key); };
  }, [matchId, seat.user_id]);
  const avatar = avatars.get(seat.user_id!);
  return <div className="ol-profile-overlay" role="dialog" aria-modal="true" aria-label={`${seat.username}'s profile`} onClick={onClose}>
    <section className="panel ol-profile-dialog" onClick={event => event.stopPropagation()}>
      <button type="button" className="btn secondary" style={{ float: 'right' }} onClick={onClose} aria-label="Back to match"><ArrowLeft size={15} />Back</button>
      <PlayerAvatar name={seat.username} imageUrl={avatar?.avatar_url} borderKey={avatar?.avatar_border} hatKey={avatar?.avatar_hat} size={64} />
      <h2>{seat.username}</h2>
      {error ? <p className="notice error" role="alert">{error}</p> : !profile ? <p className="row-sub">Loading profile…</p> : <div className="ol-profile-stats">
        <span>Level <b>{profile.level}</b></span><span>Lifetime XP <b>{profile.total_xp.toLocaleString()}</b></span>
        <span>Wins <b>{profile.wins}</b></span><span>Losses <b>{profile.losses}</b></span>
        <span>Matches <b>{profile.matches_played}</b></span><span>Owned cards <b>{profile.collection_size}</b></span>
      </div>}
    </section>
  </div>;
}

/* ---------------- History ---------------- */
export function OnlineHistoryPanel() {
  const [rows, setRows] = useState<OnlineHistoryEntry[] | null>(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);
  const load = useCallback(() => { setError(''); setRows(null); onlineHistory().then((r) => setRows(r ?? [])).catch((e) => { setError(errText(e)); setRows([]); }); }, []);
  useEffect(() => { load(); }, [load]);
  const list = useMemo(() => rows ?? [], [rows]);
  const recent = list.slice(0, 20);
  const pageCount = Math.max(1, Math.ceil(recent.length / 10));
  const visible = recent.slice(page * 10, page * 10 + 10);
  useEffect(() => { setPage((current) => Math.min(current, pageCount - 1)); }, [pageCount]);
  return <section className="panel ol-history" data-testid="panel-online-history">
    <div className="section-head" style={{ marginTop: 0 }}><h2><Globe2 size={18} /> Online matches</h2><Link href="/online" className="text-link" data-testid="link-history-online">Play online <ArrowRight size={13} /></Link></div>
    {rows === null ? <div className="loading-shimmer" style={{ height: 70 }} />
      : error ? <div className="notice error" role="alert">{error}<div style={{ marginTop: 8 }}><button className="btn secondary" onClick={load} data-testid="button-retry-history"><RefreshCw size={14} /> Retry</button></div></div>
      : !recent.length ? <p className="row-sub">No online matches recorded yet.</p>
      : <>
        {visible.map((r) => <div key={r.match_id} className="history-row" data-testid={`row-online-${r.match_id}`}><div className="match-icon"><Globe2 size={17} /></div><div className="row-main"><div className="row-title">{r.mode} · {r.difficulty} · {r.outcome}</div><div className="row-sub">{new Date(r.completed_at || r.created_at).toLocaleString()} · scores {r.scores.join(' / ')}</div></div><span className="pill">{r.xp} XP</span></div>)}
        <div className="eco-pager" aria-label="Online match pages">
          <button className="btn secondary" disabled={page === 0} onClick={() => setPage((current) => current - 1)} data-testid="button-online-history-prev">Previous</button>
          <span className="row-sub">Showing {page * 10 + 1}–{Math.min(page * 10 + 10, recent.length)} of {recent.length} most recent online matches · Page {page + 1} of {pageCount}</span>
          <button className="btn secondary" disabled={page + 1 >= pageCount} onClick={() => setPage((current) => current + 1)} data-testid="button-online-history-next">Next</button>
        </div>
      </>}
  </section>;
}
