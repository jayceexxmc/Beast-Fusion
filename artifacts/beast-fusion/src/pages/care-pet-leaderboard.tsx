import { ArrowLeft, PawPrint, RefreshCw, Trophy } from 'lucide-react';
import { playerErrorMessage } from '@/lib/player-message';
import { useGetCarePetLeaderboard } from '@workspace/api-client-react';
import { Link } from 'wouter';
import './care.css';
import './care-pet-leaderboard.css';

function refreshedLabel(value: string | undefined) {
  if (!value) return 'Preparing daily snapshot';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Refresh time unavailable';
  return `Updated ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)}`;
}

export function CarePetLeaderboardPage() {
  const query = useGetCarePetLeaderboard();
  const { data, isLoading, isFetching, error } = query;

  return <main className="page-wrap care care-pet-leaderboard">
    <header className="care-pet-leaderboard-heading">
      <Link href="/minigames/care" className="icon-btn" aria-label="Back to Care Den"><ArrowLeft size={16} /></Link>
      <div className="care-pet-leaderboard-title">
        <div className="eyebrow">Care Den · global standings</div>
        <h1><Trophy size={26} aria-hidden="true" /> Top 100 pets</h1>
        <p>Pets are ranked by Care Den level, then XP. This board refreshes at most once every 24 hours and has no rewards.</p>
      </div>
      <button type="button" className="btn secondary care-pet-leaderboard-refresh" onClick={() => void query.refetch()} disabled={isFetching}>
        <RefreshCw size={15} className={isFetching ? 'care-refresh-spin' : undefined} />
        Refresh
      </button>
    </header>

    <section className="panel care-pet-leaderboard-panel" aria-labelledby="care-pet-leaderboard-list-title">
      <div className="care-pet-leaderboard-panel-head">
        <div>
          <div className="eyebrow">No prizes · just bragging rights</div>
          <h2 id="care-pet-leaderboard-list-title">Highest-level companions</h2>
        </div>
        <span className="care-pet-leaderboard-updated">{refreshedLabel(data?.refreshed_at)}</span>
      </div>

      {isLoading && <div className="care-pet-leaderboard-state" role="status">Loading the daily standings…</div>}
      {!isLoading && error && <div className="care-pet-leaderboard-state error" role="alert">
        <p>{playerErrorMessage(error, 'The leaderboard is temporarily unavailable.')}</p>
        <button type="button" className="btn secondary" onClick={() => void query.refetch()}>Try again</button>
      </div>}
      {!isLoading && !error && !data?.entries.length && <div className="care-pet-leaderboard-state">
        <PawPrint size={22} aria-hidden="true" />
        <p>No pets have earned Care Den progress yet.</p>
      </div>}
      {!!data?.entries.length && <ol className="care-pet-leaderboard-list">
        {data.entries.map((entry) => <li key={`${entry.rank}-${entry.username}-${entry.pet_name}`} className={`care-pet-leaderboard-row${entry.rank <= 3 ? ' podium' : ''}`}>
          <span className="care-pet-leaderboard-rank" aria-label={`Rank ${entry.rank}`}>{entry.rank}</span>
          <span className={`care-pet-leaderboard-mark ${entry.element.toLowerCase()}`} aria-hidden="true"><PawPrint size={17} /></span>
          <div className="care-pet-leaderboard-identity">
            <strong>{entry.pet_name}</strong>
            <span>{entry.species_name !== entry.pet_name ? `${entry.species_name} · ` : ''}
              <Link className="care-pet-leaderboard-owner" href={`/care-pets/${entry.profile_id}?player=${encodeURIComponent(entry.username)}`}>{entry.username}</Link>
            </span>
            <small>{entry.rarity ? `${entry.rarity[0].toUpperCase()}${entry.rarity.slice(1)} · ` : ''}{entry.element} · Power {entry.power}</small>
          </div>
          <div className="care-pet-leaderboard-level">
            <strong>Lv {entry.level}</strong>
            <span>{entry.xp.toLocaleString()} XP</span>
          </div>
        </li>)}
      </ol>}
    </section>
  </main>;
}
