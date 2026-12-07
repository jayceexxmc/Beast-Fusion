import { useEffect, useState, type ReactNode } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { BookOpen, Star, Trash2 } from 'lucide-react';
import { Link } from 'wouter';
import { loadCards, type CardRecord } from '@/lib/beast-db';
import type { useProfileNotes } from '@/lib/profile-notes';
import './profile-field-notes.css';

type Notes = ReturnType<typeof useProfileNotes>;
type Notify = (text: string, tone?: 'error' | 'success') => void;
export function FavoriteButton({ card, notes, notify }: { card: CardRecord; notes: Notes; notify: Notify }) {
  const selected = notes.state?.favorite_ids.includes(card.id) ?? false;
  const full = !selected && (notes.state?.favorite_ids.length ?? 0) >= 20;
  return <button className="btn secondary" style={{ width: '100%', minHeight: 44, marginTop: 8 }} aria-pressed={selected}
    aria-label={`${selected ? 'Remove' : 'Add'} ${card.name} ${selected ? 'from' : 'to'} Favorite Field Notes`}
    disabled={!notes.state || notes.busy || full} data-testid={`favorite-${card.id}`}
    onClick={() => { void notes.toggle(card.id, !selected).catch(e => notify(playerErrorMessage(e, 'Could not update this favorite.'), 'error')); }}>
    <Star size={16} fill={selected ? 'currentColor' : 'none'} />{selected ? 'Remove favorite' : full ? 'Showcase full' : 'Favorite'}
  </button>;
}
export function ProfileFieldNotes({ userId, cards, notes, notify, renderCard }: {
  userId?: string; cards: CardRecord[]; notes: Notes; notify: Notify; renderCard: (card: CardRecord) => ReactNode;
}) {
  const [choosing, setChoosing] = useState(false);
  const [search, setSearch] = useState('');
  const [extra, setExtra] = useState<CardRecord[]>([]);
  const [cardError, setCardError] = useState('');
  const [retry, setRetry] = useState(0);
  const ids = notes.state?.favorite_ids ?? [];
  const missingKey = ids.filter(id => !cards.some(c => c.id === id)).join(',');
  useEffect(() => {
    let alive = true; setExtra([]); setCardError('');
    if (userId && missingKey) void loadCards(userId, missingKey.split(',')).then(c => { if (alive) setExtra(c); })
      .catch(e => { if (alive) setCardError(playerErrorMessage(e, 'Could not load these cards.')); });
    return () => { alive = false; };
  }, [userId, missingKey, retry, cards]);
  const favorites = ids.map(id => cards.find(c => c.id === id) ?? extra.find(c => c.id === id)).filter(Boolean) as CardRecord[];
  const filtered = cards.filter(c => c.name.toLowerCase().includes(search.toLowerCase()));
  return <section>
    <div className="section-head" style={{ flexWrap: 'wrap', gap: 10 }}><h2>Favorite Field Notes</h2><button className="btn secondary" onClick={() => setChoosing(v => !v)} data-testid="button-edit-favorites">{choosing ? 'Done' : 'Choose favorites'}</button></div>
    <p className="row-sub">{ids.length}/20 favorites · Showcase your rarest creatures and personal artwork, borders and stickers. Swipe or scroll horizontally to browse them all.</p>
    {cardError && <div className="notice error" role="alert">{cardError}<button className="btn secondary" onClick={() => setRetry(v => v + 1)}>Retry cards</button></div>}
    {!notes.state ? <p className="row-sub">Loading your favorites…</p> : favorites.length ? <div className="profile-favorites-rail" role="region" aria-label="Favorite creature cards. Swipe or scroll horizontally." tabIndex={0} data-testid="grid-profile-favorites">{favorites.map(card => <div className="profile-favorites-card" key={card.id}>{renderCard(card)}<FavoriteButton card={card} notes={notes} notify={notify} /></div>)}</div>
      : <p className="row-sub">{ids.length ? 'Loading favorite artwork…' : 'No favorites yet. Choose cards here or use Favorite in your Collection.'}</p>}
    {choosing && <div className="soft-panel" style={{ marginTop: 16 }}>
      <label>Search your collection<input className="input" value={search} onChange={e => setSearch(e.target.value)} placeholder="Find a creature…" data-testid="input-favorite-search" /></label>
      <div className="card-grid" style={{ marginTop: 16 }} data-testid="grid-favorite-picker">{filtered.slice(0, 48).map(card => <div key={card.id}>{renderCard(card)}<FavoriteButton card={card} notes={notes} notify={notify} /></div>)}</div>
      {!filtered.length && <p>No matching owned cards.</p>}
      {filtered.length > 48 && <p className="row-sub">Showing 48 cards. Search by name to find others, or favorite them from Collection.</p>}
    </div>}
  </section>;
}

export function ProfileVerseFavorites({ notes, notify }: { notes: Notes; notify: Notify }) {
  const favorites = notes.state?.favorite_verses ?? [];
  return <section className="profile-verse-showcase" aria-labelledby="heading-profile-verses">
    <div className="section-head">
      <h2 id="heading-profile-verses">Favorite Verses</h2>
      <Link className="btn secondary" href="/bible"><BookOpen size={15} />Bible Hub</Link>
    </div>
    {!notes.state ? <p className="row-sub">Loading your saved verses…</p> : favorites.length ? <div className="profile-verse-list" data-testid="list-profile-verses">
       {favorites.map(verse => <article className="profile-verse-item" key={`${verse.translation}:${verse.book_id}:${verse.chapter}:${verse.verse}`}>
        <div className="profile-verse-ref">{verse.book_name} {verse.chapter}:{verse.verse}</div>
        <blockquote>{verse.text}</blockquote>
        <div className="profile-verse-footer">
          <span>{verse.translation}</span>
          <button className="btn secondary profile-verse-remove" type="button" disabled={notes.busy}
            aria-label={`Remove ${verse.book_name} ${verse.chapter}:${verse.verse} from favorite verses`}
             data-testid={`remove-favorite-verse-${verse.translation.startsWith('New International') ? 'NIV' : 'WEB'}-${verse.book_id}-${verse.chapter}-${verse.verse}`}
             onClick={() => { void notes.toggleVerse({
               book_id: verse.book_id, chapter: verse.chapter, verse: verse.verse,
               translation: verse.translation.startsWith('New International') ? 'NIV' : 'WEB', enabled: false,
             })
              .catch(error => notify(playerErrorMessage(error, 'Could not update this verse.'), 'error')); }}>
            <Trash2 size={14} />Remove
          </button>
        </div>
      </article>)}
    </div> : <p className="row-sub">No saved verses yet. In the Bible Hub, tap the star beside a verse to add it to your profile.</p>}
  </section>;
}
