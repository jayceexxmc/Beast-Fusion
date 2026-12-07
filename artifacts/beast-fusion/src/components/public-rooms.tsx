import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Bot, Globe2, RefreshCw, Search, Users } from 'lucide-react';
import { publicLobbies, type PublicLobby } from '@/lib/public-lobbies-db';
import { createPublicLobbyLoader } from '@/lib/public-lobby-loader';
import './public-rooms.css';

const errText = playerErrorMessage;

export function usePublicLobbies(game: PublicLobby['game']) {
  const loader = useMemo(
    () => createPublicLobbyLoader(() => publicLobbies(game), errText),
    [game],
  );
  const { rooms, error, loading } = useSyncExternalStore(
    loader.subscribe,
    loader.getSnapshot,
    loader.getSnapshot,
  );
  const load = loader.load;
  useEffect(() => {
    void load();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 5000);
    const wake = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', wake); window.addEventListener('focus', wake);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', wake); window.removeEventListener('focus', wake); };
  }, [load]);
  return { rooms, error, loading, reload: load };
}

const MODE_LABEL: Record<string, string> = { '1v1': '1v1', '2v2': '2v2', 'battle-royale': 'Royale', solo: 'Free for all', teams: '2v2 teams', complex: 'Complex Mode' };
export const modeLabel = (m: string) => MODE_LABEL[m] || m;

function Countdown({ at }: { at: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.ceil((new Date(at).getTime() - now) / 1000));
  return <span className="pill mono">{s > 0 ? `bots in ~${s}s` : 'filling'}</span>;
}

export function PublicRoomList({ game, title, matches, onJoin, disabled, busyId, testPrefix }: {
  game: PublicLobby['game']; title: string; matches?: (r: PublicLobby) => boolean;
  onJoin: (r: PublicLobby) => void; disabled?: boolean; busyId?: string; testPrefix: string;
}) {
  const { rooms, error, loading, reload } = usePublicLobbies(game);
  const [onlyMatch, setOnlyMatch] = useState(false);
  const list = (rooms ?? []).filter((r) => r.open_seats > 0 && (!onlyMatch || !matches || matches(r)));
  const availability = loading && !rooms ? 'loading' : error ? 'error' : list.length ? 'available' : 'empty';
  const availabilityLabel = availability === 'available'
    ? 'Open rooms available'
    : availability === 'loading'
      ? 'Checking open rooms'
      : availability === 'error'
        ? rooms ? 'Could not refresh open rooms' : 'Open rooms unavailable'
        : 'No open rooms';
  return <section className="pr-list" data-testid={`${testPrefix}-public-rooms`}>
    <header className="pr-head">
      <span className="pr-title"><Globe2 size={15} />{title}</span>
      <span className={`pr-live is-${availability}`} role="status" aria-label={availabilityLabel} data-testid={`${testPrefix}-room-availability`} />
      {matches && <label className="pr-filter"><input type="checkbox" checked={onlyMatch} onChange={(e) => setOnlyMatch(e.target.checked)} data-testid={`${testPrefix}-filter-match`} />My mode</label>}
      <button type="button" className="icon-btn" onClick={() => void reload()} aria-label="Refresh rooms" data-testid={`${testPrefix}-refresh-rooms`}><RefreshCw size={14} /></button>
    </header>
    {loading && !rooms ? <div className="pr-skel"><span /><span /></div>
      : <>
        {error && <div className="notice error" role="alert" data-testid={`${testPrefix}-rooms-error`}>
          Could not {rooms ? 'refresh' : 'load'} open rooms. {error}
          {rooms?.length ? ' Showing the last successful list until refresh succeeds.' : ''}
          <button type="button" className="btn secondary" onClick={() => void reload()} data-testid={`${testPrefix}-retry-rooms`}><RefreshCw size={13} />Retry</button>
        </div>}
        {!error && !list.length
          ? <div className="pr-empty" data-testid={`${testPrefix}-rooms-empty`}><Search size={16} /><span>No open tables{onlyMatch ? ' in this mode' : ''} right now. Start one and others will see it here.</span></div>
          : list.length > 0 && <ul>{list.map((r) => <li key={r.id} className={`pr-row k-${r.kind}`} data-testid={`${testPrefix}-room-${r.id}`}>
        <div className="row-main">
          <div className="pr-row-top"><span className={`pr-kind ${r.kind}`}>{r.kind === 'quick' ? 'Searching' : 'Public'}</span><strong>{['connect_four', 'chess', 'checkers'].includes(r.game) ? '1v1' : modeLabel(r.mode)}</strong><span className="row-sub">{r.capacity} seats</span></div>
          <div className="row-sub pr-meta"><span>Host {r.host_name}</span><span><Users size={11} /> {r.players}/{r.capacity}</span>{r.bots > 0 && <span><Bot size={11} /> {r.bots}</span>}{r.difficulty && <span>bots {r.difficulty}</span>}{r.fill_at && <Countdown at={r.fill_at} />}</div>
        </div>
        <button type="button" className="btn" disabled={disabled || !!busyId} onClick={() => onJoin(r)} data-testid={`${testPrefix}-join-${r.id}`}>{busyId === r.id ? 'Joining...' : 'Join'}</button>
      </li>)}</ul>}
      </>}
  </section>;
}
