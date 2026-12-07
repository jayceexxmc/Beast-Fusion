import { useEffect, useMemo, useState } from 'react';
import { Check, Heart, PawPrint, Plus, Trash2 } from 'lucide-react';
import { SpecimenCard, type SpecimenLike } from '@/components/specimen-card';
import { SHARED_ART_PREFIX, type CardRecord } from '@/lib/beast-db';
import {
  loadFakimalProfileShowcase,
  saveFakimalProfileShowcase,
} from '@/lib/fakimal-profile-showcase-db';
import type { ProfileFakimalShowcaseEntry } from '@workspace/api-client-react';
import './fakimal-profile-showcase.css';

type PublicCard = ProfileFakimalShowcaseEntry['card'];

function sharedPath(card: CardRecord) {
  const explicit = card.shared_image_path?.trim();
  if (explicit) return explicit;
  if (card.image_path?.startsWith(SHARED_ART_PREFIX)) {
    return card.image_path.slice(SHARED_ART_PREFIX.length).trim() || null;
  }
  return null;
}

function publicCard(card: CardRecord): PublicCard | null {
  const imagePath = sharedPath(card);
  if (!imagePath) return null;
  return {
    id: card.id,
    name: card.shared_name?.trim() || card.name,
    species: card.species ?? null,
    art_seed: card.art_seed ?? null,
    element: card.element,
    secondary_element: card.secondary_element ?? null,
    tertiary_element: card.tertiary_element ?? null,
    power: card.power,
    category: 'Fakimal',
    rarity: card.rarity ?? null,
    shared_image_path: imagePath,
    crop_x: card.crop_x,
    crop_y: card.crop_y,
    crop_zoom: card.crop_zoom ?? null,
    is_golden: Boolean(card.is_golden),
    is_monochrome: Boolean(card.is_monochrome),
    cosmetics: card.cosmetics ?? {},
  };
}

function FakimalCard({ card, action }: {
  card: PublicCard;
  action?: { label: string; busy: boolean; onClick: () => void; remove?: boolean; disabled?: boolean };
}) {
  return <article className="profile-fakimal-card">
    <SpecimenCard item={card as SpecimenLike} artFit="cover" effectQuality="grid"
      showFinishStamp showFinishStampLabel testId={`profile-fakimal-card-${card.id}`} />
    {action && <button type="button" className="btn secondary profile-fakimal-action"
      disabled={action.busy || action.disabled} onClick={action.onClick}
      aria-label={action.label} data-testid={`button-fakimal-showcase-${card.id}`}>
      {action.remove ? <Trash2 size={14} /> : action.disabled ? <Check size={14} /> : <Plus size={14} />}
      {action.label}
    </button>}
  </article>;
}

export function OwnFakimalProfileShowcase({ userId, cards }: { userId?: string; cards: CardRecord[] }) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const candidates = useMemo(() => cards.flatMap(card => {
    if (card.category !== 'Fakimal' || card.copies <= 0) return [];
    const display = publicCard(card);
    return display ? [{ record: card, display }] : [];
  }), [cards]);
  const byId = useMemo(() => new Map(candidates.map(candidate => [candidate.record.id, candidate])), [candidates]);

  useEffect(() => {
    let active = true;
    setLoaded(false);
    setSelectedIds([]);
    setError('');
    if (!userId) return () => { active = false; };
    void loadFakimalProfileShowcase()
      .then(state => { if (active) setSelectedIds(state.card_ids); })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'Your Fakimal showcase could not be loaded.'); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [userId]);

  const save = async (next: string[]) => {
    setBusy(true);
    setError('');
    try {
      const result = await saveFakimalProfileShowcase(next);
      setSelectedIds(result.card_ids);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update your Fakimal showcase.');
    } finally {
      setBusy(false);
    }
  };

  if (!userId) return null;
  const visibleCards = selectedIds.flatMap(id => {
    const candidate = byId.get(id);
    return candidate ? [candidate.display] : [];
  });
  const selected = new Set(selectedIds);
  const remaining = candidates.filter(candidate => !selected.has(candidate.record.id));

  return <section className="panel profile-fakimal-showcase" aria-labelledby="profile-fakimal-showcase-heading">
    <div className="section-head">
      <div>
        <h2 id="profile-fakimal-showcase-heading"><PawPrint size={18} aria-hidden="true" />Favorite Fakimals</h2>
        <p className="row-sub">Choose up to five owned Fakimals with shared artwork to feature on your profile.</p>
      </div>
      <button type="button" className="btn secondary" disabled={!loaded || candidates.length === 0}
        onClick={() => setEditing(value => !value)} data-testid="button-edit-profile-fakimals">
        <Heart size={15} />{editing ? 'Done' : 'Choose Fakimals'}
      </button>
    </div>
    <p className="profile-fakimal-count">{selectedIds.length}/5 featured</p>
    {error && <p className="notice error" role="alert">{error}</p>}
    {!loaded ? <div className="loading-shimmer profile-fakimal-loading" aria-label="Loading Fakimal showcase" />
      : visibleCards.length ? <div className="profile-fakimal-rail" role="list" aria-label="Favorite Fakimals">
        {visibleCards.map(card => <div role="listitem" key={card.id}>
          <FakimalCard card={card}
            action={{ label: 'Remove', busy, remove: true, onClick: () => void save(selectedIds.filter(id => id !== card.id)) }} />
        </div>)}
      </div> : <p className="row-sub">No Fakimals selected yet. Choose favorites to show here.</p>}
    {editing && <div className="profile-fakimal-picker" data-testid="grid-profile-fakimal-picker">
      {remaining.length ? remaining.map(candidate => <FakimalCard key={candidate.record.id} card={candidate.display} action={{
        label: selectedIds.length >= 5 ? 'Showcase full' : 'Add to profile',
        busy, disabled: selectedIds.length >= 5,
        onClick: () => void save([...selectedIds, candidate.record.id]),
      }} />) : <p className="row-sub">No other owned Fakimals with shared artwork are available to add.</p>}
    </div>}
  </section>;
}

export function PublicFakimalProfileShowcase({ entries }: { entries?: ProfileFakimalShowcaseEntry[] | null }) {
  if (!entries?.length) return null;
  return <section className="panel profile-fakimal-showcase" aria-labelledby="profile-fakimal-showcase-heading">
    <div className="section-head">
      <div><h2 id="profile-fakimal-showcase-heading"><PawPrint size={18} aria-hidden="true" />Favorite Fakimals</h2>
        <p className="row-sub">Fakimals selected for this profile.</p></div>
      <span className="pill">{entries.length} featured</span>
    </div>
    <div className="profile-fakimal-rail" role="list" aria-label="Favorite Fakimals">
      {entries.map(entry => <div role="listitem" key={entry.card.id}>
        <FakimalCard card={entry.card} />
      </div>)}
    </div>
  </section>;
}
