import { useMemo } from 'react';
import { ArrowRight, Bot, Check, Clock3, Compass, RefreshCw, Shield, Swords, UserRoundPlus, Users, X } from 'lucide-react';
import grizzlyBearBaseArt from '../assets/trophy-wars-grizzly-base.png';
import grizzlyBearSpikyArmorArt from '../assets/trophy-wars-grizzly-spiky-armor-ivory.png';
import './trophy-wars-lobby.css';
import { HumanMatchBonusNote } from './human-match-reward';

export type TrophyWarsLobbyMode = 'solo' | 'matchmaking' | 'friend' | 'bot';
export type TrophyWarsLobbyState = {
  id: string;
  mode: 'matchmaking' | 'friend' | 'bot';
  status: 'waiting' | 'starting' | 'started' | 'cancelled' | 'expired';
  host_name: string;
  invited_name: string | null;
  guest_name: string | null;
  expires_at: string;
  selectionSecondsLeft?: number;
  my_confirmed?: boolean;
  partner_confirmed?: boolean;
};

export type TrophyWarsLobbyProps = {
  mode: TrophyWarsLobbyMode;
  onModeChange: (mode: TrophyWarsLobbyMode) => void;
  lobby?: TrophyWarsLobbyState;
  incomingInvite: boolean;
  busy: boolean;
  canStart?: boolean;
  onInvite: () => void;
  onCancel: () => void;
  onRefresh: () => void;
};

const MODES: {
  id: TrophyWarsLobbyMode;
  label: string;
  summary: string;
  icon: typeof Swords;
  eyebrow: string;
}[] = [
  { id: 'solo', label: 'Solo patrol', summary: 'Take the field on your own.', icon: Shield, eyebrow: '01 / ALONE' },
  { id: 'matchmaking', label: 'Find a partner', summary: 'Pair up with an available player.', icon: Compass, eyebrow: '02 / OPEN MATCH' },
  { id: 'friend', label: 'Bring a friend', summary: 'Invite someone you already know.', icon: UserRoundPlus, eyebrow: '03 / PRIVATE' },
  { id: 'bot', label: 'Train with a bot', summary: 'Coordinate against a steady ally.', icon: Bot, eyebrow: '04 / PRACTICE' },
];

const STATUS_COPY: Record<TrophyWarsLobbyState['status'], { title: string; detail: string }> = {
  waiting: { title: 'Waiting at the trailhead', detail: 'Your partner has not joined yet.' },
  starting: { title: 'Choose your three trophies', detail: 'Confirm within 30 seconds. The match starts when both players are ready.' },
  started: { title: 'The expedition is ready', detail: 'Your co-op lobby has started.' },
  cancelled: { title: 'This expedition was cancelled', detail: 'The lobby is no longer accepting players.' },
  expired: { title: 'The trail went quiet', detail: 'This lobby expired before a partner joined.' },
};

function formatExpiry(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Expiry time unavailable';
  return `Closes ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date)}`;
}

export function TrophyWarsLobby({
  mode,
  onModeChange,
  lobby,
  incomingInvite,
  busy,
  canStart = true,
  onInvite,
  onCancel,
  onRefresh,
}: TrophyWarsLobbyProps) {
  const expiry = useMemo(() => lobby ? formatExpiry(lobby.expires_at) : '', [lobby?.expires_at]);
  const status = lobby ? STATUS_COPY[lobby.status] : null;
  const selectedMode = MODES.find((item) => item.id === mode) ?? MODES[0]!;
  const ActionIcon = mode === 'matchmaking' ? Users : mode === 'friend' ? UserRoundPlus : mode === 'bot' ? Bot : Swords;
  const actionLabel = mode === 'matchmaking'
    ? 'Find a co-op partner'
    : mode === 'friend'
      ? 'Create friend lobby'
      : mode === 'bot'
        ? 'Start bot co-op'
        : 'Enter the arena';

  return (
    <section className="tw-lobby" aria-labelledby="tw-lobby-title" aria-busy={busy}>
      <div className="tw-lobby-landscape" aria-hidden="true">
        <span className="tw-lobby-contour tw-lobby-contour-one" />
        <span className="tw-lobby-contour tw-lobby-contour-two" />
        <span className="tw-lobby-contour tw-lobby-contour-three" />
        <span className="tw-lobby-pin"><Swords size={17} /></span>
      </div>

      <header className="tw-lobby-heading">
        <div>
          <p className="tw-lobby-kicker">TROPHY WARS <span>·</span> FIELD BRIEFING</p>
          <h2 id="tw-lobby-title">Choose your patrol</h2>
          <p className="tw-lobby-lede">Choose how to enter the field. The map is selected when the match begins.</p>
        </div>
        <div className="tw-lobby-heading-mark" aria-hidden="true"><Compass size={23} /></div>
      </header>

      {incomingInvite && (
        <div className="tw-lobby-incoming" role="status">
          <span className="tw-lobby-incoming-mark"><UserRoundPlus size={17} /></span>
          <span><strong>You were invited to co-op.</strong><small>Choose your three trophies below, then join the lobby.</small></span>
          <button type="button" className="tw-lobby-icon-button" onClick={onRefresh} disabled={busy} aria-label="Refresh invitation status">
            <RefreshCw size={16} />
          </button>
        </div>
      )}

      {lobby && status && (
        <section className={`tw-lobby-status is-${lobby.status}`} aria-live="polite" aria-label="Lobby status">
          <div className="tw-lobby-status-top">
            <span className="tw-lobby-status-symbol" aria-hidden="true">
              {lobby.status === 'started' ? <Check size={18} /> : lobby.status === 'cancelled' ? <X size={18} /> : <Clock3 size={18} />}
            </span>
            <div className="tw-lobby-status-copy">
              <div className="tw-lobby-status-titleline">
                <span className="tw-lobby-status-label">{lobby.status}</span>
                <span className="tw-lobby-expiry">
                  {lobby.status === 'starting' ? `${lobby.selectionSecondsLeft ?? 30}s left` : expiry}
                </span>
              </div>
              <h3>{status.title}</h3>
              <p>{status.detail}</p>
              {lobby.status === 'starting' && (
                <p className="tw-lobby-selection-players">
                  You: {lobby.my_confirmed ? 'confirmed' : 'selecting'} · Partner: {lobby.partner_confirmed ? 'confirmed' : 'selecting'}
                </p>
              )}
            </div>
          </div>
          <div className="tw-lobby-roster" aria-label="Lobby players">
            <div className="tw-lobby-player">
              <span className="tw-lobby-avatar">{lobby.host_name.slice(0, 1).toUpperCase() || 'H'}</span>
              <span><small>HOST</small><strong>{lobby.host_name}</strong></span>
            </div>
            <div className="tw-lobby-roster-link" aria-hidden="true" />
            <div className={`tw-lobby-player ${lobby.guest_name ? 'is-present' : 'is-pending'}`}>
              <span className="tw-lobby-avatar">{lobby.guest_name ? lobby.guest_name.slice(0, 1).toUpperCase() : <Users size={15} />}</span>
              <span><small>{lobby.guest_name ? 'PARTNER' : 'PARTNER'}</small><strong>{lobby.guest_name ?? lobby.invited_name ?? 'Waiting for a partner'}</strong></span>
            </div>
          </div>
          <div className="tw-lobby-status-actions">
            {lobby.status === 'waiting' && (
              incomingInvite
                ? <button type="button" className="tw-lobby-button is-primary" onClick={onInvite} disabled={busy || !canStart}>
                    <UserRoundPlus size={15} /> Join with these three
                  </button>
                : lobby.mode === 'friend'
                  ? <button type="button" className="tw-lobby-button is-primary" onClick={onInvite} disabled={busy}>
                      <UserRoundPlus size={15} /> {lobby.invited_name ? 'Invite another friend' : 'Invite a friend'}
                    </button>
                  : null
            )}
            {lobby.status === 'waiting' && (
              <button type="button" className="tw-lobby-button is-quiet" onClick={onCancel} disabled={busy}>
                <X size={15} /> Cancel lobby
              </button>
            )}
            {(lobby.status === 'cancelled' || lobby.status === 'expired') && (
              <button type="button" className="tw-lobby-button is-quiet" onClick={onCancel} disabled={busy}>
                <X size={15} /> Choose another mode
              </button>
            )}
            <button type="button" className="tw-lobby-button is-refresh" onClick={onRefresh} disabled={busy}>
              <RefreshCw size={15} className={busy ? 'is-spinning' : ''} /> {busy ? 'Checking…' : 'Refresh status'}
            </button>
          </div>
        </section>
      )}

      {!lobby && (
        <>
          <div className="tw-lobby-modes" role="radiogroup" aria-label="Choose a Trophy Wars mode">
            {MODES.map((item) => {
              const Icon = item.icon;
              const selected = mode === item.id;
              return (
                <button
                  type="button"
                  key={item.id}
                  role="radio"
                  aria-checked={selected}
                  className={`tw-lobby-mode ${selected ? 'is-selected' : ''}`}
                  onClick={() => onModeChange(item.id)}
                  disabled={busy}
                >
                  <span className="tw-lobby-mode-top"><span>{item.eyebrow}</span><Icon size={18} /></span>
                  <strong>{item.label}</strong>
                  <small>{item.summary}</small>
                  <span className="tw-lobby-radio" aria-hidden="true">{selected && <span />}</span>
                </button>
              );
            })}
          </div>

          <section className="tw-lobby-evolution-example" aria-labelledby="tw-lobby-evolution-title">
            <div className="tw-lobby-evolution-copy">
              <span className="tw-lobby-evolution-kicker">TROPHY EVOLUTION · VISUAL EXAMPLE</span>
              <h3 id="tw-lobby-evolution-title">Grizzly Bear, evolved</h3>
              <p>Prompt: “evolve and give it spiky armor”</p>
              <small>Visual example only · not a playable trophy</small>
            </div>
            <div className="tw-lobby-evolution-pair" aria-label="Before and after trophy artwork">
              <figure className="tw-lobby-evolution-card">
                <div className="tw-lobby-evolution-art">
                  <img src={grizzlyBearBaseArt} alt="Grizzly Bear trophy before evolution" loading="lazy" />
                </div>
                <figcaption><span>BEFORE</span><strong>Grizzly Bear</strong></figcaption>
              </figure>
              <ArrowRight className="tw-lobby-evolution-arrow" size={20} aria-hidden="true" />
              <figure className="tw-lobby-evolution-card is-evolved">
                <div className="tw-lobby-evolution-art">
                  <img src={grizzlyBearSpikyArmorArt} alt="Grizzly Bear trophy evolved with spiky armor" loading="lazy" />
                </div>
                <figcaption><span>EVOLVED</span><strong>Spiky Armor</strong></figcaption>
              </figure>
            </div>
          </section>

          <div className="tw-lobby-footer">
            <div className="tw-lobby-selected">
              <span className="tw-lobby-selected-icon"><ActionIcon size={17} /></span>
              <span><small>SELECTED ROUTE</small><strong>{selectedMode.label}</strong></span>
            </div>
            <button
              type="button"
              className="tw-lobby-button is-primary"
              onClick={onInvite}
              disabled={busy || !canStart}
            >
              <ActionIcon size={16} />
              {busy ? 'Preparing…' : actionLabel}
            </button>
          </div>
        </>
      )}

      {(mode === 'matchmaking' || mode === 'friend') && (
        <HumanMatchBonusNote testId="notice-trophy-wars-human-match-bonus" />
      )}
      <p className="tw-lobby-footnote"><span /> Ridgeback Pines · Co-op field channel</p>
    </section>
  );
}

export default TrophyWarsLobby;
