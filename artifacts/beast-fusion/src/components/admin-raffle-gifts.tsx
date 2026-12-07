import { useRef, useState } from 'react';
import { Gift, Search, Ticket } from 'lucide-react';
import { adminPlayers, adminRaffleTicketGift, type AdminPlayer } from '@/lib/admin-db';
import './admin-raffle-gifts.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;

export function AdminRaffleGifts({ notify }: { notify: Notify }) {
  const [query, setQuery] = useState('');
  const [players, setPlayers] = useState<AdminPlayer[]>([]);
  const [selected, setSelected] = useState<AdminPlayer | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);
  const requestId = useRef<string | null>(null);

  async function searchPlayers() {
    setError('');
    try {
      const result = await adminPlayers(query.trim(), 1);
      setPlayers(result.players);
      setSearched(true);
      requestId.current = null;
      setSelected(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not search players.');
    }
  }

  async function giftTickets() {
    if (!selected || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000 || reason.trim().length < 3) return;
    setBusy(true);
    setError('');
    try {
      requestId.current ??= crypto.randomUUID();
      const result = await adminRaffleTicketGift(selected.id, quantity, requestId.current, reason.trim());
      notify(`${result.quantity} raffle ticket${result.quantity === 1 ? '' : 's'} added for ${selected.username}.`, 'success');
      requestId.current = null;
      setReason('');
      setQuantity(1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not gift raffle tickets.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="page-wrap" data-testid="admin-raffle-gifts">
    <div className="page-heading"><div>
      <div className="eyebrow">Admin · player gifts</div>
      <h1>Gifting users</h1>
      <p className="subhead">Add audited raffle tickets to a player’s current Eastern-week drawing. Gifts do not use the paid ticket offer.</p>
    </div></div>
    <div className="grid admin-raffle-gifts-layout">
      <section className="panel" style={{ padding: 16 }}>
        <h2 style={{ marginTop: 0 }}>Choose a player</h2>
        <label className="field"><span>Username or player ID</span><div className="admin-raffle-gift-search">
          <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void searchPlayers(); }} placeholder="Search players" data-testid="raffle-gift-search" />
          <button className="btn secondary" onClick={() => void searchPlayers()} aria-label="Search players" data-testid="button-raffle-gift-search"><Search size={15} />Search</button>
        </div></label>
        {searched && <div className="grid" style={{ gap: 7, marginTop: 12 }}>
          {players.length ? players.map((player) => <button type="button" className={`btn ${selected?.id === player.id ? '' : 'secondary'}`} key={player.id} onClick={() => { requestId.current = null; setSelected(player); }} style={{ justifyContent: 'space-between', textAlign: 'left' }} data-testid={`button-raffle-gift-player-${player.id}`}>
            <span><b>{player.username}</b><small style={{ display: 'block', opacity: .75 }}>Level {player.level} · {player.id.slice(0, 8)}</small></span><Gift size={15} />
          </button>) : <p className="row-sub">No players found.</p>}
        </div>}
      </section>
      <section className="panel" style={{ padding: 16 }}>
        <h2 style={{ marginTop: 0 }}><Ticket size={17} /> Grant raffle tickets</h2>
        <p className="row-sub">{selected ? `Selected: ${selected.username}` : 'Choose a player first.'} Tickets go into the current Eastern-week draw.</p>
        <label className="field"><span>Tickets (1–1,000)</span><input className="input" type="number" min={1} max={1000} step={1} value={quantity} onChange={(e) => { requestId.current = null; setQuantity(Number(e.target.value)); }} disabled={!selected} data-testid="raffle-gift-quantity" /></label>
        <label className="field"><span>Reason for the gift</span><textarea className="input" rows={3} maxLength={240} value={reason} onChange={(e) => { requestId.current = null; setReason(e.target.value); }} disabled={!selected} placeholder="Required for the audit record" data-testid="raffle-gift-reason" /></label>
        {error && <div className="notice error" role="alert" data-testid="raffle-gift-error">{error}</div>}
        <button className="btn" disabled={!selected || busy || quantity < 1 || quantity > 1000 || reason.trim().length < 3} onClick={() => void giftTickets()} data-testid="button-raffle-gift-submit">
          <Gift size={15} />{busy ? 'Adding…' : 'Gift tickets'}
        </button>
      </section>
    </div>
  </div>;
}
