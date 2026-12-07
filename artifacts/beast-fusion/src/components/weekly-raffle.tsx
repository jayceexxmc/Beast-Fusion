import { playerErrorMessage } from '@/lib/player-message';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Coins, Gift, RefreshCw, Ticket, Trophy } from 'lucide-react';
import { useEconomy } from '@/components/economy-provider';
import { buyWeeklyRaffleTickets, claimWeeklyRaffleTicket, loadWeeklyRaffle, type WeeklyRaffleState } from '@/lib/weekly-raffle-db';
import './weekly-raffle.css';

const MAX_BATCH_FALLBACK = 10_000;

function remaining(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days ? `${days}d ${hours}h` : `${hours}h ${minutes}m`;
}

function formatRefreshTime(value: string | undefined) {
  if (!value) return 'Waiting for first count';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Count refreshed';
  return `${date.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' })} ${date.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}`;
}

export function WeeklyRaffle() {
  const economy = useEconomy();
  const [state, setState] = useState<WeeklyRaffleState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [showPrizeList, setShowPrizeList] = useState(false);
  const [condensed, setCondensed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('bf:weekly-raffle:condensed') === 'true';
    } catch {
      return false;
    }
  });
  const [clock, setClock] = useState(Date.now());
  const [serverOffset, setServerOffset] = useState(0);
  const buyRequest = useRef<{ id: string; quantity: number } | null>(null);

  const reload = useCallback(async () => {
    try {
      const next = await loadWeeklyRaffle();
      setState(next);
      setServerOffset(Date.parse(next.server_time) - Date.now());
      setError('');
    } catch {
      setError('The raffle is temporarily unavailable. Please check back later.');
    }
  }, []);

  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => setClock(Date.now()), 30_000);
    const publicCountTimer = window.setInterval(() => { void reload(); }, 8 * 60 * 60 * 1000);
    const refreshOnFocus = () => { if (document.visibilityState === 'visible') void reload(); };
    document.addEventListener('visibilitychange', refreshOnFocus);
    window.addEventListener('focus', refreshOnFocus);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(publicCountTimer);
      document.removeEventListener('visibilitychange', refreshOnFocus);
      window.removeEventListener('focus', refreshOnFocus);
    };
  }, [reload]);

  const drawAt = state ? Date.parse(state.week_end_at ?? `${state.week_end}T00:00:00Z`) : 0;
  const drawIn = state ? remaining(drawAt - (clock + serverOffset)) : '';
  const coinBalance = economy.walletBalance ?? economy.state?.balance ?? 0;
  const unitPrice = state?.coin_ticket_price ?? 10;
  const batchLimit = state?.coin_ticket_max_batch ?? MAX_BATCH_FALLBACK;
  const affordableQuantity = Math.min(batchLimit, Math.floor(coinBalance / unitPrice));
  const purchaseCost = quantity * unitPrice;
  const animatedPrizeUnavailable = state?.prizes.some(
    (prize) => prize.key === 'animated_variant' && !prize.available,
  ) ?? false;
  const toggleCondensed = () => {
    const next = !condensed;
    setCondensed(next);
    try {
      window.localStorage.setItem('bf:weekly-raffle:condensed', String(next));
    } catch {
      // Keep the in-memory choice when browser storage is unavailable.
    }
  };

  async function claim() {
    if (!state || state.daily_claimed || busy) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const requestId = crypto.randomUUID();
      const result = await claimWeeklyRaffleTicket(requestId);
      setState(result);
      setServerOffset(Date.parse(result.server_time) - Date.now());
      if (result.claim_added) setSuccess('Your free ticket is in this week’s draw.');
      else setError('You have already claimed today’s raffle ticket.');
    } catch (e) {
      setError(playerErrorMessage(e, 'Could not claim today’s ticket.'));
    } finally {
      setBusy(false);
    }
  }

  async function buyTickets() {
    if (!state?.coin_purchase_enabled || busy || quantity < 1 || quantity > batchLimit || quantity > affordableQuantity) return;
    setBusy(true);
    setError('');
    setSuccess('');
    const request = buyRequest.current;
    if (request && request.quantity !== quantity) {
      setBusy(false);
      setError('A previous purchase is still being checked. Retry it with the same ticket amount.');
      return;
    }
    const requestId = request?.id ?? crypto.randomUUID();
    buyRequest.current = { id: requestId, quantity };
    try {
      const result = await buyWeeklyRaffleTickets(requestId, quantity);
      setState(result);
      setServerOffset(Date.parse(result.server_time) - Date.now());
      buyRequest.current = null;
      if (result.purchase_week !== result.week_start) {
        setSuccess(`This purchase was already applied to the week starting ${result.purchase_week}; it was not charged again.`);
      } else {
        setSuccess(`${result.tickets_added.toLocaleString()} ticket${result.tickets_added === 1 ? '' : 's'} added for ${result.coins_spent.toLocaleString()} coins.`);
      }
      try {
        await economy.reload();
      } catch {
        setSuccess((message) => `${message} Your displayed wallet balance may take a moment to refresh.`);
      }
    } catch (e) {
      const message = playerErrorMessage(e, 'Could not buy raffle tickets.');
      if (!(e instanceof TypeError) && !/fetch|network|timeout|load failed|aborted/i.test(message)) {
        buyRequest.current = null;
      }
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  return <section className={`panel weekly-raffle-card${condensed ? ' is-condensed' : ''}`} data-testid="weekly-raffle">
    <header className="wr-card-header">
      <div>
        <div className="eyebrow">One free ticket every day</div>
        <h2>Weekly Raffle</h2>
        {condensed && <p className="wr-condensed-summary">
          Your tickets: {state?.my_tickets?.toLocaleString() ?? '—'} · Entries close in {drawIn || '—'}
        </p>}
      </div>
      <button type="button" className="btn secondary wr-collapse-toggle"
        aria-expanded={!condensed} aria-controls="weekly-raffle-content"
        aria-label={`${condensed ? 'Expand' : 'Collapse'} weekly raffle`}
        onClick={toggleCondensed} data-testid="button-weekly-raffle-toggle">
        {condensed ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}
        {condensed ? 'Expand' : 'Collapse'}
      </button>
    </header>
    <div id="weekly-raffle-content" className="wr-expanded-content" hidden={condensed}>
    <div className="wr-intro">
      <div>
        <p className="row-sub">Up to 12 different players can win a prize in each weekly drawing.</p>
      </div>
      <div className="wr-machine-column">
        <div className="wr-machine" role="img" aria-label="Glass gumball globe filled with red and yellow raffle tickets">
          <div className="wr-globe">
            <span className="wr-ticket wr-ticket-red">RAFFLE · 01</span>
            <span className="wr-ticket wr-ticket-gold">FREE ENTRY</span>
            <span className="wr-ticket wr-ticket-red wr-ticket-small">WEEKLY</span>
            <span className="wr-ticket wr-ticket-gold wr-ticket-small">LUCKY</span>
            <i className="wr-glint" />
          </div>
          <div className="wr-neck" />
          <div className="wr-base"><Ticket size={14} /> WEEKLY DRAW</div>
        </div>
        <div className="wr-public-total" aria-live="polite" data-testid="weekly-raffle-public-total">
          <span>ALL PLAYER TICKETS · THIS WEEK</span>
          <strong>{state?.total_tickets?.toLocaleString() ?? '—'}</strong>
          <small>Updated every 8 hours · {formatRefreshTime(state?.public_total_updated_at)}</small>
          <small>New tickets still count in the draw.</small>
        </div>
      </div>
    </div>

    <div className="wr-stats">
      <div><span>Your tickets</span><strong data-testid="weekly-raffle-my-tickets">{state?.my_tickets ?? '—'}</strong></div>
      <div><span>Free ticket today</span><strong>{state?.daily_claimed ? 'Claimed' : 'Available'}</strong></div>
      <div><span>Entries close in</span><strong>{drawIn || '—'}</strong></div>
    </div>
    <p className="wr-odds">
      One free ticket is available each day. Coin tickets cost {unitPrice} coins each with no weekly purchase limit; buy in batches of up to {batchLimit.toLocaleString()}. Tickets improve your chance, but each player can receive only one prize. If fewer players enter than there are available prizes, unused prizes are skipped.
      {animatedPrizeUnavailable && ' The animated-variant prize is also skipped until a public animated variant is available.'}
    </p>
    <p className="wr-paid-note">Entries close Monday at midnight Eastern; the server completes the drawing within an hour.</p>
    <button type="button" className="btn secondary wr-prize-list-toggle"
      aria-expanded={showPrizeList} aria-controls="weekly-raffle-prize-list"
      onClick={() => setShowPrizeList(open => !open)} data-testid="button-raffle-prize-list">
      <Gift size={16} />{showPrizeList ? 'Hide raffle prizes' : 'View raffle prizes'}
    </button>
    {showPrizeList && <div className="wr-prize-list" id="weekly-raffle-prize-list"
      role="region" aria-label="Weekly raffle prizes" data-testid="weekly-raffle-prize-list">
      {state?.prizes.map((prize, index) => <div className="wr-prize-item" key={prize.key}
        data-testid={`weekly-raffle-prize-${prize.key}`}>
        <span className="wr-prize-icon" aria-hidden="true">{index + 1}</span>
        <div>
          <strong>{prize.name}</strong>
          <p>{prize.description}</p>
          {prize.key === 'animated_variant' && !prize.available &&
            <small className="wr-prize-unavailable">Skipped until a public animated variant is available.</small>}
        </div>
      </div>)}
      <small>Every available prize goes to a different player. Free and coin-purchased tickets enter the same draw.</small>
    </div>}
    {state?.last_draw && <div className="wr-last-draw" data-testid="weekly-raffle-last-winner">
      <Trophy size={16} aria-hidden="true" />
      <div className="wr-last-draw-content">
        <strong>Last weekly drawing</strong>
        {state.last_draw.awards?.length ? <ul className="wr-winner-list">
          {state.last_draw.awards.map((award, index) => <li key={`${award.prize_key}-${index}`}>
            <span>{award.prize_name}{award.reward.name ? ` · ${award.reward.name}` : ''}</span>
            <b>{award.winner_username || 'A player'}</b>
          </li>)}
        </ul> : state.last_draw.has_winner
          ? <p>{state.last_draw.winner_username || 'A player'} won the custom-card voucher in an earlier drawing.</p>
          : <p>The previous drawing had no prize recipients.</p>}
      </div>
    </div>}

    {error && <div className="notice error" role="alert" data-testid="weekly-raffle-error">
      {error}
      {!state && <button className="icon-btn" aria-label="Retry raffle loading" onClick={() => void reload()}><RefreshCw size={14} /></button>}
    </div>}
    {success && <div className="notice success" role="status" aria-live="polite" data-testid="weekly-raffle-success">{success}</div>}

    <div className="wr-actions">
      <button className="btn" onClick={() => void claim()} disabled={!state || state.daily_claimed || busy} data-testid="button-raffle-claim">
        <Ticket size={16} />{busy ? 'Adding ticket…' : state?.daily_claimed ? 'Today’s ticket claimed' : 'Claim today’s free ticket'}
      </button>
      <div className="wr-buy-row">
        <label className="wr-quantity-label">
          <span>Tickets to buy</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={batchLimit}
            step={1}
            value={quantity}
            onChange={(event) => {
              setSuccess('');
              const next = Number(event.target.value);
              if (Number.isInteger(next) && next >= 1) setQuantity(Math.min(batchLimit, next));
            }}
            aria-label="Number of raffle tickets to buy"
            disabled={busy}
            data-testid="weekly-raffle-quantity"
          />
        </label>
        <button
          className="btn secondary"
          onClick={() => void buyTickets()}
          disabled={!state?.coin_purchase_enabled || busy || quantity > affordableQuantity || quantity < 1}
          title={!state?.coin_purchase_enabled ? 'Coin ticket purchases are not available yet.' : undefined}
          data-testid="button-raffle-buy"
        >
          <Coins size={16} />{busy ? 'Processing…' : `Buy ${quantity} ticket${quantity === 1 ? '' : 's'} · ${purchaseCost.toLocaleString()} coins`}
        </button>
      </div>
    </div>
    <p className="wr-paid-note">
      Wallet: {coinBalance.toLocaleString()} coins · {state?.coin_purchase_enabled ? 'No real-money checkout; purchases use in-game coins.' : 'Coin ticket purchases are currently unavailable.'}
    </p>
    </div>
  </section>;
}
