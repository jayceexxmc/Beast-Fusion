import { createPortal } from 'react-dom';
import { playerErrorMessage } from '@/lib/player-message';
import { GameSoundToggle, useSoundEvents, useGameVictory, useGameDefeat } from '@/components/game-audio';
import { cardSoundEvents } from '@/lib/game-sound-events';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createRefreshQueue } from '@/lib/performance';
import { Link, useLocation, useParams, useSearch } from 'wouter';
import { ArrowLeft, BookOpen, Bot, Globe2, Check, Coins, Copy, Dices, Hand, HeartPulse, Layers, LogOut, Play, RefreshCw, Swords, Target, Trash2, Trophy, Users, X } from 'lucide-react';
import { cardImageUrl, requireDb } from '@/lib/beast-db';
import { CardArtworkMedia } from '@/components/card-artwork-media';
import { displayAnimalName } from '@/lib/animal-name-display';
import { ProceduralArt } from '@/components/card-traits';
import { PlayerAvatar } from '@/components/player-avatar';
import { RoomFriendInviteButton } from '@/components/room-friend-invite';
import { LobbyCoinShield } from '@/components/lobby-coin-shield';
import { MAX_COIN_SHIELDS_PER_MATCH, maximumCoinShieldsForWager } from '@/lib/coin-shield-utils';
import { loadFriendsState, loadMinigameOpponentProfile, sendFriendRequest, type FriendProfile } from '@/lib/friends-db';
import { useEconomy } from '@/components/economy-provider';
import {
  GAME_META, MINIGAME_CURRENT_ROOM_CHANGE_KEY, MiniError, miniCreate, miniCurrent, miniFillBots, miniJoin, miniLeave, miniPlay, miniBoardMove, miniPublicCreate, miniPublicJoin, miniChooseTeam, miniTeamSwitchAction, miniStartWithBots, miniReady, miniUnready, miniStart, miniState, miniSetStakes, miniOfflinePrepare, miniOfflineComplete, subscribeRoom,
  type BoardRoomMove, type CoinMultiplier, type CoinMultiplierChoice, type ConnectFourDifficulty, type CurrentMiniRoom, type MiniCard, type MiniColor, type MiniGame, type MiniSeat, type PlayAction, type PublicRoomState, type MiniOfflineAction,
} from '@/lib/minigames-db';
import { weeklyBoardHref } from '@/lib/minigame-weekly-db';
import { botAction, canPlayYouKnowDrawFour, CONNECT_FOUR_REWARDS, holdYouKnowMove, isLegalYouKnowPlay, playGame, projectGame, type MiniState as FullMiniState, type Seat as EngineSeat } from '@workspace/game-engines';
import { useOfflineYouKnowBot } from '@/components/use-offline-youknow-bot';
import {
  deleteOfflineSession, listOfflineSessions, listPendingOfflineCompletions, markOfflineCompletionSynced, queueOfflineCompletion,
  removeSyncedOfflineCompletion, saveOfflineSession, type OfflineCompletion, type OfflineSession,
} from '@/lib/offline-minigame-store';
import { YouKnowAvatarTable } from '@/components/youknow-avatar-table';
import { GameFullscreen } from '@/components/game-fullscreen';
import { MinigameWeeklyLink } from '@/components/minigame-weekly-link';
import { YouKnowOrientationToggle } from '@/components/youknow-orientation';
import { MinigameMonthlyLeagueProgress, MinigameMonthlyLeagueProvider } from '@/components/minigame-monthly-leagues';
import { TrophyWarsHubCard } from '@/components/trophy-wars-hub-card';
import { MinigameBoardRoom } from '@/components/minigame-board-room';
import { CompletionBonus } from '@/components/completion-bonus';
import { MinigameTreasureBonus } from '@/components/minigame-treasure-bonus';
import { HumanMatchBonusNote, HumanRewardMultiplierDisclosure } from '@/components/human-match-reward';
import { GameBackdrop, useRoomBackground } from '@/components/game-backdrop';
import { beastdokuBiomeFor } from '@/lib/beastdoku-biomes';
import { GAME_BIOME_ART } from '@/lib/game-biome-art';
import type { GameBackground } from '@/lib/game-backgrounds-db';
import { PublicRoomList, modeLabel } from '@/components/public-rooms';
import { YouKnowVictory } from '@/components/youknow-victory';
import { CoinTally } from '@/components/coin-tally';
import { youKnowDisplayCoins } from '@/lib/youknow-presentation';
import { getAmericanSeason } from '@/lib/seasons';
import { useHubAppearance } from '@/components/hub-appearance-provider';
import './minigames.css';
import './blackjack-mobile.css';
import './youknow-leaderboard.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
type Props = { refresh: () => void; notify: Notify };
const COLORS: MiniColor[] = ['red', 'yellow', 'green', 'blue'];
const MINIGAME_HELP = [
  { title: 'Beast Peggle', id: 'beast-peggle', href: '#minigame-beast-peggle', label: 'Play Beast Peggle', copy: 'Aim and launch a ball to clear every orange peg. Bank shots, blue and purple pegs, a moving bucket, and the green-peg path preview help you build a score. Win levels to earn coins and account XP, grow a streak, and compete for the weekly high score.' },
  { title: 'YouKnow', id: 'youknow', href: '#minigame-youknow', label: 'Find YouKnow', copy: 'Play a card matching the discard’s color or value, or use a wild. Action cards change the turn. Call YouKnow before playing your last card or draw two. Choose free-for-all or 2v2.' },
  { title: 'Blackjack', id: 'blackjack', href: '#minigame-blackjack', label: 'Find Blackjack', copy: 'Hit to take another card or stand to keep your total. Beat the dealer by finishing closer to 21 without going over. Read the wager and result rules shown at the table before you play.' },
  { title: 'Connect Four', id: 'connect-four', href: '#minigame-connect-four', label: 'Find Connect Four', copy: 'Choose a column to drop your piece. Connect four horizontally, vertically, or diagonally before your opponent. Play a bot at your chosen difficulty, or create a private room or join a public 1v1 match.' },
  { title: 'Chess', id: 'chess', href: '#minigame-chess', label: 'Find Chess', copy: 'Move pieces by their standard chess rules and checkmate the opposing king. Play a bot or use the player-versus-player card for a private or public match. In player matches, three minutes without a move counts as resignation, with a warning at 30 seconds; you can invite your last opponent to a rematch.' },
  { title: 'Checkers', id: 'checkers', href: '#minigame-checkers', label: 'Find Checkers', copy: 'Play American Checkers on dark squares. Captures are mandatory, multi-jumps must be completed, and kings move and capture in either diagonal direction. Play a bot or open a private or public player match. In player matches, three minutes without a move counts as resignation, with a warning at 30 seconds; you can invite your last opponent to a rematch.' },
  { title: 'Gladiator Pit', id: 'gladiator-pit', href: '/minigames/gladiator-pit', label: 'Enter the Pit', copy: 'Each hour, choose one of two fighters and bet 1–5,000 coins. Longer-shot odds can pay more. A losing bet costs the wager plus the listed potential profit; Coin Shields are not used. Wins automatically return the reserve and pay profit and XP when the fight settles.' },
  { title: 'Trophy Wars', id: 'trophy-wars', href: '/minigames/trophy-wars', label: 'Build a team', copy: 'Choose six trophies for solo play or three each with a friend or bot teammate. Solo teams need a Tank; co-op allows at most one Tank per player and needs one on the combined team. Maps are chosen randomly from the Forest Realm. Deploy one trophy at a time from your base; each landing spot holds one trophy. Take up to two moves and two attacks per solo turn, or one move per teammate in co-op. Attacking does not use a move. Turns last 60 seconds. Attacks use class-specific spinner outcomes: Hit damages the target, Miss does nothing, Protect blocks a hit, and Counter makes the attacker take a hit. Each attack temporarily shifts 5% from miss to hit; each defense temporarily shifts 5% from hit to protect. The adjustments apply to that action only and never stack. The spinner stops after 10 seconds and shows the result for three seconds. Win with three hits on the enemy base or by knocking out all enemy trophies. Forfeits earn no rewards unless you have two knockouts or one base hit. Trophies earn XP, can gain Gold form after 20 wins, and can evolve at 10-level milestones. Animated moves and the turn banner help show who is acting.' },
  { title: 'Beastdoku', id: 'beastdoku', href: '/minigames/beastdoku', label: 'Play Beastdoku', copy: 'Fill the grid so each row, column, and outlined box contains each required number once. Use notes or hints if you need help, then submit a completed board to finish the puzzle.' },
  { title: 'Animal Art Quiz', id: 'animal-quiz', href: '/minigames/animal-quiz', label: 'Play the quiz', copy: 'Identify the animal shown in the card art before the 15-second timer ends. Seven correct answers in a row restore a heart; three misses end the run. Custom cards and variants are excluded.' },
  { title: 'Bible Trivia', id: 'bible-trivia', href: '/minigames/bible-trivia', label: 'Play Bible Trivia', copy: 'Choose a question set and select an answer within 30 seconds. After the answer appears, read the reveal and press Next when you are ready. Seven correct answers in a row restore a heart; three misses end the run.' },
  { title: 'Word Rush', id: 'word-rush', href: '/minigames/word-rush', label: 'Play Word Rush', copy: 'Find unique dictionary words of at least three letters on a 6×6 grid by connecting horizontal, vertical, or diagonal neighbors before time runs out. Each word earns its length-based coin score plus 1 coin, with an extra 5 coins for every five words.' },
  { title: 'Care Den', id: 'care-den', href: '/minigames/care', label: 'Visit the Care Den', copy: 'Choose a pet to care for, feed, clean, train, or send exploring. Activities can earn resources and experience; breeding uses eligible duplicate pets.' },
] as const;
const errText = playerErrorMessage;
const isTemporaryMiniServiceFailure = (e: unknown) =>
  e instanceof MiniError && (e.status === 0 || e.status >= 500);
const waitForMiniRetry = () => new Promise<void>((resolve) => window.setTimeout(resolve, 350));

async function startConnectFourSoloRoom(roomId: string) {
  let lastTemporaryError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      let state = await miniState(roomId);
      if (state.room.status === 'active' || state.room.status === 'completed') return state;
      if (state.room.status === 'waiting') {
        await miniReady(roomId);
        await miniFillBots(roomId);
        state = await miniStart(roomId);
      }
      if (state.room.status === 'preparing') state = await miniState(roomId);
      if (state.room.status === 'active' || state.room.status === 'completed') return state;
      if (state.room.status === 'closed') throw new MiniError('This room is closed. Start a new Connect Four game.', 409);
    } catch (error) {
      if (!isTemporaryMiniServiceFailure(error)) throw error;
      lastTemporaryError = error;
    }
    if (attempt < 2) await waitForMiniRetry();
  }
  throw lastTemporaryError ?? new MiniError('Connect Four is taking longer to start. Resume the table and try again.', 503);
}

const signed = (n: number) => `${n > 0 ? '+' : ''}${n}`;
function CoinStakes({ value, disabled, onChange }: { value: CoinMultiplier; disabled?: boolean; onChange: (value: CoinMultiplierChoice) => void }) {
  return <div className="field"><label htmlFor="select-youknow-stakes">Your YouKnow coin stakes</label>
    <div className="mg-stakes-row">
      <select id="select-youknow-stakes" className="select" value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value) as CoinMultiplierChoice)} data-testid="select-youknow-stakes">
        <option value={1}>1× · normal</option>
        <option value={2}>2× · rewards AND losses</option>
        <option value={5}>5× · rewards AND losses</option>
        <option value={10}>10× · rewards AND losses</option>
        <option value={30}>30× · rewards AND losses</option>
        {value === 4 && <option value={4} disabled>4× · saved in this room</option>}
        {value === 8 && <option value={8} disabled>8× · saved in this room</option>}
      </select>
      <button type="button" className="btn secondary mg-max-bet" disabled={disabled || value === 30}
        onClick={() => onChange(30)} aria-label="Set YouKnow stakes to the maximum 30 times" data-testid="button-max-bet-youknow">Max Bet · 30×</button>
    </div>
    <small className="row-sub">Only your coins change. Losses can take your balance below zero; new bets are blocked until it returns to zero or higher. Each selected Coin Shield protects up to 1,000 coins; any uncovered loss is still deducted. Selected shields are spent when the game starts, even if you win.</small>
  </div>;
}
const coinValue = (c: MiniCard) => c.value === 'wild' || c.value === 'draw4' ? 40 : c.value === 'draw2' ? 20 : c.value === 'skip' || c.value === 'reverse' ? 10 : Number(c.value);
function SeatBadges({ s, seat }: { s: PublicRoomState; seat: number }) {
  const player = s.seats.find((p) => p.seat === seat);
  return <>{player?.level != null && <span className="pill" data-testid={`level-mini-${seat}`}>Lv {player.level}</span>}{s.room.mode === 'teams' && <span className="pill" data-testid={`team-mini-${seat}`}>Team {seat % 2 + 1}</span>}{s.room.game === 'youknow' && player?.user_id && !player.is_bot && <span className="pill" data-testid={`stakes-mini-${seat}`}>{player.coin_multiplier ?? 1}× coins</span>}</>;
}
function YouKnowRules({ teams, version = 3 }: { teams: boolean; version?: number }) {
  const v3 = version >= 3;
  const doubled = version >= 5;
  return <details className="notice" data-testid="youknow-coin-rules"><summary>YouKnow coin rules{teams ? ' · 2v2' : ''}{v3 ? '' : ` · v${version} table`}</summary>
    <p data-testid="text-youknow-finish-rule">The game continues until a player empties their hand. In 2v2, that player's team wins.</p>
    {v3 ? <p data-testid="text-youknow-win-bonus">{doubled
      ? teams
        ? 'Each winning human player earns twice the losing pair’s combined hand value plus an 80-coin team bonus. Nothing is split. Example: (88 + 15 + 40) × 2 = 286 coins each before stakes.'
        : 'Every winning human player earns twice the 20-coin win bonus plus their hand-value payout. Example: (20 + 88) × 2 = 216 coins before stakes.'
      : teams
        ? 'Each winning human player earns the losing pair’s combined hand value plus a 40-coin team bonus. Nothing is split. Example: 88 + 15 + 40 = 143 coins each.'
        : 'Every winning human player earns a flat 20-coin win bonus plus their hand-value payout. Example: 20 + 88 = 108 coins.'}</p> : <p>This table started under older rules: no 20-coin win bonus. Winners earn only the hand-value payout.</p>}
    <p>Wild / +4: 40 coins · +2: 20 · Skip / Reverse: 10 · Numbers: face value. These are base hand values and do not affect creature Power.</p>
     <p>New tables offer 1×, 2×, 5×, 10× or 30× stakes. A table started under older rules may keep its saved 4× or 8× stake until it ends. {doubled ? 'Match-result gains and losses are doubled, then your stake multiplier is applied.' : 'Stakes multiply your match-result coin rewards and losses.'} Losses use only your remaining-hand value, with no win bonus. Weekend, Supporter Pack and human-player bonuses do not increase losses. Other players’ stakes never change your payout. Account XP is unchanged, and losses can make your coin balance negative without a limit. Each selected Coin Shield protects up to 1,000 coins; any uncovered loss is still deducted. Selected shields are spent when the game starts, even if you win.</p>
      <p>{doubled ? 'Each card played adds 2 fixed coins to your settled result after your stake multiplier, so it can increase a win or offset a loss. You still receive 1 account XP per card immediately; XP is not multiplied.' : 'Each card played adds 1 base coin to your signed match result when the match settles, before your stake multiplier is applied. It can increase a win or offset a loss. You still receive 1 account XP per card immediately; XP is not multiplied.'}</p>
    <p>Online human turns have a 10-second limit. Offline solo games against bots have no turn timer. In online games, an expired turn triggers an automatic legal move; an unplayable automatic draw passes the turn.</p>
    <p>{teams ? 'Seats 1 & 3 are Team 1; seats 2 & 4 are Team 2. First teammate to empty their hand wins for the team. ' + (doubled ? 'Each winner receives twice the combined value of both losing hands, plus 80.' : v3 ? 'Each winner receives the full combined value of both losing hands, plus 40.' : 'Opponents’ combined remaining-hand value is split between the winners (odd coin goes to the finisher).') + (doubled ? ' Each losing player loses twice their own hand value.' : ' Each losing player owes their own hand value.')
      : doubled
        ? 'Ends at the first empty hand. Others rank by lowest remaining-hand value; ties use seat order. First place wins and earns twice the highest opponent-hand value plus the doubled win bonus. At a two-seat table, second place loses twice their remaining-hand value. At a four-seat table, second place earns twice the second-highest opponent-hand value and the top two win; third and fourth lose twice their hand values.'
        : 'Ends at the first empty hand. Others rank by lowest remaining-hand value; ties use seat order. First place wins and earns the highest opponent-hand value. At a two-seat table, second place loses their remaining-hand value. At a four-seat table, second place earns the second-highest opponent-hand value and the top two win; third and fourth lose their hand values.'}</p>
     <p>{v3 ? 'Bots and players who leave earn nothing. ' : ''}{teams ? (doubled ? 'If the losing hands total 0, each winner still receives 80.' : v3 ? 'If the losing hands total 0, each winner still receives 40.' : 'Each winner receives at least 1 coin.') : doubled ? 'First place earns at least 4 coins. On four-seat tables, second place earns at least 2 coins and first always earns more.' : 'First place earns at least 2 coins. On four-seat tables, second place earns at least 1 coin and first always earns more.'} Losses can take your wallet below zero without a limit. Leaving forfeits gains but does not cancel losses. Bots have no coin wallet. Account XP and level-up bonuses are separate.</p>
  </details>;
}

/* ---------------- Card ---------------- */
export function MiniCardView({ card, hidden, small, playable, selected, dimmed, borderColor, onClick }: { card?: MiniCard | null; hidden?: boolean; small?: boolean; playable?: boolean; selected?: boolean; dimmed?: boolean; borderColor?: string; onClick?: () => void }) {
  const [img, setImg] = useState<string | null>(null);
  const path = card?.shared_image_path || null;
  const displayName = card ? displayAnimalName(card.name) : '';
  useEffect(() => { let alive = true; setImg(null); if (path && !hidden) cardImageUrl('shared:' + path).then((u) => { if (alive) setImg(u); }).catch(() => undefined); return () => { alive = false; }; }, [path, hidden]);
  const visualColor = card?.color === 'wild' && borderColor ? borderColor : card?.color;
  const cls = `mg-card ${small ? 'sm' : ''} ${playable ? 'playable' : ''} ${selected ? 'selected' : ''} ${dimmed ? 'dimmed' : ''} ${visualColor ? `c-${visualColor}` : ''}`;
  if (hidden || !card) return <div className={`${cls} back`} aria-label="Face-down card"><span>BF</span></div>;
  const suit = card.suit ? ({
    spades: { glyph: '♠', color: 'black', name: 'spades' },
    hearts: { glyph: '♥', color: 'red', name: 'hearts' },
    diamonds: { glyph: '♦', color: 'red', name: 'diamonds' },
    clubs: { glyph: '♣', color: 'black', name: 'clubs' },
  } as const)[card.suit.toLowerCase()] : undefined;
  const inner = <>
    <span className="mg-badge">{card.label}</span>
    {card.suit && <span className={`mg-suit ${suit?.color ?? 'black'}`} aria-hidden="true">{suit?.glyph ?? card.suit}</span>}
    <div className="mg-art">{img ? <CardArtworkMedia src={img} path={`shared:${path}`} alt="" /> : <ProceduralArt species={displayName} seed={card.art_seed} element={card.element} />}</div>
    <span className="mg-name">{displayName}</span>
    {card.value && <span className="mg-card-coins" title="Remaining-hand coin value">{coinValue(card)} coins</span>}
  </>;
  const accessibleCardName = `${card.label}${suit ? ` of ${suit.name}` : card.color ? ` ${card.color}` : ''} ${displayName}`;
  return onClick ? <button type="button" className={cls} onClick={onClick} aria-label={accessibleCardName} data-testid={`card-mini-${card.id}`}>{inner}</button> : <div className={cls} aria-disabled={dimmed || undefined} aria-label={dimmed ? `${accessibleCardName}, not playable now` : undefined} data-testid={dimmed ? `card-mini-${card.id}` : undefined}>{inner}</div>;
}

/* ---------------- Home ---------------- */
export function MinigamesHome({ refresh, notify }: Props) {
  const [, nav] = useLocation();
  const search = useSearch();
  const waitingForBattleRoom = new URLSearchParams(search).get('waitingLobby') === '1';
  const [season, setSeason] = useState(() => getAmericanSeason());
  const { seasonal } = useHubAppearance();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [current, setCurrent] = useState<CurrentMiniRoom | null>(null);
  const [checking, setChecking] = useState(true);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [savedConnectFour, setSavedConnectFour] = useState<LocalMiniSession[]>([]);
  const [savedConnectFourSyncErrors, setSavedConnectFourSyncErrors] = useState<Record<string, string>>({});
  const [savedConnectFourSyncing, setSavedConnectFourSyncing] = useState(false);
  const [confirmOfflineDeleteId, setConfirmOfflineDeleteId] = useState<string | null>(null);
  const [deletingOfflineSave, setDeletingOfflineSave] = useState(false);
  const offlineHubSyncInFlight = useRef(false);
  const loadSavedConnectFour = useCallback(async () => {
    if (offlineHubSyncInFlight.current) return;
    offlineHubSyncInFlight.current = true;
    setSavedConnectFourSyncing(true);
    try {
      const { data } = await requireDb().auth.getSession();
      const userId = data.session?.user.id;
      if (!userId) {
        setSavedConnectFour([]);
        setSavedConnectFourSyncErrors({});
        return;
      }
      const sessions = await listOfflineSessions<MiniOfflinePayload, FullMiniState>(userId, 'connect_four');
      if (navigator.onLine) {
        const pending = await listPendingOfflineCompletions<MiniOfflineAction[]>(userId);
        const failures: Record<string, string> = {};
        for (const session of sessions) {
          if (!session.state?.results || session.status === 'synced') continue;
          try { await syncSavedConnectFour(session, pending); }
          catch (cause) { failures[session.id] = playerErrorMessage(cause, 'The saved result could not be uploaded.'); }
        }
        setSavedConnectFourSyncErrors(failures);
      }
      const refreshed = await listOfflineSessions<MiniOfflinePayload, FullMiniState>(userId, 'connect_four');
      setSavedConnectFour(refreshed.filter((session) => session.status !== 'synced'));
    } catch (cause) {
      setSavedConnectFourSyncErrors({ __all: playerErrorMessage(cause, 'Could not check saved Connect Four games.') });
    } finally {
      offlineHubSyncInFlight.current = false;
      setSavedConnectFourSyncing(false);
    }
  }, []);
  const deleteSavedConnectFour = useCallback(async (sessionId: string) => {
    setDeletingOfflineSave(true);
    try {
      const { data, error: sessionError } = await requireDb().auth.getSession();
      if (sessionError) throw sessionError;
      const userId = data.session?.user.id;
      if (!userId) throw new Error('Sign in again before deleting this saved game.');
      const deleted = await deleteOfflineSession(userId, sessionId, 'connect_four');
      if (!deleted) throw new Error('This saved game is no longer available for your account on this device.');

      setSavedConnectFour((saved) => saved.filter((session) => session.id !== sessionId));
      setSavedConnectFourSyncErrors((errors) => {
        const next = { ...errors };
        delete next[sessionId];
        return next;
      });
      setConfirmOfflineDeleteId(null);
      notify('Offline Connect Four save deleted from this device.', 'success');
    } catch (cause) {
      setError(playerErrorMessage(cause, 'Could not delete this offline Connect Four game.'));
    } finally {
      setDeletingOfflineSave(false);
    }
  }, [notify]);
  const loadCurrent = useCallback(async () => {
    const result = await miniCurrent(); setCurrent(result.room); return result.room;
  }, []);
  useEffect(() => {
    void loadSavedConnectFour();
    const refreshSaved = () => void loadSavedConnectFour();
    window.addEventListener('focus', refreshSaved);
    window.addEventListener('pageshow', refreshSaved);
    window.addEventListener('online', refreshSaved);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') refreshSaved(); }, 15_000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshSaved);
      window.removeEventListener('pageshow', refreshSaved);
      window.removeEventListener('online', refreshSaved);
    };
  }, [loadSavedConnectFour]);
  useEffect(() => {
    const queue = createRefreshQueue(
      async () => (await miniCurrent()).room,
      room => { setCurrent(room); setError(''); setChecking(false); },
      error => {
        setError(navigator.onLine
          ? errText(error)
          : 'You are offline. Saved Connect Four games on this device are available below; start a new game when you are online.');
        setChecking(false);
      },
    );
    const refreshWhenVisible = () => {
      if (navigator.onLine && document.visibilityState === 'visible') void queue.request(true);
    };
    const refreshOnRoomChange = (event: StorageEvent) => {
      if (event.key === MINIGAME_CURRENT_ROOM_CHANGE_KEY) refreshWhenVisible();
    };
    void queue.request();
    // Room mutations in another tab and focus/reconnect events refresh immediately.
    window.addEventListener('storage', refreshOnRoomChange);
    window.addEventListener('focus', refreshWhenVisible);
    window.addEventListener('online', refreshWhenVisible);
    window.addEventListener('pageshow', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    // Cross-device recovery uses a slower visible-tab fallback.
    const timer = window.setInterval(refreshWhenVisible, 30_000);
    return () => {
      queue.dispose();
      window.clearInterval(timer);
      window.removeEventListener('storage', refreshOnRoomChange);
      window.removeEventListener('focus', refreshWhenVisible);
      window.removeEventListener('online', refreshWhenVisible);
      window.removeEventListener('pageshow', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, []);
  const [caps, setCaps] = useState<Record<MiniGame, 2 | 4>>({ war: 2, youknow: 4, blackjack: 4, connect_four: 2, chess: 2, checkers: 2 });
  const [youKnowMode, setYouKnowMode] = useState<'solo' | 'teams'>('solo');
  const [youKnowStakes, setYouKnowStakes] = useState<CoinMultiplierChoice>(1);
  const [connectFourDifficulty, setConnectFourDifficulty] = useState<ConnectFourDifficulty>('normal');
  const [connectFourPlayerFirst, setConnectFourPlayerFirst] = useState(true);
  const [joinId, setJoinId] = useState('');
  useEffect(() => {
    const updateSeason = () => setSeason(getAmericanSeason(Date.now()));
    updateSeason();
    const timer = window.setInterval(updateSeason, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const run = async (key: string, fn: () => Promise<void>) => { setBusy(key); setError(''); try { await fn(); } catch (e) { setError(errText(e)); notify(errText(e), 'error'); await loadCurrent().catch(() => undefined); } finally { setBusy(''); } };
  const startSolo = (g: MiniGame) => run(`solo-${g}`, async () => {
    let id: string;
    if (g === 'connect_four') {
      try {
        id = (await miniCreate(g, caps[g], true, 'solo', 1, connectFourDifficulty, connectFourPlayerFirst)).room.id;
      } catch (error) {
        if (!isTemporaryMiniServiceFailure(error)) throw error;
        // A create can succeed even if its response is lost. Check the current
        // seat before retrying so a transient failure never creates a second room.
        const existing = await miniCurrent();
        if (existing.room) {
          if (existing.room.game !== g) {
            throw new MiniError('You already have an unfinished minigame. Resume or leave it before starting Connect Four.', 409);
          }
          id = existing.room.id;
        } else {
          id = (await miniCreate(g, caps[g], true, 'solo', 1, connectFourDifficulty, connectFourPlayerFirst)).room.id;
        }
      }
    } else {
      id = (await miniCreate(g, g === 'blackjack' ? 1 : caps[g], true, g === 'youknow' ? youKnowMode : 'solo', g === 'youknow' ? youKnowStakes : 1)).room.id;
    }
    setCurrent({ id, game: g, status: 'waiting' });
    if (g === 'blackjack' || g === 'youknow') {
      if (g === 'youknow') await miniFillBots(id);
      nav(`/minigames/room/${id}`); return;
    }
    if (g === 'connect_four') {
      await startConnectFourSoloRoom(id);
      refresh();
      nav(`/minigames/room/${id}`);
      return;
    }
    await miniReady(id);
    await miniFillBots(id);
    const started = await miniStart(id);
    refresh();
    nav(`/minigames/room/${started.room.id}`);
  });
  const create = (g: MiniGame) => run(`c-${g}`, async () => { const s = await miniCreate(g, caps[g], true, g === 'youknow' ? youKnowMode : 'solo', g === 'youknow' ? youKnowStakes : 1); setCurrent({ id: s.room.id, game: g, status: 'waiting' }); nav(`/minigames/room/${s.room.id}`); });
  const modeOf = (g: MiniGame) => g === 'youknow' ? youKnowMode : 'solo';
  const createPublic = (g: MiniGame) => run(`p-${g}`, async () => {
    const s = await miniPublicCreate(g, caps[g], modeOf(g), g === 'youknow' ? youKnowStakes : 1, connectFourDifficulty, connectFourPlayerFirst);
    setCurrent({ id: s.room.id, game: g, status: 'waiting' });
    nav(`/minigames/room/${s.room.id}`);
  });
  const joinPublic = (g: MiniGame, roomId: string) => run(`j-${roomId}`, async () => {
    setJoinId(roomId);
    try { const s = await miniPublicJoin(roomId, 10, g === 'youknow' ? youKnowStakes : 1); nav(`/minigames/room/${s.room.id}`); } finally { setJoinId(''); }
  });
  const leave = () => run('leave', async () => {
    if (!current) return;
    await miniLeave(current.id); setCurrent(null); setConfirmLeave(false);
    await loadCurrent(); refresh(); notify('You left the table. You can start a new minigame.', 'success');
  });
  const join = (e: React.FormEvent) => { e.preventDefault(); const c = code.trim().toUpperCase(); if (c.length !== 16) { setError('Room codes are 16 characters.'); return; } void run('join', async () => { const s = await miniJoin({ code: c }, youKnowStakes); nav(`/minigames/room/${s.room.id}`); }); };
  return <div className={`page-wrap mg${seasonal ? ' mg-hub' : ''}`} data-season={seasonal ? season : undefined}>
    {waitingForBattleRoom && <section className="notice mg-waiting-room-guide" data-testid="notice-waiting-for-battle-room">
      <div><strong>You’re waiting for a Battle Arena player.</strong><span>Play a solo or bot minigame here. YouKnow is excluded while you wait because its match timer may continue if you leave. A room decision will appear here; if accepted, return to the battle lobby within 30 seconds.</span></div>
      <div className="mg-actions">
        <Link className="btn secondary" href="/online">Return to Simple Mode</Link>
        <Link className="btn secondary" href="/complex-match">Return to Complex Mode</Link>
      </div>
    </section>}
    <div className="mg-hero"><div className="eyebrow">Card table · side games</div><h1>Small games, <span>real stakes.</span></h1><p className="subhead">Join a public room, create a private room for friends, or play solo against bots or the dealer.</p></div>
    <HumanMatchBonusNote testId="notice-minigames-human-match-bonus" />
    {error && <div className="notice error" role="alert">{error}</div>}
    {savedConnectFourSyncErrors.__all && <div className="notice error" role="alert">{savedConnectFourSyncErrors.__all} Your local game saves have not been removed.</div>}
    {checking && <p className="row-sub" role="status">Checking for your unfinished table…</p>}
    {savedConnectFour.filter((session) => session.payload.room_id !== current?.id).length > 0 && <section className="panel" data-testid="panel-offline-connect-four" style={{ marginBottom: 18 }}>
      <div className="eyebrow">Saved on this device</div><h2>Offline Connect Four</h2>
      <p>Resume an offline game or delete a save you no longer need. Finished results must upload while connected before rewards and league credit are recorded.</p>
      {savedConnectFour.filter((session) => session.payload.room_id !== current?.id).map((session) => {
        const complete = !!session.state?.results;
        return <div key={session.id} style={{ marginTop: 10 }}>
          <div className="mg-actions">
            <Link className="btn" href={`/minigames/room/${session.payload.room_id}`} data-testid={`button-resume-offline-connect-four-${session.id}`}>
              <Play size={15} />{complete ? 'View saved result' : 'Resume offline game'}
            </Link>
            {complete && <button type="button" className="btn secondary" disabled={savedConnectFourSyncing || !navigator.onLine} onClick={() => void loadSavedConnectFour()} data-testid={`button-retry-offline-connect-four-${session.id}`}>
              <RefreshCw size={15} />{savedConnectFourSyncing ? 'Uploading…' : 'Retry upload'}
            </button>}
            <button
              type="button"
              className="btn secondary"
              disabled={savedConnectFourSyncing || deletingOfflineSave}
              onClick={() => setConfirmOfflineDeleteId(session.id)}
              data-testid={`button-delete-offline-connect-four-${session.id}`}
            >
              <Trash2 size={15} />Delete saved game
            </button>
          </div>
          {confirmOfflineDeleteId === session.id && <div className="notice error" role="alertdialog" aria-label="Confirm deleting saved Connect Four game" style={{ marginTop: 8 }}>
            <p>Delete this save from this device? The local game and any pending upload will be permanently removed. An unsynced result cannot be recovered or uploaded later.</p>
            <div className="mg-actions">
              <button type="button" className="btn secondary" disabled={deletingOfflineSave} onClick={() => void deleteSavedConnectFour(session.id)} data-testid={`button-confirm-delete-offline-connect-four-${session.id}`}>
                <Trash2 size={15} />{deletingOfflineSave ? 'Deleting…' : 'Delete permanently'}
              </button>
              <button type="button" className="btn secondary" disabled={deletingOfflineSave} onClick={() => setConfirmOfflineDeleteId(null)} data-testid={`button-cancel-delete-offline-connect-four-${session.id}`}>
                Keep saved game
              </button>
            </div>
          </div>}
          {savedConnectFourSyncErrors[session.id] && <p className="notice error" role="alert" style={{ marginTop: 8 }}>
            Upload failed: {savedConnectFourSyncErrors[session.id]} Your result is still saved on this device.
          </p>}
        </div>;
      })}
    </section>}
    {current && <section className="panel" data-testid="panel-current-minigame" style={{ marginBottom: 18 }}>
      <div className="eyebrow">Your unfinished table</div><h2>{GAME_META[current.game].title}</h2>
      <p>{current.status === 'waiting' ? 'Your lobby is waiting. Resume it or leave to start a different game.' : 'Your game is still running. Resume your seat or leave to play elsewhere.'}</p>
      <div className="mg-actions"><Link className="btn" href={`/minigames/room/${current.id}`} data-testid="button-resume-minigame"><Play size={15} />Resume table</Link><button className="btn secondary" disabled={!!busy} onClick={() => setConfirmLeave(true)} data-testid="button-leave-current-minigame"><LogOut size={15} />Leave table</button></div>
      {confirmLeave && <div role="alertdialog" aria-label="Leave unfinished table">
        <p>{current.status === 'waiting' ? 'Leave this lobby? No wager has been charged.' : 'Leave this game? You forfeit unclaimed rewards and any Blackjack stake already paid. This cannot be undone.'}{current.status !== 'waiting' && current.game === 'youknow' ? ' YouKnow card-value losses still apply when the bot finishes your hand.' : ''}</p>
        <div className="mg-actions"><button className="btn" disabled={!!busy} onClick={() => void leave()} data-testid="button-confirm-leave-current">Confirm leave</button><button className="btn secondary" disabled={!!busy} onClick={() => setConfirmLeave(false)}>Keep my seat</button></div>
      </div>}
    </section>}
    <MinigameMonthlyLeagueProvider>
    <div className="mg-games">
      {(Object.keys(GAME_META) as MiniGame[]).filter((g) => g !== 'war' && g !== 'chess' && g !== 'checkers' && !(waitingForBattleRoom && g === 'youknow')).map((g, i) => { const m = GAME_META[g]; return <section key={g} id={`minigame-${g === 'connect_four' ? 'connect-four' : g}`} className={`mg-game g-${g}`} style={{ animationDelay: `${i * 70}ms` }}>
        {g === 'blackjack' && <span className="mg-blackjack-suits" aria-hidden="true" />}
        <div className="mg-game-top"><span className="mg-icon">{g === 'youknow' ? <Layers size={18} /> : <Dices size={18} />}</span><div><div className="eyebrow">{m.tag}</div><h2>{m.title}</h2></div></div>
        <p>{g === 'youknow' ? 'Play solo or 2v2. Match red, yellow, green, or blue cards.' : g === 'blackjack' ? 'Play alone against the dealer, or join a shared-dealer table with friends. Wins return 2× your wager total, including the stake; pushes refund it and losses forfeit it. If you and the dealer both bust, your wager is refunded only when your total is lower than the dealer’s.' : g === 'connect_four' ? 'Play solo against bots, or create a private 1v1 room or open a public match.' : 'Play solo against bots on Easy, Normal, or Hard. Start online once to prepare offline play; this device saves moves and syncs results when you reconnect.'}</p>
        {g === 'youknow' && <div className="mg-seg" role="radiogroup" aria-label="YouKnow mode">
          <button role="radio" aria-checked={youKnowMode === 'solo'} className={youKnowMode === 'solo' ? 'on' : ''} onClick={() => setYouKnowMode('solo')} data-testid="mode-youknow-solo">Free for all</button>
          <button role="radio" aria-checked={youKnowMode === 'teams'} className={youKnowMode === 'teams' ? 'on' : ''} onClick={() => { setYouKnowMode('teams'); setCaps((c) => ({ ...c, youknow: 4 })); }} data-testid="mode-youknow-teams">2v2 teams</button>
        </div>}
        {m.seats.length > 1 && g !== 'connect_four' && <div className="mg-seg" role="radiogroup" aria-label="Seats">{m.seats.map((n) => <button key={n} type="button" role="radio" disabled={g === 'youknow' && youKnowMode === 'teams' && n !== 4} aria-checked={caps[g] === n} className={caps[g] === n ? 'on' : ''} onClick={() => setCaps({ ...caps, [g]: n as 2 | 4 })}>{n} seats</button>)}</div>}
        {g === 'youknow' && <CoinStakes value={youKnowStakes} disabled={!!busy || !!current} onChange={setYouKnowStakes} />}
        {g === 'youknow' && <YouKnowRules teams={youKnowMode === 'teams'} />}
        {g === 'connect_four' && <>
          <div className="mg-seg" role="radiogroup" aria-label="Connect Four difficulty" data-testid="connect-four-difficulty">
            {CONNECT_FOUR_DIFFICULTIES.map((difficulty) => <button key={difficulty} type="button" role="radio"
              aria-checked={connectFourDifficulty === difficulty} className={connectFourDifficulty === difficulty ? 'on' : ''}
              disabled={!!busy || checking || !!current}
              onClick={() => setConnectFourDifficulty(difficulty)}
              data-testid={`mode-connect-four-${difficulty}`}>{difficulty[0]!.toUpperCase() + difficulty.slice(1)}</button>)}
          </div>
          <div className="mg-seg" role="radiogroup" aria-label="Choose whether to play first or second" data-testid="connect-four-player-order">
            <button type="button" role="radio" aria-checked={connectFourPlayerFirst}
              className={connectFourPlayerFirst ? 'on' : ''} disabled={!!busy || checking || !!current}
              onClick={() => setConnectFourPlayerFirst(true)} data-testid="connect-four-play-first">Play first · Red</button>
            <button type="button" role="radio" aria-checked={!connectFourPlayerFirst}
              className={!connectFourPlayerFirst ? 'on' : ''} disabled={!!busy || checking || !!current}
              onClick={() => setConnectFourPlayerFirst(false)} data-testid="connect-four-play-second">Play second · Yellow</button>
          </div>
          <ConnectFourRewardTable />
        </>}
         {g === 'youknow' && <Link href="/minigames/youknow-leaderboard" className="ykl-menu-link" data-testid="link-youknow-leaderboard"><Trophy size={18} /><span className="row-main"><strong>Weekly leaderboard</strong><span>Top 100 coins won · first: 20,000 coins + 3 Mythics.</span></span><ArrowLeft size={15} style={{ transform: 'rotate(180deg)' }} /></Link>}
          {g === 'blackjack' && <MinigameWeeklyLink game="blackjack" />}
          {g === 'connect_four' && <MinigameWeeklyLink game="connect_four" />}
          {(g === 'youknow' || g === 'blackjack' || g === 'connect_four') && <MinigameMonthlyLeagueProgress game={g} />}
          <div className="mg-actions"><button className="btn secondary" disabled={!!busy || checking || !!current} onClick={() => void createPublic(g)} data-testid={`button-public-${g}`}><Globe2 size={15} />{busy === `p-${g}` ? 'Opening…' : g === 'connect_four' ? 'Public 1v1 room' : 'Public room'}</button></div>
          <div className="mg-actions"><button className="btn secondary" disabled={!!busy || checking || !!current} onClick={() => void startSolo(g)} data-testid={`button-solo-${g}`}>{g === 'blackjack' ? <Dices size={15} /> : <Bot size={15} />}{busy === `solo-${g}` ? 'Dealing…' : g === 'blackjack' ? 'Solo mode' : 'Solo vs bots'}</button><button className="btn secondary" disabled={!!busy || checking || !!current} onClick={() => void create(g)} data-testid={`button-private-${g}`}><Users size={15} />{busy === `c-${g}` ? 'Opening…' : g === 'connect_four' ? 'Private 1v1 room' : 'Private room'}</button></div>
      <PublicRoomList game={g as Parameters<typeof PublicRoomList>[0]['game']} title={`Open ${m.title} tables`} testPrefix={g} matches={(r) => r.kind === 'public' && r.capacity === caps[g] && r.mode === modeOf(g)} disabled={!!busy || checking || !!current} busyId={joinId} onJoin={(r) => void joinPublic(g, r.id)} />
      </section>; })}
      {(['chess', 'checkers'] as const).map((game) => <section key={game} id={`minigame-${game}`} className={`mg-game g-${game}`} data-testid={`card-pvp-${game}`}>
        <div className="mg-game-top"><span className="mg-icon"><Users size={18} /></span><div><div className="eyebrow">Player versus player</div><h2>{GAME_META[game].title}</h2></div></div>
        <p>{game === 'chess' ? 'Play a full Chess match against another player. Invite a friend to a private room or join a public table.' : 'Play American Checkers against another player. Invite a friend to a private room or join a public table.'}</p>
        <p className="row-sub">Player wins count on a separate multiplayer weekly board, apart from the solo difficulty standings.</p>
        <MinigameMonthlyLeagueProgress game={game} />
        <MinigameWeeklyLink game={game} />
        <div className="mg-actions">
          <button className="btn secondary" disabled={!!busy || checking || !!current} onClick={() => void create(game)} data-testid={`button-private-${game}`}><Users size={15} />{busy === `c-${game}` ? 'Opening…' : 'Private room'}</button>
          <button className="btn secondary" disabled={!!busy || checking || !!current} onClick={() => void createPublic(game)} data-testid={`button-public-${game}`}><Globe2 size={15} />{busy === `p-${game}` ? 'Opening…' : 'Public room'}</button>
          <Link className="btn secondary" href={weeklyBoardHref(game, 'online')} data-testid={`link-weekly-${game}-online`}><Trophy size={15} />Multiplayer weekly board</Link>
          <Link className="btn secondary" href={`/minigames/${game}`} data-testid={`link-solo-${game}`}>Play solo vs bots</Link>
        </div>
        <PublicRoomList game={game} title={`Open ${GAME_META[game].title} rooms`} testPrefix={`${game}-pvp`}
          matches={(room) => room.kind === 'public' && room.capacity === 2 && room.mode === 'solo'}
          disabled={!!busy || checking || !!current} busyId={joinId} onJoin={(room) => void joinPublic(game, room.id)} />
      </section>)}
      <section className="mg-game gp-menu-card" id="minigame-gladiator-pit" data-testid="card-minigame-gladiator-pit">
        <div className="mg-game-top"><span className="mg-icon"><Swords size={19} /></span><div><div className="eyebrow">Hourly · wager</div><h2>Gladiator Pit</h2></div></div>
        <p>Two random Bestiary animals fight each hour. Back your pick for up to 5,000 coins. Longer-shot wins pay higher profit and award 250 Account XP; the wager plus potential profit is at risk on a loss.</p>
        <div className="gp-menu-note"><Coins size={15} />Coin Shields are not available in this mode.</div>
        <div className="mg-actions"><Link className="btn gp-menu-button" href="/minigames/gladiator-pit" data-testid="button-open-gladiator-pit"><Swords size={15} />Enter the Pit</Link></div>
      </section>
      <TrophyWarsHubCard />
    </div>
      <Link href="/minigames/care" id="minigame-care-den" className="mg-care-link g-care" data-testid="link-minigames-care"><span className="mg-icon"><HeartPulse size={18} /></span><span className="row-main"><span className="eyebrow">New · solo</span><strong>Care den</strong><span>Raise, feed, explore, and train your pets.</span></span><ArrowLeft size={16} style={{ transform: 'rotate(180deg)' }} /></Link>
      <div id="minigame-beastdoku" className="mg-featured-game-box g-beastdoku" role="group" aria-label="Beastdoku and its weekly leaderboard" data-testid="box-minigame-beastdoku">
        <Link href="/minigames/beastdoku" className="mg-care-link g-beastdoku" data-testid="link-minigames-beastdoku"><span className="mg-sudoku-notes" aria-hidden="true"><i>6</i><i>2</i><i>9</i><i>4</i><i>1</i><i>7</i><i>3</i><i>8</i><i>5</i></span><span className="mg-icon"><Dices size={18} /></span><span className="row-main"><span className="eyebrow">Solo · endlessly replayable</span><strong>Beastdoku</strong><span>Fill every row, column, and box with the right numbers.</span><MinigameMonthlyLeagueProgress game="beastdoku" /></span><ArrowLeft size={16} style={{ transform: 'rotate(180deg)' }} /></Link>
        <MinigameWeeklyLink game="beastdoku" />
      </div>
      <div id="minigame-beast-peggle" className="mg-featured-game-box g-beast-peggle" role="group" aria-label="Beast Peggle arcade game" data-testid="box-minigame-beast-peggle">
        <Link href="/minigames/beast-peggle" className="mg-care-link g-beast-peggle" data-testid="link-minigames-beast-peggle">
          <span className="mg-peggle-preview" aria-hidden="true">
            <svg viewBox="0 0 150 82" focusable="false">
              <rect x="1" y="1" width="148" height="80" rx="13" fill="#102d39" stroke="#68d8df" strokeWidth="2" />
              <path d="M75 8 C69 18 58 20 48 32 S66 46 82 51 S101 60 88 69" fill="none" stroke="#ffe17a" strokeWidth="2" strokeDasharray="3 5" opacity=".8" />
              <g fill="#51d9ff" stroke="#e7fdff" strokeWidth="1">
                <circle cx="25" cy="26" r="3.2" /><circle cx="48" cy="21" r="3.2" /><circle cx="72" cy="27" r="3.2" />
                <circle cx="97" cy="22" r="3.2" /><circle cx="123" cy="28" r="3.2" /><circle cx="34" cy="48" r="3.2" />
                <circle cx="58" cy="43" r="3.2" /><circle cx="108" cy="47" r="3.2" /><circle cx="126" cy="54" r="3.2" />
                <circle cx="25" cy="64" r="3.2" /><circle cx="50" cy="59" r="3.2" /><circle cx="118" cy="67" r="3.2" />
              </g>
              <circle cx="75" cy="9" r="4.3" fill="#ff8750" stroke="#fff0b5" strokeWidth="1.5" />
              <circle cx="72" cy="43" r="4.5" fill="#ff8750" stroke="#fff0b5" strokeWidth="1.5" />
              <circle cx="98" cy="46" r="3.5" fill="#9cf17e" stroke="#efffd7" strokeWidth="1" />
              <path d="M58 72 Q75 82 92 72" fill="none" stroke="#ffe58a" strokeWidth="4" strokeLinecap="round" />
            </svg>
          </span>
          <span className="mg-icon"><Target size={19} /></span>
          <span className="row-main"><span className="eyebrow">Solo · arcade</span><strong>Beast Peggle</strong><span>Bank shots, clear every orange peg, grow your streak, and try for the weekly high score.</span></span>
          <ArrowLeft size={16} style={{ transform: 'rotate(180deg)' }} />
        </Link>
      </div>
      <div id="minigame-animal-quiz" className="mg-featured-game-box g-animal-quiz" role="group" aria-label="Animal Art Quiz and its weekly leaderboard" data-testid="box-minigame-animal-quiz">
        <Link href="/minigames/animal-quiz" className="mg-care-link g-animal-quiz" data-testid="link-minigames-animal-quiz"><span className="mg-icon"><Dices size={18} /></span><span className="row-main"><span className="eyebrow">Solo · 15 seconds per answer</span><strong>Animal Art Quiz</strong><span>Guess the animal from its card art. Seven correct in a row restores a heart; three misses end your run.</span></span><ArrowLeft size={16} style={{ transform: 'rotate(180deg)' }} /></Link>
        <MinigameWeeklyLink game="animalquiz" />
      </div>
      <div id="minigame-bible-trivia" className="mg-featured-game-box g-bible-trivia" role="group" aria-label="Bible Trivia and its weekly leaderboard" data-testid="box-minigame-bible-trivia">
        <Link href="/minigames/bible-trivia" className="mg-care-link g-bible-trivia" data-testid="link-minigames-bible-trivia"><span className="mg-icon"><BookOpen size={18} /></span><span className="row-main"><span className="eyebrow">Solo · 30 seconds per answer</span><strong>Bible Trivia</strong><span>20 sets of 120 questions across Normal and Hard Trivia. Hard correct answers earn double rewards. Review each answer before pressing Next; seven correct in a row restores a heart, and three misses end your run.</span></span><ArrowLeft size={16} style={{ transform: 'rotate(180deg)' }} /></Link>
        <MinigameWeeklyLink game="bibletrivia" />
      </div>
      <div id="minigame-word-rush" className="mg-featured-game-box g-word-rush" role="group" aria-label="Word Rush" data-testid="box-minigame-word-rush">
        <Link href="/minigames/word-rush" className="mg-care-link g-word-rush" data-testid="link-minigames-word-rush"><span className="mg-icon"><Dices size={18} /></span><span className="row-main"><span className="eyebrow">Solo · timed word search</span><strong>Word Rush</strong><span>Connect letters into words, beat the clock, and earn coins for every valid word.</span></span><ArrowLeft size={16} style={{ transform: 'rotate(180deg)' }} /></Link>
      </div>
    <p className="row-sub" data-testid="text-minigames-odds">Care rewards, explorations and spars use server-rolled chances. <Link href="/odds" className="text-link" data-testid="link-minigames-odds">Read the reward odds guide</Link>.</p>
     <form className="mg-join panel" onSubmit={join}><div><div className="eyebrow">Have a code?</div><h2>Join a private table</h2></div><div className="mg-join-row"><input className="input mono" maxLength={16} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="16-character code" aria-label="Room code" data-testid="input-room-code" /><button className="btn" disabled={!!busy} type="submit">{busy === 'join' ? 'Joining…' : 'Join'}</button></div></form>
     <section className="mg-help panel" aria-labelledby="mg-help-title" data-testid="section-minigame-how-to-play">
       <div className="mg-help-heading"><div><div className="eyebrow">Quick rules</div><h2 id="mg-help-title">How to play each minigame</h2></div><BookOpen size={20} aria-hidden="true" /></div>
       <p className="mg-help-intro">Open a game below for its basic rules and a shortcut to start playing.</p>
       <div className="mg-help-grid">
         {MINIGAME_HELP.map((guide) => <details className="mg-help-card" key={guide.id} data-testid={`guide-minigame-${guide.id}`}>
           <summary>{guide.title}</summary>
           <div className="mg-help-copy">
             <p>{guide.copy}</p>
             {guide.href.startsWith('#')
               ? <a className="mg-help-link" href={guide.href}>{guide.label}<ArrowLeft size={14} aria-hidden="true" /></a>
               : <Link className="mg-help-link" href={guide.href}>{guide.label}<ArrowLeft size={14} aria-hidden="true" /></Link>}
           </div>
         </details>)}
       </div>
     </section>
    </MinigameMonthlyLeagueProvider>
  </div>;
}

/* ---------------- Join by token ---------------- */
export function MinigamesJoin({ notify }: Props) {
  const [, nav] = useLocation();
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token') || '';
    if (token.length !== 64) { setError('This invite link is incomplete or invalid.'); return; }
    let alive = true; setError('');
    miniJoin({ token }).then((s) => { if (alive) nav(`/minigames/room/${s.room.id}`, { replace: true }); }).catch((e) => { if (alive) { setError(errText(e)); notify(errText(e), 'error'); } });
    return () => { alive = false; };
  }, [tick, nav, notify]);
  return <div className="page-wrap mg"><div className="mg-center panel">{error ? <><div className="eyebrow">Invite</div><h2>Could not take a seat</h2><p className="notice error">{error}</p><div className="mg-actions"><button className="btn" onClick={() => setTick((t) => t + 1)}><RefreshCw size={15} />Retry</button><Link href="/minigames" className="btn secondary">Minigames</Link></div></> : <><div className="loading-shimmer" /><p className="eyebrow">Finding your seat…</p></>}</div></div>;
}

/* ---------------- Room ---------------- */
type MiniOfflinePayload = {
  room_id: string;
  base: PublicRoomState;
  actions: MiniOfflineAction[];
  completion_request?: string;
};
type LocalMiniSession = OfflineSession<MiniOfflinePayload, FullMiniState>;

async function syncSavedConnectFour(session: LocalMiniSession, pending: OfflineCompletion<MiniOfflineAction[]>[]) {
  if (session.game !== 'connect_four' || session.status === 'synced' || !session.state?.results || !navigator.onLine) return false;
  let completion = pending.find((item) => item.sessionId === session.id);
  if (!completion) {
    const requestId = session.payload.completion_request || crypto.randomUUID();
    const updated = { ...session, status: 'completed' as const, payload: { ...session.payload, completion_request: requestId } };
    await saveOfflineSession(updated);
    completion = {
      id: requestId, userId: session.userId, game: session.game, sessionId: session.id,
      result: session.payload.actions, queuedAt: new Date().toISOString(),
    };
    await queueOfflineCompletion(completion);
    pending.push(completion);
  }
  const receipt = await miniOfflineComplete(session.payload.room_id, session.id, completion.id, completion.result);
  await markOfflineCompletionSynced(session.userId, completion.id, session.id, receipt);
  await removeSyncedOfflineCompletion(session.userId, completion.id);
  return true;
}

function publicMiniState(session: LocalMiniSession): PublicRoomState {
  if (!session.state) throw new Error('The saved game state is missing.');
  const base = session.payload.base;
  return {
    ...base,
    room: { ...base.room, status: session.state.results ? 'completed' : 'active' },
    state: projectGame(session.state, base.self_seat) as PublicRoomState['state'],
  };
}

function engineSeatList(seats: MiniSeat[]): EngineSeat[] {
  return seats.map((seat) => ({
    seat: seat.seat,
    user_id: seat.user_id,
    username: seat.username,
    is_bot: seat.is_bot,
    ready: seat.ready,
    bet: seat.bet ?? 0,
    level: seat.level,
    forfeited: seat.forfeited,
  }));
}

export function MinigamesRoom({ refresh, notify }: Props) {
  const { id = '' } = useParams<{ id: string }>();
  const [, nav] = useLocation();
  const [s, setS] = useState<PublicRoomState | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [offlineSession, setOfflineSession] = useState<LocalMiniSession | null>(null);
  const [offlineNotice, setOfflineNotice] = useState('');
  const [offlineSyncing, setOfflineSyncing] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [celebrate, setCelebrate] = useState<string | null>(null);
  const ver = useRef(-1);
  const statusRef = useRef('');
  const offlineRef = useRef<LocalMiniSession | null>(null);
  const busyRef = useRef(false);
  const offlineSyncInFlight = useRef(false);
  const retryRef = useRef<(() => Promise<void>) | null>(null);
  const refreshRef = useRef(refresh); refreshRef.current = refresh;
  const apply = useCallback((n: PublicRoomState) => {
    if (n.version < ver.current) return;
    ver.current = n.version;
    const prev = statusRef.current; statusRef.current = n.room.status;
    // Live active -> completed only (never on initial load / history): batched with setS so Table stays mounted.
    if (prev === 'active' && n.room.status === 'completed' && n.room.game === 'youknow' && n.state) setCelebrate(n.room.id);
    if (prev !== n.room.status && (n.room.status === 'completed' || (prev && n.room.status === 'active'))) refreshRef.current();
    setS(n);
  }, []);
  const loader = useRef<ReturnType<typeof createRefreshQueue<PublicRoomState>> | null>(null);
  const load = useCallback(() => loader.current?.request() ?? retryRef.current?.() ?? Promise.resolve(), []);
  const trySyncOffline = useCallback(async () => {
    const current = offlineRef.current;
    if (!navigator.onLine || !current || current.status === 'synced' || !current.state?.results) return;
    if (offlineSyncInFlight.current) return;
    offlineSyncInFlight.current = true;
    setOfflineSyncing(true);
    try {
      let completion = (await listPendingOfflineCompletions<MiniOfflineAction[]>(current.userId))
        .find((item) => item.sessionId === current.id);
      if (!completion) {
        const requestId = current.payload.completion_request || crypto.randomUUID();
        const next = {
          ...current,
          status: 'completed' as const,
          payload: { ...current.payload, completion_request: requestId },
        };
        offlineRef.current = next;
        setOfflineSession(next);
        await saveOfflineSession(next);
        await queueOfflineCompletion({
          id: requestId, userId: current.userId, game: current.game, sessionId: current.id,
          result: current.payload.actions, queuedAt: new Date().toISOString(),
        });
        completion = {
          id: requestId, userId: current.userId, game: current.game, sessionId: current.id,
          result: current.payload.actions, queuedAt: new Date().toISOString(),
        };
      }
      const finalState = await miniOfflineComplete(
        current.payload.room_id, current.id, completion.id, completion.result,
      );
      await markOfflineCompletionSynced(current.userId, completion.id, current.id, finalState);
      await removeSyncedOfflineCompletion(current.userId, completion.id);
      offlineRef.current = null;
      setOfflineSession(null);
      setOfflineNotice('');
      apply(finalState);
      refreshRef.current();
    } catch (cause) {
      setOfflineNotice(`Upload failed: ${playerErrorMessage(cause, 'The saved result could not be uploaded.')}. Your game is still saved on this device; you can retry.`);
    } finally {
      offlineSyncInFlight.current = false;
      setOfflineSyncing(false);
    }
  }, [apply]);
  useEffect(() => {
    if (!offlineSession?.state?.results) return;
    const retry = () => { if (navigator.onLine) void trySyncOffline(); };
    retry();
    const timer = window.setInterval(retry, 15_000);
    window.addEventListener('online', retry);
    return () => { window.clearInterval(timer); window.removeEventListener('online', retry); };
  }, [offlineSession?.id, offlineSession?.state?.results, trySyncOffline]);
  useEffect(() => {
    if (!offlineSession?.state?.results || offlineSession.state.game === 'youknow' || !s?.state?.results_pending) return;
    const timer = window.setInterval(() => {
      const current = offlineRef.current;
      if (!current?.state?.results) return;
      const next = publicMiniState(current);
      apply(next);
      if (!next.state?.results_pending) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [offlineSession, s?.state?.results_pending, apply]);
  useEffect(() => {
    if (!s || s.room.game !== 'blackjack' || offlineSession) return;
    const revealAt = s.state?.dealer_next_reveal_at
      ?? (s.state?.reveal_active ? s.state.reveal_until : undefined);
    if (!revealAt) return;
    const target = Date.parse(revealAt);
    const serverNow = Date.parse(s.state?.server_time ?? '');
    if (!Number.isFinite(target) || !Number.isFinite(serverNow)) return;
    const timer = window.setTimeout(() => {
      if (navigator.onLine && document.visibilityState === 'visible') {
        void loader.current?.request(true);
      }
    }, Math.max(0, target - serverNow));
    return () => window.clearTimeout(timer);
  }, [offlineSession, s?.room.game, s?.state?.dealer_next_reveal_at, s?.state?.reveal_active, s?.state?.reveal_until, s?.state?.server_time]);
  useEffect(() => {
    ver.current = -1; statusRef.current = ''; setS(null); setCelebrate(null);
    offlineRef.current = null; setOfflineSession(null); setOfflineNotice('');
    let queue: ReturnType<typeof createRefreshQueue<PublicRoomState>> | null = null;
    let unsub = () => {};
    let poll: number | undefined;
    let alive = true;
    const useOnlineRefresh = () => {
      if (queue || !alive) return;
      queue = createRefreshQueue(() => miniState(id), n => { apply(n); setLoadErr(''); }, e => setLoadErr(errText(e)));
      loader.current = queue;
      try { unsub = subscribeRoom(id, () => void queue?.request(true)); } catch { /* realtime unavailable, polling covers */ }
      poll = window.setInterval(() => {
        if (navigator.onLine && document.visibilityState === 'visible') void queue?.request();
      }, 5000);
      void queue.request(true);
    };
    const boot = async () => {
      setLoadErr('');
      try {
        const { data } = await requireDb().auth.getSession();
        const userId = data.session?.user.id;
        if (userId) {
          let local: LocalMiniSession | undefined;
          for (const game of ['blackjack', 'youknow', 'connect_four'] as const) {
            const sessions = await listOfflineSessions<MiniOfflinePayload, FullMiniState>(userId, game);
            local = sessions.find((item) => item.payload?.room_id === id && item.status !== 'synced');
            if (local) break;
          }
          if (local) {
            offlineRef.current = local;
            setOfflineSession(local);
            apply(publicMiniState(local));
            if (local.state?.results) void trySyncOffline();
            return;
          }
        }
        const serverState = await miniState(id);
        const eligible = serverState.room.status === 'active'
          && serverState.self_seat != null
          && serverState.seats.filter((seat) => !seat.is_bot && !seat.forfeited).length === 1
          && (serverState.room.game === 'blackjack' || serverState.room.game === 'youknow' || serverState.room.game === 'connect_four');
        if (eligible && userId && navigator.onLine) {
          try {
            const prepared = await miniOfflinePrepare(id);
            const { offline_state, offline_session_id, offline_expires_at, ...base } = prepared;
            const session: LocalMiniSession = {
              id: offline_session_id,
              userId,
              game: serverState.room.game as 'blackjack' | 'youknow' | 'connect_four',
              mode: serverState.room.mode,
              payload: { room_id: id, base, actions: [] },
              state: offline_state,
              status: offline_state.results ? 'completed' : 'active',
              createdAt: new Date().toISOString(),
              expiresAt: offline_expires_at,
            };
            await saveOfflineSession(session);
            if (!alive) return;
            offlineRef.current = session;
            setOfflineSession(session);
            setOfflineNotice('This solo game is saved on this device. Its rewards will be added to your account when you finish and reconnect.');
            apply(publicMiniState(session));
            if (offline_state.results) void trySyncOffline();
            return;
          } catch {
            setOfflineNotice('Offline play is not available for this game yet. You can keep playing online.');
          }
        }
        if (!alive) return;
        apply(serverState);
        useOnlineRefresh();
      } catch (e) {
        if (!alive) return;
        setLoadErr(navigator.onLine
          ? errText(e)
          : 'No saved offline game was found on this device. Start Connect Four while online once to prepare a game for offline play.');
      }
    };
    retryRef.current = boot;
    void boot();
    const wake = () => {
      if (offlineRef.current) void trySyncOffline();
      else if (navigator.onLine && document.visibilityState === 'visible') void queue?.request(true);
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      alive = false; retryRef.current = null; loader.current = null;
      queue?.dispose(); if (poll) window.clearInterval(poll); unsub();
      document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake);
    };
  }, [id, apply, trySyncOffline]);
  const act = async (fn: () => Promise<PublicRoomState>) => {
    if (busyRef.current) return; busyRef.current = true; setBusy(true); setError('');
    try { apply(await fn()); }
    catch (e) { const m = errText(e); setError(m); if (e instanceof MiniError && e.status === 409) void load(); else notify(m, 'error'); }
    finally { busyRef.current = false; setBusy(false); }
  };
   const localPlay = useCallback(async (step: number, action?: PlayAction, extra?: { card_id?: string; color?: MiniColor; call_one?: boolean; column?: number }) => {
    const current = offlineRef.current;
    if (!current?.state || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError('');
    try {
      const state = current.state;
      if (state.step !== step) throw new Error('The saved game moved to another turn.');
      const base = current.payload.base;
      const ownSeat = base.self_seat;
      if (ownSeat == null) throw new Error('This saved game has no player seat.');
      const seats = engineSeatList(base.seats);
      const actor = state.game === 'blackjack' ? ownSeat : state.current_seat;
      if (actor == null) throw new Error('The game is waiting for the next player.');
      if (!action && !seats.find(seat => seat.seat === actor)?.is_bot) return;
      const move = action ? { step, action, ...extra } : botAction(state, actor, () => 100);
      const input = { ...move, seat: actor } as MiniOfflineAction;
      const next = playGame(state, seats, actor, input);
      if (!action && state.game === 'youknow') holdYouKnowMove(next, move.action, true);
      const actions = [...current.payload.actions, input];
      const updated: LocalMiniSession = {
        ...current,
        payload: { ...current.payload, actions },
        state: next,
        status: next.results ? 'completed' : 'active',
      };
      if (next.results) updated.payload.completion_request = crypto.randomUUID();
      await saveOfflineSession(updated);
      offlineRef.current = updated; setOfflineSession(updated);
      apply(publicMiniState(updated));
      if (next.results) {
        await queueOfflineCompletion({
          id: updated.payload.completion_request!, userId: updated.userId,
          game: updated.game, sessionId: updated.id, result: actions, queuedAt: new Date().toISOString(),
        });
        if (navigator.onLine) void trySyncOffline();
        else setOfflineNotice('Game complete and saved on this device. Rewards will be added to your account when you reconnect.');
      }
    } catch (e) {
      const message = errText(e);
      setError(message);
    } finally { busyRef.current = false; setBusy(false); }
  }, [apply, trySyncOffline]);
  useOfflineYouKnowBot(offlineSession?.state, busy || !!error, localPlay);
  useEffect(() => {
    const session = offlineSession;
    if (session?.game !== 'connect_four' || busy || error || !session.state || session.state.results) return;
    const actor = session.state.current_seat;
    if (actor == null || !engineSeatList(session.payload.base.seats).find((seat) => seat.seat === actor)?.is_bot) return;
    const timer = window.setTimeout(() => void localPlay(session.state!.step), 450);
    return () => window.clearTimeout(timer);
  }, [offlineSession, busy, error, localPlay]);
  if (!s) return <div className="page-wrap mg"><div className="mg-center panel">{loadErr ? <><h2>Table unavailable</h2><p className="notice error">{loadErr}</p><div className="mg-actions"><button className="btn" onClick={() => void load()}><RefreshCw size={15} />Retry</button><Link href="/minigames" className="btn secondary">Back</Link></div></> : <><div className="loading-shimmer" /><div className="loading-shimmer" style={{ marginTop: 10 }} /></>}</div></div>;
  const { room } = s;
  const meta = GAME_META[room.game];
  const leave = async () => {
    if (busy) return; setBusy(true); setError('');
    try { const r = await miniLeave(room.id); apply(r); setConfirmLeave(false); nav('/minigames'); refreshRef.current(); }
    catch (e) { const m = errText(e); setError(m); notify(m, 'error'); }
    finally { setBusy(false); }
  };
  const meSeat = s.seats.find((x) => x.seat === s.self_seat);
  const forfeited = !!meSeat?.forfeited;
  const celebrating = celebrate === room.id && room.status === 'completed' && room.game === 'youknow' && !!s.state;
  return <div className={`page-wrap mg mg-room${room.game === 'blackjack' && (room.status === 'active' || s.state?.results_pending) ? ' mg-room-blackjack' : ''}`}>
      <div className="mg-roomhead"><Link href="/minigames" className="icon-btn" aria-label="Back to minigames"><ArrowLeft size={16} /></Link><div className="row-main"><div className="eyebrow">{meta.tag} · {room.game === 'blackjack' && room.capacity === 1 ? 'Solo vs dealer · ' : room.kind === 'quick' ? 'Previous search · ' : room.kind === 'public' ? 'Public · ' : 'Private · '}{room.mode === 'teams' ? '2v2 teams · ' : ''}{room.status}</div><h1>{meta.title}</h1></div>{room.status === 'waiting' && <button type="button" className="btn secondary" aria-label="Leave table" disabled={busy} onClick={() => void leave()} data-testid="button-leave"><LogOut size={15} />Leave table</button>}{(room.status === 'preparing' || room.status === 'active') && !offlineSession && !forfeited && meSeat && <button type="button" className="btn danger" aria-label="Leave table" disabled={busy} onClick={() => setConfirmLeave(true)} data-testid="button-leave-active"><LogOut size={15} />Leave table</button>}</div>
    {room.game === 'youknow' && room.reward_version >= 2 && <><YouKnowRules teams={room.mode === 'teams'} version={room.reward_version} />{confirmLeave && <div className="notice error" role="alert">YouKnow coin losses still apply after leaving. A bot finishes your hand; you cannot avoid an owed loss by leaving.</div>}</>}
    {confirmLeave && <div className="overlay" role="dialog" aria-modal="true"><div className="dialog"><div className="dialog-head"><h2>Leave this game?</h2></div><p className="subhead">Leaving now forfeits any unclaimed coins{room.game === 'blackjack' ? ' and your remaining Blackjack stake' : ''}. A bot takes over your seat and you cannot return to play.{room.game === 'youknow' && room.reward_version >= 2 ? ' Card-value coin losses still apply when the bot finishes your hand and can take your balance below zero.' : ''}</p><div className="mg-actions"><button className="btn danger" disabled={busy} onClick={() => void leave()} data-testid="button-confirm-leave">{busy ? 'Leaving…' : 'Forfeit and leave'}</button><button className="btn secondary" disabled={busy} onClick={() => setConfirmLeave(false)} data-testid="button-cancel-leave">Stay</button></div></div></div>}
    {forfeited && <div className="notice" role="status" data-testid="notice-forfeited">You left this game. A bot plays your seat. You are watching read-only and earn no rewards.{room.game === 'youknow' && room.reward_version >= 2 ? ' An owed card-value loss can still be deducted.' : ''}</div>}
    {error && <div className="notice error" role="alert">{error}</div>}
    {offlineNotice && <div className="notice" role="status" data-testid="notice-offline-game">
      <span>{offlineNotice}</span>
      {offlineSession?.state?.results && <button type="button" className="btn secondary" disabled={offlineSyncing || !navigator.onLine} onClick={() => void trySyncOffline()} data-testid="button-retry-offline-game">
        <RefreshCw size={15} />{offlineSyncing ? 'Uploading…' : 'Retry upload'}
      </button>}
    </div>}
    {loadErr && <div className="mg-net">Reconnecting… {loadErr}</div>}
    {room.status === 'waiting' && <Lobby s={s} busy={busy} act={act} notify={notify} />}
    {room.status === 'preparing' && <div className="panel mg-center" data-testid="mini-preparing"><div className="eyebrow">Match found</div><h2>Preparing the table…</h2><p className="subhead">The server is seating players and dealing. This only takes a moment.</p></div>}
    {(room.status === 'active' || celebrating || (room.status === 'completed' && s.state?.results_pending)) && s.state && <Table s={s} busy={busy || forfeited || celebrating} act={act} onPlay={offlineSession ? localPlay : undefined} onVictoryDone={celebrating ? () => setCelebrate(null) : undefined} />}
     {!celebrating && (room.status === 'closed' || (room.status === 'completed' && !s.state?.results_pending)) && <Results s={s} notify={notify} />}
  </div>;
}

type Act = (fn: () => Promise<PublicRoomState>) => Promise<void>;
type LocalPlay = (step: number, action: PlayAction, extra?: { card_id?: string; color?: MiniColor; call_one?: boolean; column?: number }) => Promise<void>;

export function Lobby({ s, busy, act, notify }: { s: PublicRoomState; busy: boolean; act: Act; notify: Notify }) {
  const { room, seats, self_seat } = s;
  const { state: economyState } = useEconomy();
  const me = seats.find((x) => x.seat === self_seat);
  const [bet, setBet] = useState(me?.bet ?? 10);
  const [youKnowTimerEnabled, setYouKnowTimerEnabled] = useState(room.youknow_match_timer_enabled !== false);
  const [shieldCount, setShieldCount] = useState(0);
  const [shieldBalance, setShieldBalance] = useState<number | null>(null);
  const [shieldError, setShieldError] = useState('');
  const [shieldRetry, setShieldRetry] = useState(0);
  const usesCoinShields = room.game === 'youknow' || room.game === 'blackjack';
  const negativeWagerBalance = usesCoinShields && (economyState?.balance ?? 0) < 0;
  useEffect(() => {
    let current = true;
    setShieldCount(0); setShieldBalance(null); setShieldError('');
    if (!me?.user_id || !['youknow', 'blackjack'].includes(room.game)) return;
    void requireDb().rpc('bf_mini_shield_inventory').then(({ data, error }) => {
      if (!current) return;
      if (error || !Number.isInteger(data) || data < 0) { setShieldError('Coin Shield options could not be loaded. Retry before readying.'); return; }
      setShieldBalance(Number(data));
    }, () => { if (current) setShieldError('Coin Shield options could not be loaded. Retry before readying.'); });
    return () => { current = false; };
  }, [room.id, room.game, me?.user_id, shieldRetry]);
  const isHost = me?.user_id === room.host_id;
  const humanCount = seats.filter((seat) => seat.user_id != null && !seat.forfeited).length;
  const canSetYouKnowTimer = isHost && room.game === 'youknow' && humanCount === 1 && seats.some((seat) => seat.is_bot);
  const link = `${window.location.origin}/minigames/join?token=${room.invite_token}`;
  const copy = (t: string, l: string) => navigator.clipboard.writeText(t).then(() => notify(`${l} copied.`, 'success'), () => notify('Copy failed — select and copy manually.', 'error'));
  const filled = seats.filter((x) => x.user_id || x.is_bot).length;
  const allReady = !s.team_switch_request && filled === room.capacity && seats.every((x) => (x.user_id || x.is_bot) ? x.ready : true);
  const bj = room.game === 'blackjack';
   const soloBlackjack = bj && room.capacity === 1;
   const botConnectFour = room.game === 'connect_four' && s.seats.some((seat) => seat.is_bot);
  const validBet = Number.isInteger(bet) && bet >= 1 && bet <= 5000;
   const legacyRequiredShields = bj ? maximumCoinShieldsForWager(bet) : me?.coin_multiplier === 30 ? 3 : 1;
   const maxShieldChoice = Math.min(
     shieldBalance ?? 0,
     bj ? maximumCoinShieldsForWager(bet) : MAX_COIN_SHIELDS_PER_MATCH,
   );
   const selectedShieldCount = me?.ready
     ? (me.coin_shields_selected || (me.coin_shield_opt_in ? legacyRequiredShields : 0))
     : Math.min(shieldCount, maxShieldChoice);
  const pub = room.kind === 'public';
   if (room.kind === 'quick' && room.game === 'war') return <QuickLobby s={s} />;
  return <div className="mg-lobby">
      {negativeWagerBalance && <div className="notice" role="status" data-testid="notice-negative-wager-balance">Your coin balance is below zero. Bring it back to zero or higher before placing another bet.</div>}
     {pub && <div className="notice" data-testid="notice-public-table"><Globe2 size={14} style={{ verticalAlign: -2 }} /> <strong>Public table.</strong> Listed for everyone · {modeLabel(room.mode)} · No code required. Code and invite below are optional shares.</div>}
      {soloBlackjack || botConnectFour
        ? <div className="notice" role="status" data-testid={soloBlackjack ? 'notice-blackjack-solo' : 'notice-connect-four-solo'}>{soloBlackjack ? 'Solo Blackjack · one player against the dealer. No bots or extra seats.' : 'Solo Connect Four · play against a bot.'}</div>
       : <section className="panel mg-share"><div className="eyebrow">{pub ? 'Optional share' : 'Private table'}</div><div className="mg-code mono" data-testid="text-room-code">{room.code}</div><div className="mg-actions"><button className="btn secondary" onClick={() => copy(room.code, 'Code')}><Copy size={14} />Copy code</button><button className="btn secondary" onClick={() => copy(link, 'Invite link')}><Copy size={14} />Copy invite link</button><RoomFriendInviteButton roomType="minigame" roomId={room.id} disabled={room.status !== 'waiting'} /></div></section>}
    <section className="panel"><div className="section-head" style={{ marginTop: 0 }}><h2>Seats {filled}/{room.capacity}</h2></div>
      <div className="mg-seats">{Array.from({ length: room.capacity }, (_, i) => { const x = seats.find((q) => q.seat === i); const taken = x && (x.user_id || x.is_bot); return <div key={i} className={`mg-seat ${taken ? '' : 'empty'} ${x?.ready ? 'ready' : ''}`}><>{taken && x ? <PlayerAvatar name={x.username} imageUrl={x.avatar_url} borderKey={x.avatar_border} hatKey={x.avatar_hat} size={36} decorative bot={x.is_bot} previewable={!x.is_bot} /> : <span className="avatar">{i + 1}</span>}</><div className="row-main"><div className="row-title">{taken ? x!.username : 'Open seat'}{x?.seat === self_seat ? ' (you)' : ''}</div><SeatBadges s={s} seat={i} /><div className="row-sub">{x?.is_bot ? 'Bot' : taken ? (x!.connected === false ? 'away' : 'here') : 'waiting'}{bj && x?.bet != null ? ` · bet ${x.bet}` : ''}</div></div>{taken && <span className={`pill ${x!.ready ? 'ok' : ''}`}>{x!.ready ? 'Ready' : 'Not ready'}</span>}</div>; })}</div>
    </section>
    {me && <section className="panel mg-bet">
      <YouKnowTeamChoice s={s} me={me} busy={busy} act={act} />
      {room.game === 'youknow' && <CoinStakes value={me.coin_multiplier ?? 1} disabled={busy || me.ready || negativeWagerBalance} onChange={(value) => void act(() => miniSetStakes(room.id, value))} />}
        {bj && <label className="field"><span>Your bet (1–5,000 coins) · win returns {validBet ? bet * (room.reward_version >= 4 ? 2 : 3) : '—'}</span><div className="mg-betrow"><input className="input" type="number" min={1} max={5000} value={bet} onChange={(e) => setBet(Math.floor(Number(e.target.value)))} disabled={me.ready || negativeWagerBalance} /><button type="button" className="btn secondary mg-max-bet" disabled={me.ready || negativeWagerBalance || bet === 5000} onClick={() => setBet(5000)} data-testid="button-blackjack-max-bet">Max Bet</button><input type="range" min={1} max={5000} value={validBet ? bet : 1} onChange={(e) => setBet(Number(e.target.value))} disabled={me.ready || negativeWagerBalance} aria-label="Bet slider" /></div></label>}
        {bj && <p className="row-sub" data-testid="help-blackjack-debt">You may bet more coins than you have. A wager can take your balance below zero; new bets are blocked until it returns to zero or higher.</p>}
      <div className="mg-actions">
        <div style={{ display: 'grid', gridTemplateColumns: usesCoinShields || canSetYouKnowTimer ? 'repeat(2, minmax(0, 1fr))' : '1fr', gap: 10, width: '100%' }}>
          {canSetYouKnowTimer && <label className="mg-youknow-timer-toggle" data-testid="label-youknow-match-timer">
            <input type="checkbox" checked={youKnowTimerEnabled} disabled={busy} onChange={(event) => setYouKnowTimerEnabled(event.currentTarget.checked)} data-testid="toggle-youknow-match-timer" />
            <span>4-minute match timer</span>
          </label>}
          {usesCoinShields && me.ready
            ? <button className="btn secondary" style={{ whiteSpace: 'normal', minWidth: 0 }} disabled={busy} onClick={() => void act(async () => { const next = await miniUnready(room.id); setShieldCount(0); return next; })} data-testid="button-unready"><X size={15} />Unready</button>
            : <button className="btn" style={{ whiteSpace: 'normal', minWidth: 0 }} disabled={busy || me.ready || negativeWagerBalance || (bj && !validBet) || (usesCoinShields && shieldBalance === null)} onClick={() => void act(() => miniReady(room.id, bj ? bet : undefined, selectedShieldCount))} data-testid="button-ready"><Check size={15} />{me.ready ? 'You are ready' : bj ? `Ready · bet ${validBet ? bet : '?'}` : 'Ready'}</button>}
          {usesCoinShields && <LobbyCoinShield balance={shieldBalance} selected={selectedShieldCount} max={maxShieldChoice} disabled={busy || me.ready} onChange={setShieldCount} />}
        </div>
         {isHost && !soloBlackjack && room.game !== 'chess' && room.game !== 'checkers' && <button className="btn secondary" disabled={busy || filled === room.capacity || (usesCoinShields && shieldBalance === null)} onClick={() => void act(() => miniFillBots(room.id))}><Bot size={15} />Fill with bots</button>}
        {isHost && <button className="btn" disabled={busy || !allReady || negativeWagerBalance || (usesCoinShields && shieldBalance === null)} onClick={() => void act(() => miniStart(room.id, youKnowTimerEnabled))} data-testid="button-start"><Play size={15} />Start</button>}
      </div>
        {['youknow', 'blackjack'].includes(room.game) && <p className="row-sub" data-testid="help-coin-shield">{shieldError || `${selectedShieldCount} Coin Shield${selectedShieldCount === 1 ? '' : 's'} selected · up to ${(selectedShieldCount * 1_000).toLocaleString()} coins protected. Selected shields are spent when the game starts, even if you win or draw; leaving after it starts does not refund them.`}</p>}
       {shieldError && <button className="btn secondary" onClick={() => setShieldRetry((value) => value + 1)} data-testid="button-retry-coin-shields">Retry shield options</button>}
       {isHost && !allReady && <p className="row-sub">{s.team_switch_request ? 'Resolve the pending team-switch request before starting.' : 'Every real player must press Ready, and every seat must be filled before the host can start.'}</p>}
      {!isHost && <p className="row-sub">The host starts the game once everyone is ready.</p>}
      {room.capacity > 1 && !soloBlackjack && !botConnectFour && <HumanMatchBonusNote testId="notice-minigame-lobby-human-match-bonus" />}
    </section>}
  </div>;
}

function QuickLobby({ s }: { s: PublicRoomState }) {
  const gameTitle = GAME_META[s.room.game].title;
  return <div className="mg-lobby" data-testid="mini-disabled-search-lobby">
    <section className="panel">
      <div className="eyebrow">Room update</div>
      <h2>{gameTitle} search tables are no longer available</h2>
      <p className="row-sub">Player-search matchmaking has been removed. Leave this table, then create or join a public or private room instead.</p>
    </section>
  </div>;
}

function YouKnowTeamChoice({ s, me, busy, act }: { s: PublicRoomState; me: MiniSeat; busy: boolean; act: Act }) {
  const { room, seats } = s;
  if (room.game !== 'youknow' || room.mode !== 'teams' || room.status !== 'waiting') return null;
  const currentTeam = me.team ?? me.seat % 2;
  const pending = s.team_switch_request;
  const isRequester = !!pending && pending.requester_id === me.user_id;
  const isDisplaced = !!pending && pending.displaced_id === me.user_id;
  const canChange = true;
  return <section className="field" data-testid="panel-youknow-team-choice">
    <label className="field">
      <span>Choose your team</span>
      <select className="select" value={currentTeam} disabled={busy || !canChange || !!pending}
        onChange={(e) => void act(() => miniChooseTeam(room.id, Number(e.target.value) === 0 ? 0 : 1))}
        data-testid={`select-${room.kind}-team`}>
        {[0, 1].map((team) => <option key={team} value={team}>Team {team + 1}</option>)}
      </select>
    </label>
    {pending && <div className="notice" role="status" data-testid="notice-team-switch-pending">
      {isRequester
        ? <>Your request to join Team {pending.target_team + 1} is waiting for {pending.displaced_name} to approve.</>
        : isDisplaced
          ? <>{pending.requester_name} wants to switch to Team {pending.target_team + 1} by swapping seats with you.</>
          : <>{pending.requester_name} requested a team change; waiting for {pending.displaced_name} to approve.</>}
      {' '}<Deadline at={pending.expires_at} />
      {(isRequester || isDisplaced) && <div className="mg-actions" style={{ marginTop: 8 }}>
        {isRequester && <button className="btn secondary" disabled={busy} onClick={() => void act(() => miniTeamSwitchAction(room.id, pending.id, 'cancel'))} data-testid="button-cancel-team-switch">Cancel request</button>}
        {isDisplaced && <>
          <button className="btn" disabled={busy} onClick={() => void act(() => miniTeamSwitchAction(room.id, pending.id, 'approve'))} data-testid="button-approve-team-switch">Approve switch</button>
          <button className="btn secondary" disabled={busy} onClick={() => void act(() => miniTeamSwitchAction(room.id, pending.id, 'decline'))} data-testid="button-decline-team-switch">Decline</button>
        </>}
      </div>}
    </div>}
    <small className="row-sub">Seats 1 &amp; 3 are Team 1; seats 2 &amp; 4 are Team 2. A friend invited to this room joins the inviter’s team when a seat is open. If switching teams would swap with another player, that player must approve.</small>
  </section>;
}

function Deadline({ at }: { at: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 500); return () => window.clearInterval(t); }, []);
  const sec = Math.max(0, Math.ceil((new Date(at).getTime() - now) / 1000));
  return Number.isFinite(sec) ? <span className="pill mono">{sec}s</span> : null;
}

/** Server-aligned reveal countdown: offset = server_time - local receipt time. */
function useReveal(st: { reveal_active?: boolean; reveal_until?: string; server_time?: string }) {
  const offset = useRef(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (st.server_time) { const t = new Date(st.server_time).getTime(); if (Number.isFinite(t)) offset.current = t - Date.now(); } }, [st.server_time]);
  const until = st.reveal_until ? new Date(st.reveal_until).getTime() : NaN;
  const active = !!st.reveal_active;
  useEffect(() => { if (!active) return; const t = window.setInterval(() => setNow(Date.now()), 250); return () => window.clearInterval(t); }, [active, st.reveal_until]);
  const remainMs = Number.isFinite(until) ? Math.max(0, until - (now + offset.current)) : 0;
  return { active, sec: Math.ceil(remainMs / 1000) };
}
type Reveal = { active: boolean; sec: number };

function Table({ s, busy, act, onPlay, onVictoryDone }: { s: PublicRoomState; busy: boolean; act: Act; onPlay?: LocalPlay; onVictoryDone?: () => void }) {
  useSoundEvents(`mini:${s.room.id}`, s.state, cardSoundEvents);
  useGameVictory(`mini:${s.room.id}`, s.state?.results?.some(r => r.seat === s.self_seat && r.outcome === 'win') ?? false, s.room.status === 'active' && !s.state?.results);
  useGameDefeat(`mini:${s.room.id}`, s.state?.results?.some(r => r.seat === s.self_seat && r.outcome === 'loss') ?? false, s.room.status === 'active' && !s.state?.results);
  const board = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (s.state?.game === 'youknow') board.current?.scrollIntoView({ block: 'start' });
  }, [s.state?.game]);
  const left = s.seats.filter((x) => x.forfeited);
  const boardGame = s.state!.game === 'chess' || s.state!.game === 'checkers';
  const st = { ...s.state!, players: s.state!.players.map((p) => left.some((x) => x.seat === p.seat)
    ? { ...p, name: `${p.name} (${boardGame ? 'Resigned' : 'Left · Bot'})` }
    : p) };
  s = { ...s, state: st };
  const play = (a: PlayAction, extra?: Parameters<typeof miniPlay>[3]) =>
    onPlay ? onPlay(st.step, a, extra) : act(() => miniPlay(s.room.id, st.step, a, extra));
  const boardMove = (move: BoardRoomMove) => { void act(() => miniBoardMove(s.room.id, st.step, move)); };
  const myTurn = st.current_seat == null || st.current_seat === s.self_seat;
  const reveal = useReveal(st);
  const timed = st.game !== 'youknow';
  const pausing = timed && (reveal.active || !!st.results_pending);
  const finished = s.room.status !== 'active';
  const offlineMode = !!onPlay;
  const untimedSoloBlackjack = st.game === 'blackjack'
    && st.players.filter((player) => !player.is_bot).length <= 1;
  const locked = busy || (timed && (pausing || finished));
  const tableBg = useRoomBackground(st.game === 'youknow' || st.game === 'blackjack' ? st.game : null, s.room.id);
  const table = <div ref={board} className={`mg-table ${st.game === 'youknow' ? 'mg-table-yk' : st.game === 'blackjack' ? 'mg-table-bj' : ''} ${st.game === 'blackjack' && st.players.length >= 4 ? 'mg-table-bj--full' : ''} ${tableBg ? 'gbg-host' : ''}`}>
    <GameSoundToggle />
    <GameBackdrop entry={tableBg} tone="felt" />
    {st.game === 'youknow' && <div className="pill" data-testid="text-youknow-active-stakes">Your coin stakes: {s.seats.find((p) => p.seat === s.self_seat)?.coin_multiplier ?? 1}× · locked</div>}
    {st.game !== 'youknow' && st.game !== 'blackjack' && <div className="mg-player-levels" aria-label="Players and levels">{s.seats.map((p) => <div key={p.seat}><strong>{p.username}{p.seat === s.self_seat ? ' (you)' : ''}</strong> {p.is_bot ? <span className="pill">Bot</span> : null} <SeatBadges s={s} seat={p.seat} /></div>)}</div>}
    <div className="mg-status">{st.game === 'youknow' ? <span className="mg-turn-number" data-testid="text-youknow-turn-progress">Turn {st.step}</span> : <span>{st.game === 'connect_four' ? `Move ${st.step}` : `Step ${st.step}`}</span>}{!['connect_four', 'chess', 'checkers'].includes(st.game) && <span>Deck {st.deck_count}</span>}{pausing ? <span className="mg-review-chip" role="status">{st.results_pending ? 'Final cards' : 'Card review'}{reveal.active ? ` · ${reveal.sec}s` : ''}</span> : <>{st.current_seat != null && <span>{myTurn ? 'Your turn' : `${st.players.find((p) => p.seat === st.current_seat)?.name || 'Seat ' + st.current_seat}'s turn`}</span>}{!offlineMode && !untimedSoloBlackjack && !finished && st.game !== 'youknow' && st.game !== 'chess' && st.game !== 'checkers' && <Deadline at={st.deadline} />}</>}</div>
    {st.message && <div className="mg-msg" aria-live="polite">{st.message}</div>}
    {st.game === 'war' && <War s={s} busy={locked} play={play} reveal={reveal} pausing={pausing} finished={finished} />}
    {st.game === 'youknow' && <YouKnow s={s} busy={busy || !myTurn} play={play} pausing={pausing} offlineMode={offlineMode} backdrop={tableBg} onVictoryDone={onVictoryDone} />}
    {st.game === 'blackjack' && <Blackjack s={s} busy={locked || !myTurn} play={play} reveal={reveal} pausing={pausing} finished={finished} />}
    {st.game === 'connect_four' && <ConnectFour s={s} busy={locked || !myTurn} play={play} finished={finished} />}
    {(st.game === 'chess' || st.game === 'checkers') && <MinigameBoardRoom s={s} busy={locked || !myTurn} onMove={boardMove} />}
  </div>;
  return st.game === 'blackjack'
    ? <GameFullscreen game="blackjack" title="Blackjack" scope="mg mg-bj-screen" autoExpandOnMobile>{table}</GameFullscreen>
    : table;
}
type PlayFn = (a: PlayAction, extra?: { card_id?: string; color?: MiniColor; call_one?: boolean; column?: number }) => Promise<void>;

const CONNECT_FOUR_DIFFICULTIES: ConnectFourDifficulty[] = ['easy', 'normal', 'hard'];

function ConnectFourRewardTable() {
  return <div className="mg-connect-four-reward-list" aria-label="Connect Four rewards">
    {CONNECT_FOUR_DIFFICULTIES.map((difficulty) => {
      const reward = CONNECT_FOUR_REWARDS[difficulty];
      return <div className="mg-connect-four-reward-row" key={difficulty} data-testid={`connect-four-reward-${difficulty}`}>
        <strong>{difficulty[0]!.toUpperCase() + difficulty.slice(1)}</strong>
        <span><b>Win</b> · +{reward.win.xp} Account XP / +{reward.win.coins} Coins</span>
      </div>;
    })}
  </div>;
}

function ConnectFour({ s, busy, play, finished, showMoveHistory = false }: { s: PublicRoomState; busy: boolean; play: PlayFn; finished: boolean; showMoveHistory?: boolean }) {
  const position = s.state?.connect_four;
  if (!position) return <div className="notice error" role="alert">The Connect Four board is unavailable. Refresh the room.</div>;
  const biome = beastdokuBiomeFor(s.room.id, 3);
  const me = s.state?.players.find((player) => player.seat === s.self_seat);
  const colorName = (seat: number) => seat === position.red_seat ? 'red' : 'yellow';
  const myColor = s.self_seat == null ? null : colorName(s.self_seat);
  const whoseTurn = s.state?.current_seat == null ? null : s.state.players.find((player) => player.seat === s.state?.current_seat);
  const result = s.state?.results?.find((entry) => entry.seat === s.self_seat);
  const playerVersusPlayer = (s.state?.players.filter((player) => !player.is_bot).length ?? 0) === 2;
  const difficulty = s.room.connect_four_difficulty ?? s.state?.connect_four_difficulty ?? 'normal';
  const reward = CONNECT_FOUR_REWARDS[difficulty];
  const moveHistory = position.move_history ?? [];
  const occupiedCells = position.cells.filter((cell) => cell !== 0).length;
  const hasCompleteMoveHistory = moveHistory.length === occupiedCells;
  return <section className="mg-connect-four" aria-label="Connect Four game" data-testid="connect-four-board"
    data-biome={biome.id}
    style={{ '--game-biome-image': `url("${GAME_BIOME_ART[biome.id]}")` } as CSSProperties}>
    <div className="mg-connect-four-summary">
      <span className={`mg-connect-four-player${myColor === 'red' ? ' is-red' : ' is-yellow'}`}><i />{me?.name ?? 'You'}{myColor ? ` · ${myColor} checker` : ''}</span>
      <span aria-hidden="true">vs</span>
      {s.state?.players.filter((player) => player.seat !== s.self_seat).map((player) =>
        <span key={player.seat} className={`mg-connect-four-player${colorName(player.seat) === 'red' ? ' is-red' : ' is-yellow'}`}><i />{player.name}{player.is_bot ? ' · Bot' : ''}{s.state?.results?.some((entry) => entry.seat === player.seat && entry.outcome === 'win') ? ' · winner' : ''}</span>)}
    </div>
    <p className="mg-connect-four-turn" role="status">
      {finished ? result?.outcome === 'win' ? 'You win!' : result?.outcome === 'draw' ? 'It’s a draw.' : 'Game over.' : whoseTurn ? `${whoseTurn.seat === s.self_seat ? 'Your' : `${whoseTurn.name}’s`} turn` : 'Game over'}
      {s.state?.message ? ` · ${s.state.message}` : ''}
    </p>
    <p className="mg-connect-four-live-rewards" data-testid="connect-four-rewards">
      {playerVersusPlayer ? 'Player match · recorded on the Connect Four multiplayer weekly board' : `${difficulty[0]!.toUpperCase() + difficulty.slice(1)} win reward · +${reward.win.xp} Account XP / +${reward.win.coins} Coins`}
    </p>
    <div className="mg-connect-four-grid" role="group" aria-label="Choose a column">
      {Array.from({ length: 7 }, (_, column) => {
        const full = position.cells[5 * 7 + column] !== 0;
        return <button key={column} className="mg-connect-four-column" type="button"
          aria-label={`Drop ${myColor ?? 'your'} checker in column ${column + 1}`}
          disabled={busy || full || finished || s.state?.current_seat !== s.self_seat}
          onClick={() => void play('drop', { column })} data-testid={`connect-four-column-${column + 1}`}>
          {Array.from({ length: 6 }, (_, screenRow) => {
            const piece = position.cells[(5 - screenRow) * 7 + column] ?? 0;
            return <span key={screenRow} className={`mg-connect-four-cell${piece === 1 ? ' is-red' : piece === 2 ? ' is-yellow' : ''}`} aria-hidden="true" />;
          })}
        </button>;
      })}
    </div>
    <p className="mg-connect-four-help">Tap any open column to drop your checker. Connect four horizontally, vertically, or diagonally.</p>
    {showMoveHistory && <details className="mg-connect-four-history" data-testid="connect-four-move-history">
      <summary>Review moves · {moveHistory.length}</summary>
      {hasCompleteMoveHistory
        ? moveHistory.length
          ? <ol>{moveHistory.map((move, index) => {
            const player = s.state?.players.find((entry) => entry.seat === move.seat);
            return <li key={`${index}-${move.seat}-${move.column}`}>
              <strong>{index + 1}</strong>
              <span>{player?.name ?? `Seat ${move.seat}`}{move.seat === s.self_seat ? ' (you)' : ''}</span>
              <span>{move.piece === 1 ? 'Red' : 'Yellow'} · Column {move.column + 1}</span>
            </li>;
          })}</ol>
          : <p className="row-sub">No moves were played.</p>
        : <p className="row-sub">Move-by-move review is unavailable for this saved game. The final board is shown above.</p>}
    </details>}
    {playerVersusPlayer
      ? <Link className="btn secondary" href={weeklyBoardHref('connect_four', 'online')}>View Connect Four multiplayer board</Link>
      : <><MinigameWeeklyLink game="connect_four" /><Link className="btn secondary" href="/minigames/leaderboard/connect_four">View Connect Four league</Link></>}
  </section>;
}

function War({ s, busy, play, reveal, pausing, finished }: { s: PublicRoomState; busy: boolean; play: PlayFn; reveal: Reveal; pausing: boolean; finished: boolean }) {
  const st = s.state!;
  const me = st.players.find((p) => p.seat === s.self_seat);
  return <div className="mg-war">
    <div className="mg-war-meta"><span className="pill">Round {st.step} / 200</span>{!!st.war_pot && <span className="pill warn">Tie pot {st.war_pot}</span>}</div>
    <div className="mg-war-field">{st.players.map((p) => { const rev = st.war_reveal?.find((r) => r.seat === p.seat); return <div key={p.seat} className="mg-war-side"><div className="row-title">{p.name}{p.seat === s.self_seat ? ' (you)' : ''}</div><div className="row-sub">{p.count} cards{p.flipped && !rev ? ' · flipped' : ''}</div><div className="mg-war-slot">{rev ? <MiniCardView card={rev.card} /> : <MiniCardView hidden />}</div></div>; })}</div>
    <button className="btn mg-big" disabled={busy || !me || me.flipped} onClick={() => void play('flip')} data-testid="button-flip"><Hand size={16} />{st.results_pending ? `Final cards · results in ${reveal.sec}s` : pausing ? `Review cards · next flip in ${reveal.sec}s` : finished ? 'Game over' : me?.flipped ? 'Waiting for opponent…' : 'Flip top card'}</button>
  </div>;
}

const isWildCard = (c: MiniCard) => c.color === 'wild' || c.value === 'wild' || c.value === 'draw4' || !c.color;

function WildPicker({ card, onPick, onCancel, container }: { card: MiniCard; onPick: (c: MiniColor) => void; onCancel: () => void; container?: HTMLElement | null }) {
  const first = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const cancelRef = useRef(onCancel); cancelRef.current = onCancel;
  useEffect(() => {
    const html = document.documentElement, body = document.body;
    const prev = [html.style.overflow, body.style.overflow];
    html.style.overflow = 'hidden'; body.style.overflow = 'hidden';
    first.current?.focus();
    const k = (e: KeyboardEvent) => {
      if (document.querySelector('.ykat-team-hand-dialog')?.contains(document.activeElement)) return;
      if (e.key === 'Escape') { e.preventDefault(); cancelRef.current(); return; }
      if (e.key !== 'Tab' || !box.current) return;
      const f = Array.from(box.current.querySelectorAll<HTMLElement>('button:not([disabled])'));
      if (!f.length) return;
      const a = f[0], z = f[f.length - 1], cur = document.activeElement;
      if (!box.current.contains(cur)) { e.preventDefault(); a.focus(); }
      else if (e.shiftKey && cur === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && cur === z) { e.preventDefault(); a.focus(); }
    };
    const fin = (e: FocusEvent) => {
      const target = e.target as Node;
      const inTeammateDialog = document.querySelector('.ykat-team-hand-dialog')?.contains(target);
      if (box.current && !box.current.contains(target) && !inTeammateDialog) first.current?.focus();
    };
    document.addEventListener('keydown', k, true); document.addEventListener('focusin', fin);
    return () => { document.removeEventListener('keydown', k, true); document.removeEventListener('focusin', fin); html.style.overflow = prev[0]; body.style.overflow = prev[1]; };
  }, []);
  return createPortal(<div className="ykb-wild-scrim" onClick={onCancel} data-testid="overlay-wild-color">
    <div ref={box} className="ykb-wild" role="dialog" aria-modal="true" aria-labelledby="ykb-wild-title" onClick={(e) => e.stopPropagation()}>
      <div className="eyebrow">{card.label} · {card.name}</div>
      <h3 id="ykb-wild-title">Choose the next colour</h3>
      <div className="ykb-wild-grid">{COLORS.map((c, i) => <button key={c} ref={i === 0 ? first : undefined} type="button" className={`ykb-wild-btn c-${c}`} onClick={() => onPick(c)} data-testid={`button-wild-${c}`}>{c}</button>)}</div>
      <button type="button" className="btn secondary ykb-wild-cancel" onClick={onCancel} data-testid="button-wild-cancel">Cancel</button>
    </div>
  </div>, container ?? document.body);
}

function YouKnow({ s, busy, play, pausing, offlineMode, backdrop, onVictoryDone }: { s: PublicRoomState; busy: boolean; play: PlayFn; pausing: boolean; offlineMode: boolean; backdrop: GameBackground | null; onVictoryDone?: () => void }) {
  const st = s.state!;
  const top = st.discard?.[st.discard.length - 1];
  const [callOne, setCallOne] = useState(false);
  const [wild, setWild] = useState<{ card: MiniCard; step: number } | null>(null);
  const inflight = useRef(false);
  const [pickerHost, setPickerHost] = useState<HTMLDivElement | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const hand = st.self_hand;
  const drawnMode = !!st.drawn_id;
  const meP = st.players.find((p) => p.seat === s.self_seat);
  const meSeatRow = s.seats.find((x) => x.seat === s.self_seat);
  const finished = s.room.status !== 'active';
  const spectator = !meP || !!meSeatRow?.forfeited;
  const ownTurn = !finished && !spectator && st.current_seat === s.self_seat;
  const locked = busy || !ownTurn || pausing;
  const turnName = st.players.find((p) => p.seat === st.current_seat)?.name;
  const handState = finished ? 'finished' : spectator ? 'spectator' : pausing ? 'review' : ownTurn ? 'own' : 'waiting';
  const badge = handState === 'finished' ? 'Game over' : handState === 'spectator' ? 'Watching' : handState === 'review' ? 'Cards moving' : handState === 'own' ? 'Your turn' : 'Waiting';
  const badgeSub = handState === 'review' ? (ownTurn ? 'Your turn opens after the card lands' : 'Watch the draw or play') : handState === 'own' ? (drawnMode ? 'Play the drawn card or pass' : 'Tap or swipe a legal card toward discard; tap the deck to draw') : handState === 'waiting' ? `${turnName || 'Another player'} is playing` : handState === 'spectator' ? 'Read-only seat' : 'No more moves';
  useEffect(() => { setWild(null); }, [st.step, st.current_seat]);
  useEffect(() => { if (locked) setWild(null); }, [locked]);
  const activeColor = st.active_color || top?.color || '';
  const isOk = (c: MiniCard) => isLegalYouKnowPlay(c, hand, st.active_color, top, st.drawn_id);
  const currentColor = COLORS.find((color) => color === activeColor) ?? COLORS.find((color) => color === top?.color);
  const drawFourHint = ownTurn && !drawnMode && currentColor
    && hand.some((c) => c.value === 'draw4' && !canPlayYouKnowDrawFour(c, hand, activeColor, top))
    ? `You can only play +4 when you have no ${currentColor} cards in your hand.`
    : undefined;
  const send = async (a: PlayAction, extra?: Parameters<PlayFn>[1]) => {
    if (inflight.current || locked) return;
    inflight.current = true;
    try { await play(a, extra); } finally { inflight.current = false; }
  };
  const playCard = async (c: MiniCard, color?: MiniColor) => {
    const call = hand.length === 2 ? callOne : false;
    setWild(null);
    await send('play', { card_id: c.id, ...(color ? { color } : {}), call_one: call });
    setCallOne(false);
  };
  const tap = (c: MiniCard) => {
    if (inflight.current || locked || !isOk(c)) return;
    if (isWildCard(c)) { trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setWild({ card: c, step: st.step }); } else void playCard(c);
  };
  const wildPicker = wild && <WildPicker container={pickerHost} card={wild.card} onPick={(c) => void playCard(wild.card, c)} onCancel={() => { const t = trigger.current; setWild(null); window.setTimeout(() => { if (t && t.isConnected) t.focus({ preventScroll: true }); }, 0); }} />;
  return <>
    <GameFullscreen game="youknow" title="YouKnow table" scope="ykat-focus" autoExpandOnMobile
      expandedBackground={backdrop ? <GameBackdrop entry={backdrop} tone="felt" /> : null}
      expandedExtra={(h, mobile) => <YouKnowOrientationToggle host={h} initialMode={mobile ? 'landscape' : 'auto'} />}>
      <YouKnowAvatarTable s={s} pausing={pausing} CardView={MiniCardView} top={top} activeColor={activeColor} matchDeadline={st.match_deadline} serverTime={st.server_time} hand={hand} drawnMode={drawnMode} ownTurn={ownTurn} locked={locked} busy={busy}
      spectator={spectator} finished={finished} handState={handState} badge={badge} badgeSub={badgeSub} isOk={isOk} selectedId={wild?.card.id} callOne={callOne}
      drawFourHint={drawFourHint}
      showTurnClock={!offlineMode && s.seats.filter((seat) => seat.user_id != null).length > 1}
      onToggleCall={() => setCallOne(!callOne)} onDraw={() => void send('draw')} onPass={() => void send('pass')} onTap={tap} />
    <div ref={setPickerHost} className="ykat-picker-host" />
    {onVictoryDone && <YouKnowVictory s={s} onDone={onVictoryDone} />}
    </GameFullscreen>
    {wildPicker}
  </>;
}

function BlackjackPlayerName({ player, seat, self = false, reaction }: { player: NonNullable<PublicRoomState['state']>['players'][number]; seat?: MiniSeat; self?: boolean; reaction?: 'win' | 'loss' }) {
  const label = player.status === 'bust' ? 'BUST' : player.status === 'stand' ? 'STAND' : player.last_action?.action === 'hit' ? 'HIT!' : null;
  const state = player.status === 'bust' ? 'bust' : player.status === 'stand' ? 'stand' : 'hit';
  const avatarReaction = player.status === 'bust' ? 'loss' : reaction;
  return <span className={`bj-player-name bj-player-${state}`} data-testid={`bj-player-name-${player.seat}`}><PlayerAvatar name={player.name} imageUrl={seat?.avatar_url} borderKey={seat?.avatar_border} hatKey={seat?.avatar_hat} reaction={avatarReaction} size={32} decorative bot={player.is_bot} previewable={!player.is_bot} />
    <span className="bj-username">{player.name}{self ? ' (you)' : ''}{label === 'BUST' && <strong className="bj-action bj-action-bust" role="status" aria-label={`${player.name} busted`} data-testid={`bj-action-${player.seat}`}>BUST</strong>}</span>
    {label && label !== 'BUST' && <strong className={`bj-action bj-action-${state}`} role="status" aria-label={`${player.name}: ${label}`} data-testid={`bj-action-${player.seat}`}>{label}</strong>}
    {player.is_bot && <span className="pill"><Bot size={10} />Bot</span>}
    {seat?.level != null && <span className="pill">Lv {seat.level}</span>}
  </span>;
}

function Blackjack({ s, busy, play, reveal, pausing, finished }: { s: PublicRoomState; busy: boolean; play: PlayFn; reveal: Reveal; pausing: boolean; finished: boolean }) {
  const st = s.state!;
  const me = st.players.find((p) => p.seat === s.self_seat);
  const myBet = s.seats.find((x) => x.seat === s.self_seat)?.bet;
  const dealer = st.dealer || [];
  const nextDealer = useReveal({ ...st, reveal_until: st.dealer_next_reveal_at ?? st.reveal_until });
  const dealerAction = st.dealer_total != null && st.dealer_total > 21 && st.revealing
    ? 'BUST' : st.dealer_next_reveal_at ? 'HIT!' : st.revealing && st.results_pending ? 'STAND' : null;
  const reviewText = st.dealer_next_reveal_at ? `Dealer revealing · next card in ${nextDealer.sec}s` : st.results_pending ? `Final hands · results in ${reveal.sec}s` : `Card review · ${reveal.sec}s`;
  return <div className="mg-bj">
     <section className="mg-dealer"><div className="bj-dealer-heading"><span className="eyebrow">Dealer{st.dealer_total != null && st.revealing ? ` · ${st.dealer_total}` : ''}{st.revealing && <> · {dealer.length} card{dealer.length === 1 ? '' : 's'} shown</>}</span>{dealerAction && <strong className={`bj-dealer-action bj-dealer-action-${dealerAction === 'BUST' ? 'bust' : dealerAction === 'HIT!' ? 'hit' : 'stand'}`} role="status" aria-live="polite" data-testid="bj-dealer-action">{dealerAction}</strong>}</div>{dealerAction === 'BUST' && <strong className="bj-dealer-bust-overlay" aria-hidden="true" data-testid="bj-dealer-bust-overlay">BUST</strong>}<div className="mg-row" style={{ '--bj-card-count': Math.max(2, dealer.length) } as React.CSSProperties}>{dealer.map((c, i) => <MiniCardView key={c.id + i} card={c} small hidden={i === 1 && !st.revealing} />)}{dealer.length === 1 && <MiniCardView small hidden />}</div></section>
    {st.dealer_gutsy && <p className="bj-gutsy-note" role="status" data-testid="text-blackjack-dealer-gutsy">The dealer felt gutsy and wanted to get closer to 21.</p>}
    {pausing && <div className="mg-review" role="status" aria-live="polite"><span className="mg-turn-dot" aria-hidden="true" />{reviewText}</div>}
     <div className="mg-bj-players">{st.players.filter((p) => p.seat !== s.self_seat).map((p) => <div key={p.seat} className={`mg-opp ${st.current_seat === p.seat ? 'turn' : ''}`}><BlackjackPlayerName player={p} seat={s.seats.find((x) => x.seat === p.seat)} reaction={avatarReaction(s, p.seat)} /><span className="pill">{p.total ?? '?'}{p.status && p.status !== 'playing' ? ` · ${p.status}` : ''}</span><div className="mg-row" style={{ '--bj-card-count': Math.max(1, p.cards?.length ?? 0) } as React.CSSProperties}>{(p.cards || []).map((c) => <MiniCardView key={c.id} card={c} small />)}</div></div>)}</div>
     <section className="panel mg-hand-panel">{me && <BlackjackPlayerName player={me} seat={s.seats.find((x) => x.seat === me.seat)} self reaction={avatarReaction(s, me.seat)} />}<div className="section-head" style={{ marginTop: 8 }}><h2>Your hand · {me?.total ?? '—'}</h2><span className="pill"><Coins size={12} /> bet {myBet ?? '—'}</span></div>
      <div className="mg-hand" tabIndex={0} role="region" aria-label="Your Blackjack cards" style={{ '--bj-card-count': Math.max(1, st.self_hand.length) } as React.CSSProperties}>{st.self_hand.map((c) => <MiniCardView key={c.id} card={c} small />)}</div>
      {me?.status === 'playing' && me.total === 21 && <p className="row-sub" role="status">Your opening hand is 21! Select Stand when you’re ready.</p>}
      {me?.status && me.status !== 'playing' && <p className="row-sub">You {me.status === 'bust' ? 'busted' : 'stand'}. {finished || st.results_pending ? 'Results coming up.' : 'Waiting for the house.'}</p>}
      {pausing && me?.status === 'playing' && <p className="row-sub">Cards on review. Actions resume in {reveal.sec}s.</p>}
      <div className="mg-actions"><button className="btn" disabled={busy || me?.status !== 'playing' || (me?.total ?? 0) >= 21} onClick={() => void play('hit')} data-testid="button-hit">Hit</button><button className="btn secondary" disabled={busy || me?.status !== 'playing'} onClick={() => void play('stand')} data-testid="button-stand">Stand</button></div>
    </section>
  </div>;
}

function avatarReaction(s: PublicRoomState, seat: number): 'win' | 'loss' | undefined {
  if (s.room.game !== 'youknow' && s.room.game !== 'blackjack') return undefined;
  const player = s.state?.players.find((entry) => entry.seat === seat);
  if (s.room.game === 'blackjack' && player?.status === 'bust') return 'loss';
  const outcome = s.state?.results?.find((entry) => entry.seat === seat)?.outcome;
  return outcome === 'win' || outcome === 'loss' ? outcome : undefined;
}

function ResultCoins({ s, result }: { s: PublicRoomState; result: NonNullable<NonNullable<PublicRoomState['state']>['results']>[number] }) {
  const isBot = s.seats.find((seat) => seat.seat === result.seat)?.is_bot;
  if (s.room.game === 'youknow' && isBot) {
    const coins = youKnowDisplayCoins(result, true);
    const amount = Math.abs(coins);
    const phrase = coins > 0 ? 'Would have won' : coins < 0 ? 'Would have lost' : 'Would have received';
    return <span className="pill mono reward-copy-case" data-testid={`text-bot-coin-result-${result.seat}`}>{phrase} {coins !== 0 && (coins > 0 ? '+' : '−')}{amount > 0 ? <CoinTally value={amount} receiptKey={`mini-bot:${s.room.id}:${result.seat}`} /> : '0'} Coins</span>;
  }
  return <span className="pill mono reward-copy-case">{signed(result.coins)} Coins</span>;
}

function blackjackResultHandLabel(s: PublicRoomState, result: { seat: number; hand_value?: number }) {
  if (s.room.game !== 'blackjack') return null;
  const player = s.state?.players.find((entry) => entry.seat === result.seat);
  const total = result.hand_value ?? player?.total;
  if (total == null) return null;
  if (player?.status === 'bust') return `Busted on ${total}`;
  if (player?.status === 'stand') return `Stood on ${total}`;
  return `Hand total ${total}`;
}

function ResultPlayerIdentity({ s, seat, interactive, onOpen }: { s: PublicRoomState; seat: number; interactive: boolean; onOpen: (userId: string) => void }) {
  const player = s.seats.find((x) => x.seat === seat);
  if (!player) return <span>{`Seat ${seat}`}</span>;
  const identity = <><PlayerAvatar name={player.username} imageUrl={player.avatar_url} borderKey={player.avatar_border} hatKey={player.avatar_hat} reaction={avatarReaction(s, seat)} size={32} decorative bot={player.is_bot} previewable={!player.is_bot} /><span>{player.username}{seat === s.self_seat ? ' (you)' : ''}</span></>;
  if (!interactive || player.is_bot || !player.user_id) return <span className="mg-result-player">{identity}</span>;
  if (seat === s.self_seat) return <Link href="/profile" className="mg-result-player-link" data-testid={`link-result-profile-${seat}`}>{identity}</Link>;
  return <button type="button" className="mg-result-player-link" onClick={() => onOpen(player.user_id!)} data-testid={`button-result-profile-${seat}`} aria-label={`View ${player.username}'s profile`}>{identity}</button>;
}

function MinigameOpponentProfileDialog({ roomId, userId, onClose }: { roomId: string; userId: string; onClose: () => void }) {
  const [profile, setProfile] = useState<FriendProfile | null>(null);
  const [friendState, setFriendState] = useState<Awaited<ReturnType<typeof loadFriendsState>> | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [requestOutcome, setRequestOutcome] = useState<'sent' | 'pending' | 'accepted' | 'already_friends' | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    Promise.allSettled([loadMinigameOpponentProfile(roomId, userId), loadFriendsState()]).then(([profileResult, friendsResult]) => {
      if (!active) return;
      if (profileResult.status === 'fulfilled') setProfile(profileResult.value);
      else setError(profileResult.reason instanceof Error ? profileResult.reason.message : 'Could not load this profile.');
      if (friendsResult.status === 'fulfilled') setFriendState(friendsResult.value);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [roomId, userId]);

  useEffect(() => {
    let active = true;
    cardImageUrl(profile?.avatar_url ?? null).then((url) => { if (active) setAvatar(url); }).catch(() => { if (active) setAvatar(null); });
    return () => { active = false; };
  }, [profile?.avatar_url]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isFriend = friendState?.friends.some((friend) => friend.user_id === userId) ?? false;
  const outgoing = friendState?.outgoing.some((friend) => friend.user_id === userId) ?? false;
  const incoming = friendState?.incoming.some((friend) => friend.user_id === userId) ?? false;
  const requestLabel = requestOutcome === 'accepted' ? 'You are now friends'
    : requestOutcome === 'already_friends' || isFriend ? 'Already friends'
    : requestOutcome === 'sent' || outgoing ? 'Friend request sent'
    : requestOutcome === 'pending' ? 'Request already pending'
    : incoming ? 'Accept and add friend' : 'Add friend';

  const addFriend = async () => {
    if (!profile || busy || isFriend || outgoing || requestOutcome) return;
    setBusy(true); setError('');
    try {
      const result = await sendFriendRequest(profile.username);
      setRequestOutcome(result.status);
      void loadFriendsState().then(setFriendState).catch(() => undefined);
    } catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  };

  return <div className="mg-profile-overlay" role="presentation">
    <section className="mg-profile-dialog" role="dialog" aria-modal="true" aria-labelledby="mg-profile-title" data-testid="dialog-minigame-opponent-profile">
      <div className="mg-profile-heading"><div><div className="eyebrow">Match profile</div><h2 id="mg-profile-title">{profile?.username ?? 'Player profile'}</h2></div><button type="button" className="btn secondary" onClick={onClose} aria-label="Back to match"><ArrowLeft size={15} />Back</button></div>
      {loading && <div className="loading-shimmer" style={{ height: 100 }} aria-label="Loading profile" />}
      {error && <div className="notice error" role="alert">{error}</div>}
      {!loading && profile && <>
        <div className="mg-profile-identity"><PlayerAvatar name={profile.username} imageUrl={avatar} borderKey={profile.avatar_border} hatKey={profile.avatar_hat} size={76} /><div><strong>{profile.username}</strong><span>Level {profile.level} · {profile.total_xp.toLocaleString()} XP</span></div></div>
        <div className="mg-profile-stats">
          <div><strong>{profile.wins.toLocaleString()}</strong><span>Wins</span></div>
          <div><strong>{profile.losses.toLocaleString()}</strong><span>Losses</span></div>
          <div><strong>{profile.matches_played.toLocaleString()}</strong><span>Matches</span></div>
          <div><strong>{profile.collection_size.toLocaleString()}</strong><span>Cards</span></div>
        </div>
        <button type="button" className="btn" onClick={() => void addFriend()} disabled={busy || isFriend || outgoing || requestOutcome !== null} data-testid="button-add-friend-from-match">
          {busy ? 'Sending request…' : requestLabel}
        </button>
      </>}
      <button type="button" className="btn secondary" onClick={onClose}><ArrowLeft size={15} />Back</button>
    </section>
  </div>;
}

function Results({ s, notify }: { s: PublicRoomState; notify: Notify }) {
  useGameVictory(`mini:${s.room.id}`, s.state?.results?.some(r => r.seat === s.self_seat && r.outcome === 'win') ?? false, false);
  const [, nav] = useLocation();
  const r = s.state?.results || [];
  const mine = r.find((x) => x.seat === s.self_seat);
  const myBlackjackHand = mine ? blackjackResultHandLabel(s, mine) : null;
  const finalDealerCards = s.room.game === 'blackjack' ? s.state?.dealer : undefined;
  const finalDealerTotal = s.state?.dealer_total;
  const [profileUserId, setProfileUserId] = useState('');
  const [rematchBusy, setRematchBusy] = useState(false);
  const showProfiles = s.room.status === 'completed' && (s.room.game === 'youknow' || s.room.game === 'blackjack');
  const hasHumanOpponent = s.self_seat != null && s.seats.some(
    (seat) => seat.seat !== s.self_seat && !!seat.user_id && !seat.is_bot && !seat.forfeited,
  );
  const openPublicRematch = async (
    game: MiniGame,
    capacity: 2 | 4,
    mode: 'solo' | 'teams',
    coinMultiplier: CoinMultiplierChoice = 1,
    connectFourDifficulty: ConnectFourDifficulty = 'normal',
    connectFourPlayerFirst = true,
    rematchTeammateId?: string,
  ) => {
    const next = await miniPublicCreate(game, capacity, mode, coinMultiplier, connectFourDifficulty, connectFourPlayerFirst, rematchTeammateId);
    if (game === 'youknow' && mode === 'teams' && rematchTeammateId) {
      const teammateReturned = next.seats.some((seat) => seat.user_id === rematchTeammateId && !seat.is_bot && !seat.forfeited);
      notify(teammateReturned
        ? 'Your teammate joined the public rematch. Other players can still join while seats are open.'
        : 'Your public team rematch is open. Your teammate can join it, and other players can join while seats are open.',
      'success');
    } else {
      notify(`A shared public ${GAME_META[game].title} room is ready. Players who choose Play again or Public room will join it automatically.`, 'success');
    }
    nav(`/minigames/room/${next.room.id}`);
  };
  const playAgain = async () => {
    if (rematchBusy) return;
    setRematchBusy(true);
    try {
      if (s.room.game === 'blackjack') {
        const capacity = s.room.capacity === 2 ? 2 : s.room.capacity === 4 ? 4 : 1;
        if (hasHumanOpponent && capacity > 1) {
          await openPublicRematch('blackjack', capacity === 4 ? 4 : 2, 'solo');
          return;
        }
        const next = await miniCreate('blackjack', capacity, true, 'solo');
        notify(capacity === 1
          ? 'A new solo Blackjack table is ready. Set your wager and start.'
          : 'A private Blackjack rematch room is ready. Invite friends from the lobby.', 'success');
        nav(`/minigames/room/${next.room.id}`);
        return;
      }
      if (s.room.game === 'chess' || s.room.game === 'checkers') {
        if (!navigator.onLine) throw new Error('Connect to the internet to start another player match.');
        if (hasHumanOpponent) {
          await openPublicRematch(s.room.game, 2, 'solo');
          return;
        }
        const next = await miniCreate(s.room.game, 2, true, 'solo');
        notify(`A new private ${s.room.game === 'chess' ? 'Chess' : 'Checkers'} room is ready. Invite a player from the room.`, 'success');
        nav(`/minigames/room/${next.room.id}`);
        return;
      }
      if (s.room.game === 'connect_four') {
        if (!navigator.onLine) throw new Error('Connect to the internet to prepare another Connect Four game.');
        const difficulty = s.room.connect_four_difficulty ?? s.state?.connect_four_difficulty ?? 'normal';
        const playerFirst = s.self_seat != null && s.state?.connect_four
          ? s.state.connect_four.red_seat === s.self_seat
          : true;
        if (hasHumanOpponent) {
          await openPublicRematch('connect_four', 2, 'solo', 1, difficulty, playerFirst);
          return;
        }
        let nextRoomId: string;
        try {
          nextRoomId = (await miniCreate('connect_four', 2, true, 'solo', 1, difficulty, playerFirst)).room.id;
        } catch (error) {
          if (!isTemporaryMiniServiceFailure(error)) throw error;
          const current = await miniCurrent();
          if (!current.room || current.room.game !== 'connect_four') {
            throw error;
          }
          nextRoomId = current.room.id;
        }
        await startConnectFourSoloRoom(nextRoomId);
        notify(`A new ${difficulty} Connect Four game is ready.`, 'success');
        nav(`/minigames/room/${nextRoomId}`);
        return;
      }
      if (hasHumanOpponent) {
        const mySeat = s.seats.find((seat) => seat.seat === s.self_seat);
        const myTeam = mine?.team ?? mySeat?.team ?? (mySeat ? mySeat.seat % 2 : null);
        const rematchTeammateId = s.room.mode === 'teams' && myTeam != null
          ? s.seats.find((seat) => seat.seat !== s.self_seat
            && (seat.team ?? seat.seat % 2) === myTeam
            && !!seat.user_id && !seat.is_bot && !seat.forfeited)?.user_id ?? undefined
          : undefined;
        await openPublicRematch('youknow', s.room.capacity === 4 ? 4 : 2, s.room.mode, 1, 'normal', true, rematchTeammateId);
        return;
      }
      const next = await miniCreate('youknow', 4, true, 'teams');
      notify('New YouKnow team room opened. Invite friends from the lobby.', 'success');
      nav(`/minigames/room/${next.room.id}`);
    } catch (error) {
      notify(errText(error), 'error');
    } finally {
      setRematchBusy(false);
    }
  };
  const coinTone = !mine ? 'is-neutral' : mine.coins < 0 ? 'is-loss' : mine.coins > 0 && mine.outcome !== 'loss' ? 'is-gain' : 'is-neutral';
  return <div className="mg-results">
    {mine && s.room.status === 'completed' && (s.room.game === 'youknow' || s.room.game === 'blackjack') && <CompletionBonus source={s.room.game} id={s.room.id} />}
    {mine && s.room.status === 'completed' && s.room.game !== 'war'
      && <MinigameTreasureBonus game="mini_room" id={s.room.id} />}
    {s.room.game === 'youknow' && mine && <p className="row-sub" data-testid="text-youknow-result-stakes">Your coin stakes: {mine.coin_multiplier ?? 1}×{mine.base_scored_coins != null ? ` · base ${signed(mine.base_scored_coins)} coins` : ''}{mine.card_play_coins ? ` · card plays +${mine.card_play_coins} fixed coins` : ''} · Account XP is listed separately.</p>}
    <section className={`mg-verdict o-${mine?.outcome || 'none'}`}><div className="eyebrow">{s.room.status === 'closed' ? 'Table closed' : 'Final'}{mine?.place ? ` · Place ${mine.place}` : ''}{mine?.team != null ? ` · Team ${mine.team + 1}` : ''}</div><h2>{mine ? (mine.outcome === 'win' ? 'You won' : mine.outcome === 'loss' ? 'You lost' : s.room.game === 'blackjack' ? mine.refund_reason === 'lower_bust' ? 'Bet refunded' : 'Push' : 'Draw') : 'Game over'}</h2>{mine && <div className={`mg-coins mono mg-coin-result ${coinTone}`} data-testid="text-minigame-coins"><Coins size={32} aria-hidden="true" /><span className="mg-coin-result-number">{mine.coins > 0 ? <CoinTally value={mine.coins} receiptKey={`mini:${s.room.id}:${mine.seat}`} signed={s.room.game !== 'blackjack'} /> : s.room.game === 'blackjack' ? mine.coins : signed(mine.coins)}</span><span className={`mg-coin-result-caption ${s.room.game === 'blackjack' ? '' : 'mg-coin-result-caption-case'}`}>{s.room.game === 'blackjack' ? `${mine.coin_shield_used && mine.outcome === 'loss' ? 'wager protected' : mine.outcome === 'win' ? `${s.room.reward_version >= 4 ? '2×' : '3×'} total return` : mine.outcome === 'draw' ? 'wager refunded' : 'wager lost'} · bet ${mine.bet}` : 'Coins'}</span></div>}
      {mine?.refund_reason === 'lower_bust' && <p data-testid="text-blackjack-bust-refund">You and the dealer both busted, but your total was lower. Your full bet was refunded; this is not a win.</p>}
       {myBlackjackHand && <p className="row-sub" data-testid="text-blackjack-final-hand">Your hand: {myBlackjackHand}.</p>}
       {finalDealerCards && finalDealerCards.length > 0 && finalDealerTotal != null && <p className="row-sub" data-testid="text-blackjack-dealer-final-hand">Dealer’s hand: {finalDealerCards.map((card) => card.label || card.name).join(' · ')} — {finalDealerTotal > 21 ? 'busted on' : 'stood on'} {finalDealerTotal}.</p>}
       {mine?.base_win_coins != null && mine.hand_value_coins != null && <p className="mono" data-testid="text-youknow-breakdown">Win bonus {mine.base_win_coins} + hand payout {mine.hand_value_coins} = {mine.base_win_coins + mine.hand_value_coins} {s.room.reward_version >= 5 ? 'doubled coins before stakes' : 'coins'}{mine.coins !== mine.base_win_coins + mine.hand_value_coins ? ` (wallet change ${signed(mine.coins)})` : ''}. Account XP and level bonuses are separate.</p>}
        {s.room.game === 'youknow' && mine?.hand_value != null && <p>Remaining hand: {mine.hand_value} coin value.{mine.scored_coins != null && mine.coins !== mine.scored_coins ? ` Card-based result: ${signed(mine.scored_coins)}; wallet change reflects the full result.` : ''}</p>}
         {mine?.coin_shield_used && <p className="coin-shield-result" role="status" data-testid="text-coin-shield-protected">
           {`Coin Shield${(mine.coin_shields_used ?? 1) === 1 ? '' : 's'} ×${mine.coin_shields_used ?? 1} spent when the game started.`}
           {(mine.coins_protected ?? 0) > 0 ? ` ${mine.coins_protected} coins were protected from this loss.` : mine.outcome === 'loss' ? ' No coins were at risk to protect.' : ' Protection was not needed for this result.'}
         </p>}
      {mine?.xp != null && <div className="mg-coins mono" data-testid="text-minigame-xp">+{mine.xp} Account XP</div>}
       {mine && (mine.coins > 0 || (mine.xp ?? 0) > 0) && <HumanRewardMultiplierDisclosure
         receipt={mine}
         testId="text-minigame-reward-multipliers"
       />}
      {mine?.level_before != null && mine.level_after != null && mine.level_after > mine.level_before && <div className="level-up" role="status" data-testid="text-minigame-level-up">Level up! Level {mine.level_before} → {mine.level_after}</div>}
       {s.state?.message && <p>{s.state.message}</p>}</section>
       {s.room.game === 'connect_four' && <section className="panel mg-connect-four-review" aria-label="Connect Four game review" data-testid="connect-four-game-review">
         <div className="mg-connect-four-review-head">
           <div><div className="eyebrow">Game review</div><h2>Final board</h2><p className="row-sub">Review the board and move order, then try again.</p></div>
           <button type="button" className="btn" onClick={() => void playAgain()} disabled={rematchBusy} data-testid="button-connect-four-play-again">
             <RefreshCw size={15} />{rematchBusy ? 'Starting game…' : 'Play again'}
           </button>
         </div>
         <ConnectFour s={s} busy play={async () => undefined} finished showMoveHistory />
       </section>}
      {r.length > 0 && <section className="panel" aria-label="Match results">{r.map((x) => {
        const blackjackHand = blackjackResultHandLabel(s, x);
        return <div key={x.seat} className="match-row" data-testid={`result-mini-${x.seat}`}>
          <div className="row-main">
            <div className="row-title">{x.place ? `${x.place}. ` : ''}<ResultPlayerIdentity s={s} seat={x.seat} interactive={showProfiles} onOpen={setProfileUserId} /> <SeatBadges s={s} seat={x.seat} /></div>
            <div className="row-sub">
              {s.seats.find((q) => q.seat === x.seat)?.forfeited
                ? s.room.game === 'chess' || s.room.game === 'checkers' ? 'Resigned · ' : 'Left · Bot control · '
                : ''}
              {x.outcome[0]?.toUpperCase()}{x.outcome.slice(1)}
              {blackjackHand ? ` · ${blackjackHand}` : x.hand_value != null ? ` · hand value ${x.hand_value}` : ''}
              {x.base_win_coins != null && x.hand_value_coins != null ? ` · ${x.base_win_coins} + ${x.hand_value_coins}` : ''}
              {x.coin_shield_used ? ` · Coin Shield${(x.coin_shields_used ?? 1) === 1 ? '' : 's'} ×${x.coin_shields_used ?? 1} spent${(x.coins_protected ?? 0) > 0 ? ` · ${x.coins_protected} coins protected` : x.outcome === 'loss' ? '' : ' · protection not needed'}` : ''}
              {s.seats.find((q) => q.seat === x.seat)?.is_bot ? ' · Bot (no wallet)' : ''}
              {s.room.game === 'blackjack' ? ` · bet ${x.bet}` : x.xp != null ? ` · +${x.xp} Account XP` : ''}
            </div>
          </div>
          <ResultCoins s={s} result={x} />
        </div>;
      })}</section>}
     {profileUserId && showProfiles && <MinigameOpponentProfileDialog roomId={s.room.id} userId={profileUserId} onClose={() => setProfileUserId('')} />}
     <div className="mg-actions">
       {s.room.status === 'completed' && s.room.game === 'blackjack' &&
         <button type="button" className="btn" onClick={() => void playAgain()} disabled={rematchBusy} data-testid="button-blackjack-play-again">
           <Dices size={15} />{rematchBusy ? 'Opening table…' : 'Play again'}
         </button>}
        {s.room.status === 'completed' && s.room.game === 'youknow' && (s.room.mode === 'teams' || hasHumanOpponent) &&
         <button type="button" className="btn" onClick={() => void playAgain()} disabled={rematchBusy} data-testid="button-youknow-play-again">
            <Users size={15} />{rematchBusy ? 'Finding players…' : 'Play again'}
         </button>}
      {s.room.status === 'completed' && (s.room.game === 'chess' || s.room.game === 'checkers') &&
        <button type="button" className="btn" onClick={() => void playAgain()} disabled={rematchBusy} data-testid={`button-${s.room.game}-play-again`}>
           <RefreshCw size={15} />{rematchBusy ? 'Finding players…' : 'Play again'}
        </button>}
       <Link href="/minigames" className="btn"><Play size={15} />New game</Link><Link href="/" className="btn secondary">Home</Link>
     </div>
  </div>;
}
