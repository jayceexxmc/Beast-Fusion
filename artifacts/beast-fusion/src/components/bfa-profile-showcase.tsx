import { useEffect, useMemo, useState } from 'react';
import { Check, Heart, Maximize2, Plus, Trash2 } from 'lucide-react';
import type { CardGradeRecord, CardRecord } from '@/lib/beast-db';
import { BfaGradeSeal, type BfaGradeCardSnapshot } from '@/components/bfa-grade-seal';
import { CardArtReportButton } from '@/components/card-art-report-button';
import type { BfaArtCrop } from '@/lib/bfa-art-crop';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import {
  loadBfaProfileShowcase,
  saveBfaProfileShowcase,
  type BfaProfileShowcaseEntry,
} from '@/lib/bfa-profile-showcase-db';
import './bfa-profile-showcase.css';

type Candidate = { copy: CardGradeRecord; card: CardRecord };

function displayCard(card: CardRecord): BfaGradeCardSnapshot {
  // Only shared artwork is eligible for public profile display. Do not leak
  // a player's private upload merely because the card has been graded.
  return {
    id: card.id,
    name: card.name,
    species: card.species,
    art_seed: card.art_seed,
    element: card.element,
    secondary_element: card.secondary_element,
    category: card.category,
    is_golden: card.is_golden,
    is_monochrome: card.is_monochrome,
    shared_image_path: card.shared_image_path,
    crop_x: card.crop_x,
    crop_y: card.crop_y,
  };
}

type ShowcaseEntry = {
  gradeCopyId: string;
  grade: number;
  card: BfaGradeCardSnapshot;
  crop?: BfaArtCrop | null;
};

function ProfileBfaPreview({ entry }: { entry: ShowcaseEntry }) {
  return <Dialog>
    <DialogTrigger asChild>
      <button
        type="button"
        className="profile-bfa-preview-trigger"
        aria-label={`View ${entry.card.name}, BFA grade ${entry.grade} out of 10 larger`}
        data-testid={`button-profile-bfa-preview-${entry.gradeCopyId}`}
      >
        <BfaGradeSeal card={entry.card} grade={entry.grade}
          cropOverride={entry.crop ?? undefined}
          testId={`img-profile-bfa-preview-${entry.gradeCopyId}`} />
        <span className="profile-bfa-preview-hint"><Maximize2 size={12} aria-hidden="true" /> Tap to view larger</span>
      </button>
    </DialogTrigger>
    <DialogContent className="profile-bfa-preview-dialog" data-testid={`dialog-profile-bfa-preview-${entry.gradeCopyId}`}>
      <DialogHeader className="profile-bfa-preview-header">
        <DialogTitle>{entry.card.name}</DialogTitle>
        <DialogDescription>
          BFA grade {entry.grade}/10 · {entry.card.element}{entry.card.secondary_element ? ` + ${entry.card.secondary_element}` : ''} element. Close this preview to return to the profile.
        </DialogDescription>
      </DialogHeader>
      <div className="profile-bfa-preview-large">
        <BfaGradeSeal card={entry.card} grade={entry.grade} large
          cropOverride={entry.crop ?? undefined}
          testId={`img-profile-bfa-preview-large-${entry.gradeCopyId}`} />
        <CardArtReportButton card={{
          id: entry.card.id ?? entry.gradeCopyId,
          name: entry.card.name,
          category: entry.card.category,
          rarity: entry.card.is_monochrome ? 'monochrome' : entry.card.is_golden ? 'golden' : undefined,
          element: entry.card.element,
          shared_image_path: entry.card.shared_image_path,
          image_path: entry.card.image_path,
          variant_id: entry.card.variant_id,
          standalone_variant_id: entry.card.standalone_variant_id,
          art_seed: entry.card.art_seed,
        }} testId={`button-report-profile-bfa-art-${entry.gradeCopyId}`} />
      </div>
    </DialogContent>
  </Dialog>;
}

function ShowcaseRail({ entries, editable, onRemove, busy }: {
  entries: ShowcaseEntry[];
  editable?: boolean;
  onRemove?: (gradeCopyId: string) => void;
  busy?: boolean;
}) {
  return <div className="profile-bfa-rail" role="list" aria-label="Featured BFA graded cards">
    {entries.map((entry, index) => <article className="profile-bfa-item" role="listitem" key={entry.gradeCopyId}
      data-testid={`profile-bfa-card-${index + 1}`}>
      <ProfileBfaPreview entry={entry} />
      <div className="profile-bfa-item-caption">
        <strong>{entry.card.name}</strong>
        <span>Grade {entry.grade}/10</span>
      </div>
      {editable && <button type="button" className="btn secondary profile-bfa-action"
        disabled={busy} onClick={() => onRemove?.(entry.gradeCopyId)}
        aria-label={`Remove ${entry.card.name} from profile showcase`}
        data-testid={`button-profile-bfa-remove-${entry.gradeCopyId}`}>
        <Trash2 size={14} />Remove
      </button>}
    </article>)}
  </div>;
}

export function OwnBfaProfileShowcase({ userId, cards }: { userId?: string; cards: CardRecord[] }) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const candidates = useMemo(() => cards.flatMap(card =>
    (card.graded_copies ?? [])
      .filter(copy => copy.grade_status === 'graded' && copy.grade !== null && !copy.in_trade && !copy.pending_regrade && Boolean(card.shared_image_path))
      .map(copy => ({ copy, card } satisfies Candidate)),
  ), [cards]);
  const candidateById = useMemo(() => new Map(candidates.map(candidate => [candidate.copy.id, candidate])), [candidates]);

  useEffect(() => {
    let active = true;
    setLoaded(false);
    setSelectedIds([]);
    setError('');
    if (!userId) return () => { active = false; };
    void loadBfaProfileShowcase()
      .then(state => { if (active) setSelectedIds(state.grade_copy_ids); })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'Your BFA showcase could not be loaded.'); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [userId]);

  const save = async (next: string[], id: string) => {
    setBusyId(id);
    setError('');
    try {
      const result = await saveBfaProfileShowcase(next);
      setSelectedIds(result.grade_copy_ids);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update your profile showcase.');
    } finally {
      setBusyId('');
    }
  };

  const toggle = (id: string) => {
    const next = selectedIds.includes(id)
      ? selectedIds.filter(selected => selected !== id)
      : [...selectedIds, id];
    void save(next, id);
  };

  const visibleEntries = selectedIds.flatMap(id => {
    const candidate = candidateById.get(id);
    if (!candidate || candidate.copy.grade === null) return [];
    return [{
      gradeCopyId: id,
      grade: candidate.copy.grade,
      card: displayCard(candidate.card),
    }];
  });
  const eligible = candidates.filter(candidate => !selectedIds.includes(candidate.copy.id));

  return <section className="panel profile-bfa-showcase" aria-labelledby="profile-bfa-showcase-heading">
    <div className="section-head">
      <div>
        <h2 id="profile-bfa-showcase-heading">BFA graded cards</h2>
        <p className="row-sub">Choose up to five graded cards with shared artwork to showcase on your profile.</p>
      </div>
      <button type="button" className="btn secondary" disabled={!loaded || candidates.length === 0}
        onClick={() => setEditing(value => !value)} data-testid="button-edit-profile-bfa">
        <Heart size={15} />{editing ? 'Done' : 'Choose cards'}
      </button>
    </div>
    <p className="profile-bfa-count">{selectedIds.length}/5 selected</p>
    {error && <p className="notice error" role="alert">{error}</p>}
    {!loaded ? <div className="loading-shimmer profile-bfa-loading" aria-label="Loading BFA showcase" />
      : visibleEntries.length ? <ShowcaseRail entries={visibleEntries} editable
        busy={Boolean(busyId)} onRemove={toggle} />
        : <p className="row-sub">No graded cards selected yet. Choose from your BFA graded cards below.</p>}
    {editing && <div className="profile-bfa-picker" data-testid="grid-profile-bfa-picker">
      {eligible.length ? eligible.map(({ copy, card }) => <article className="profile-bfa-picker-card" key={copy.id}>
        <BfaGradeSeal card={displayCard(card)} grade={copy.grade!} />
        <div className="profile-bfa-item-caption"><strong>{card.name}</strong><span>Grade {copy.grade}/10</span></div>
        <button type="button" className="btn secondary profile-bfa-action"
          disabled={Boolean(busyId) || selectedIds.length >= 5}
          onClick={() => toggle(copy.id)} data-testid={`button-profile-bfa-add-${copy.id}`}>
          {selectedIds.length >= 5 ? <Check size={14} /> : <Plus size={14} />}
          {selectedIds.length >= 5 ? 'Showcase full' : 'Add to profile'}
        </button>
      </article>) : <p className="row-sub">You need a completed, available BFA card with shared artwork to add one here.</p>}
    </div>}
  </section>;
}

export function PublicBfaProfileShowcase({ entries }: { entries?: BfaProfileShowcaseEntry[] | null }) {
  if (!entries?.length) return null;
  return <section className="panel profile-bfa-showcase" aria-labelledby="profile-bfa-showcase-heading">
    <div className="section-head">
      <div><h2 id="profile-bfa-showcase-heading">BFA graded cards</h2><p className="row-sub">Cards selected for this profile.</p></div>
      <span className="pill">{entries.length} featured</span>
    </div>
    <ShowcaseRail entries={entries.map(entry => ({
      gradeCopyId: entry.grade_copy_id,
      grade: entry.grade,
      card: entry.card,
      crop: entry.crop,
    }))} />
  </section>;
}
