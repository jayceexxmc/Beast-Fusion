import { playerErrorMessage } from '@/lib/player-message';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { DoorOpen, Layers, RefreshCw, Swords, Users } from 'lucide-react';
import { validateDeck } from '@/lib/deck-rules';
import { miniPublicJoin } from '@/lib/minigames-db';
import { onlineAction } from '@/lib/online-db';
import { publicLobbies, type PublicLobby } from '@/lib/public-lobbies-db';
import { requestPublicLobbyJoin } from '@/lib/public-lobby-requests-db';
import { roomRaidBoard, type RoomRaid } from '@/lib/raid-rooms-db';
import type { CardRecord, Deck } from '@/lib/beast-db';
import './home-public-room-feed.css';

const modeName = (room: PublicLobby) => {
  if (room.game === 'blackjack') return 'Shared dealer';
  if (room.game === 'youknow') return room.mode === 'teams' ? '2v2 teams' : 'Free for all';
  if (room.game === 'connect_four' || room.game === 'chess' || room.game === 'checkers') return '1v1';
  return room.mode === 'battle-royale' ? 'Free for all' : room.mode;
};

const gameName = (room: PublicLobby) => room.game === 'arena'
  ? room.ranked ? 'Simple Mode' : 'Battle Arena'
  : room.game === 'youknow' ? 'YouKnow'
  : room.game === 'blackjack' ? 'Blackjack'
  : room.game === 'connect_four' ? 'Connect Four'
  : room.game === 'chess' ? 'Chess' : 'Checkers';

const errorText = playerErrorMessage;

export function HomePublicRoomFeed({
  profileId,
  username,
  decks,
  cards,
}: {
  profileId: string;
  username: string;
  decks: Deck[];
  cards: CardRecord[];
}) {
  const [, setLocation] = useLocation();
  const [lobbies, setLobbies] = useState<PublicLobby[] | null>(null);
  const [raidRooms, setRaidRooms] = useState<RoomRaid[] | null>(null);
  const [myRaidRoomIds, setMyRaidRoomIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshError, setRefreshError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [deckId, setDeckId] = useState('');
  const inFlight = useRef(false);

  const validDecks = useMemo(
    () => decks.filter(deck => validateDeck(deck.card_ids, cards).valid),
    [decks, cards],
  );

  useEffect(() => {
    if (!validDecks.some(deck => deck.id === deckId)) setDeckId(validDecks[0]?.id ?? '');
  }, [validDecks, deckId]);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const [lobbyResult, raidResult] = await Promise.allSettled([publicLobbies(), roomRaidBoard()]);
    const errors: string[] = [];
    if (lobbyResult.status === 'fulfilled') {
      setLobbies(lobbyResult.value.filter(room => room.kind === 'public' && room.open_seats > 0)
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));
    } else errors.push(`Game rooms: ${errorText(lobbyResult.reason)}`);
    if (raidResult.status === 'fulfilled') {
      setRaidRooms(raidResult.value.public_rooms.filter(room => room.visibility === 'public' && room.status === 'active')
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));
      setMyRaidRoomIds(raidResult.value.mine.map(room => room.id));
    } else errors.push(`Raid rooms: ${errorText(raidResult.reason)}`);
    setRefreshError(errors.join(' · '));
    setLoading(false);
    inFlight.current = false;
  }, []);

  useEffect(() => {
    void load();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 10_000);
    const wake = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
    };
  }, [load]);

  const joinLobby = async (room: PublicLobby) => {
    if (busyId) return;
    setBusyId(room.id);
    setActionError('');
    try {
      if (room.game === 'arena') {
        if (!deckId) throw new Error('Save a valid 12-card Arena deck before joining.');
        if (room.kind === 'quick') {
          const result = await onlineAction('join_public', { room_id: room.id, deck_id: deckId });
          if (!result?.room?.id) throw new Error('We could not open this room. Please try again.');
          setLocation(`/online/room/${encodeURIComponent(result.room.id)}`);
        } else {
          await requestPublicLobbyJoin('arena', room.id, deckId);
          setLocation('/minigames?waitingLobby=1');
        }
      } else {
        const result = await miniPublicJoin(room.id, 10, 1);
        setLocation(`/minigames/room/${encodeURIComponent(result.room.id)}`);
      }
    } catch (error) {
      setActionError(errorText(error));
      setBusyId('');
    }
  };

  const openRaid = (room: RoomRaid, isMember: boolean) => {
    setActionError('');
    setLocation(isMember
      ? `/raids?room=${encodeURIComponent(room.id)}`
      : `/raids?join=${encodeURIComponent(room.id)}`);
  };

  const lobbyList = lobbies ?? [];
  const raidList = raidRooms ?? [];
  const count = lobbyList.length + raidList.length;
  const unavailable = !loading && lobbies === null && raidRooms === null;

  return <section className="panel home-public-rooms" aria-labelledby="home-public-rooms-title" data-testid="panel-home-public-rooms">
    <header className="home-public-rooms-head">
      <div>
        <div className="home-public-rooms-kicker"><span className="home-public-rooms-live-dot" />Live feed</div>
        <h2 id="home-public-rooms-title">Public rooms</h2>
      </div>
      <button className="icon-btn" type="button" aria-label="Refresh public rooms" onClick={() => void load()} disabled={loading} data-testid="button-home-public-rooms-refresh">
        <RefreshCw size={15} className={loading ? 'is-spinning' : undefined} />
      </button>
    </header>
    <p className="home-public-rooms-note">Join open rooms across Arena, Minigames, and Room Raids. Public Arena rooms ask the host to approve within 30 seconds. Feed refreshes while this page is visible.</p>
    {lobbyList.some(room => room.game === 'arena') && <label className="home-public-rooms-deck field">
      <span>Arena deck</span>
      <select className="select" value={deckId} onChange={event => setDeckId(event.target.value)} disabled={!validDecks.length} data-testid="select-home-public-arena-deck">
        {!validDecks.length && <option value="">No valid Arena deck saved</option>}
        {validDecks.map(deck => <option key={deck.id} value={deck.id}>{deck.name}</option>)}
      </select>
      {!validDecks.length && <span className="row-sub">A valid 12-card deck is required to join Arena rooms. <Link href="/decks" className="text-link">Build a deck</Link>.</span>}
    </label>}
    {actionError && <div className="notice error home-public-rooms-error" role="alert" data-testid="error-home-public-room-join">{actionError}</div>}
    {refreshError && <div className="home-public-rooms-warning" role="status" data-testid="warning-home-public-rooms">
      Some rooms could not refresh: {refreshError}. <button className="text-link" type="button" onClick={() => void load()}>Retry</button>
    </div>}
    {loading && !lobbies && !raidRooms ? <div className="home-public-rooms-loading" role="status">Checking open rooms…</div>
      : unavailable ? <div className="home-public-rooms-empty" role="status">Public rooms are temporarily unavailable. <button className="text-link" type="button" onClick={() => void load()}>Retry</button></div>
      : !count ? <div className="home-public-rooms-empty" role="status" data-testid="empty-home-public-rooms">No public rooms are open right now. Create one in Arena, Minigames, or Room Raids and it will appear here.</div>
      : <ul className="home-public-rooms-list">
        {lobbyList.map(room => {
          const mine = room.host_name === username;
          const joining = busyId === room.id;
          return <li key={`${room.game}-${room.id}`} className="home-public-room-row" data-testid={`home-public-room-${room.id}`}>
            <span className={`home-public-room-icon ${room.game}`} aria-hidden="true">{room.game === 'arena' ? <Swords size={16} /> : room.game === 'youknow' ? <Layers size={16} /> : <Users size={16} />}</span>
            <span className="home-public-room-copy">
              <strong>{gameName(room)} · {modeName(room)}</strong>
              <span>{mine ? 'Hosted by you' : `Hosted by ${room.host_name}`} · {room.players}/{room.capacity} players · {room.open_seats} open</span>
            </span>
            <button type="button" className={mine ? 'btn secondary' : 'btn'} disabled={!!busyId || (!mine && room.game === 'arena' && !deckId)}
              onClick={() => mine ? setLocation(room.game === 'arena' ? `/online/room/${encodeURIComponent(room.id)}` : `/minigames/room/${encodeURIComponent(room.id)}`) : void joinLobby(room)}
              data-testid={`button-home-public-room-${room.id}`}>
              {joining ? 'Joining…' : mine ? 'Open' : 'Join'}
            </button>
          </li>;
        })}
        {raidList.map(room => {
          const isMember = room.host_id === profileId || myRaidRoomIds.includes(room.id);
          const hostLabel = room.host_id === profileId ? 'Hosted by you' : 'Public Room Raid';
          const hpLeft = Math.max(0, room.max_hp - room.total_damage);
          return <li key={`raid-${room.id}`} className="home-public-room-row" data-testid={`home-public-room-${room.id}`}>
            <span className="home-public-room-icon raid" aria-hidden="true"><DoorOpen size={16} /></span>
            <span className="home-public-room-copy">
              <strong>Room Raid · {room.title}</strong>
              <span>{hostLabel} · {room.raid.boss.name} · {room.participant_count} raiders · {hpLeft.toLocaleString()} HP left</span>
            </span>
            <button type="button" className={isMember ? 'btn secondary' : 'btn'} disabled={!!busyId}
              onClick={() => openRaid(room, isMember)} data-testid={`button-home-public-room-${room.id}`}>
              {isMember ? 'Open' : 'Join'}
            </button>
          </li>;
        })}
      </ul>}
  </section>;
}
