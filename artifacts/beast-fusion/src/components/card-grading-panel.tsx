import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BadgeCheck, LoaderCircle, Maximize2, Sparkles } from 'lucide-react';
import type { CardRecord } from '@/lib/beast-db';
import { gradeOwnedCard } from '@/lib/card-grading-db';
import {
  canChangeCustomCardRarity,
  customCardGradingRarityLabel,
  customCardGradingRarityOptions,
  type CustomCardGradingRarity,
} from '@/lib/card-grading-rarity';
import { playerErrorMessage } from '@/lib/player-message';
import { BfaGradeSeal } from './bfa-grade-seal';
import { BfaGradeCropButton } from './bfa-grade-crop-editor';
import { SpecimenCard } from './specimen-card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import './card-grading-panel.css';

const GRADE_COST = 1_000;
const EXPEDITE_COST = 1_000;
const RARITY_ORDER: Record<string, number> = {
  common: 0,
  uncommon: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
  mythical: 5,
};

function cardFinishLabel(card: Pick<CardRecord, 'is_golden' | 'is_monochrome'>) {
  const finishes = [
    card.is_golden ? 'Golden' : '',
    card.is_monochrome ? 'Monochrome' : '',
  ].filter(Boolean);
  return finishes.length ? finishes.join(' · ') : 'Standard';
}

function cardFinishClass(card: Pick<CardRecord, 'is_golden' | 'is_monochrome'>) {
  if (card.is_golden && card.is_monochrome) return 'is-golden-monochrome';
  if (card.is_golden) return 'is-golden';
  if (card.is_monochrome) return 'is-monochrome';
  return 'is-standard';
}

function formatResultDue(value: string | null) {
  if (!value) return 'as soon as the 24-hour wait ends';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'as soon as the 24-hour wait ends' : date.toLocaleString();
}

export function CardGradingPanel({
  card,
  refresh,
  notify,
  compact = false,
}: {
  card: CardRecord;
  refresh: () => void;
  notify: (text: string, tone?: 'error' | 'success') => void;
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [expedite, setExpedite] = useState(false);
  const [rarityChoice, setRarityChoice] = useState<CustomCardGradingRarity | ''>('');
  const [rarityChangeConsumed, setRarityChangeConsumed] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; tone: 'error' | 'success' } | null>(null);
  const requestRef = useRef<{ key: string; id: string } | null>(null);
  const gradedCopies = card.graded_copies ?? [];
  const ungradedCopies = Math.max(0, card.copies - gradedCopies.length);
  const hasPending = gradedCopies.some(copy => copy.grade_status === 'pending');
  const finishLabel = cardFinishLabel(card);
  const canChangeRarity = !rarityChangeConsumed && canChangeCustomCardRarity(card, ungradedCopies);
  const currentRarity = card.rarity ?? 'common';

  useEffect(() => {
    setRarityChoice('');
    setRarityChangeConsumed(false);
  }, [card.id]);

  useEffect(() => {
    if (!hasPending) return;
    const timer = window.setInterval(refresh, 30_000);
    return () => window.clearInterval(timer);
  }, [hasPending, refresh]);

  const gradeCopy = async (regradeCopyId?: string) => {
    if (busy || (!regradeCopyId && ungradedCopies < 1)) return;
    const newRarity = (!regradeCopyId && canChangeRarity && rarityChoice) ? rarityChoice : undefined;
    if (regradeCopyId) {
      const cost = GRADE_COST + (expedite ? EXPEDITE_COST : 0);
      const timing = expedite ? 'The new result will be immediate.' : 'The current grade will remain visible until the new result is ready in 24 hours.';
      const warning = `Use this copy’s one and only regrade attempt for ${cost.toLocaleString()} coins? ${timing} You cannot regrade this copy again.`;
      if (!window.confirm(warning)) return;
    }
    if (newRarity) {
      const warning = `Change ${card.name} from ${customCardGradingRarityLabel(currentRarity)} to ${customCardGradingRarityLabel(newRarity)}? This one-time change is permanent and will be saved only if this grading request succeeds.`;
      if (!window.confirm(warning)) return;
    }

    const action = regradeCopyId ? `regrade:${regradeCopyId}` : 'initial';
    const requestKey = `bf:card-grade:${card.owner_id}:${card.id}:${action}`;
    let requestId = requestRef.current?.key === requestKey ? requestRef.current.id : null;
    if (!requestId) {
      try { requestId = localStorage.getItem(requestKey); } catch { /* Storage may be unavailable. */ }
    }
    requestId ??= crypto.randomUUID();
    requestRef.current = { key: requestKey, id: requestId };
    try { localStorage.setItem(requestKey, requestId); } catch { /* The in-memory request ID still protects a retry. */ }
    setFeedback(null);
    setBusy(true);
    try {
      const result = await gradeOwnedCard(card.id, requestId, { regradeCopyId, expedite, newRarity });
      requestRef.current = null;
      try { localStorage.removeItem(requestKey); } catch { /* The saved result is already confirmed by the server. */ }
      let message: string;
      if (result.status === 'pending') {
        const detail = result.regrade
          ? `The current grade stays in place until the new result is ready by ${formatResultDue(result.result_due_at)}.`
          : `Your result is expected by ${formatResultDue(result.result_due_at)}.`;
        message = `${result.already_applied ? 'Your request is still processing.' : `${card.name} was sent to BFA.`} ${detail}`;
      } else {
        const recovered = result.already_applied ? 'Your completed BFA result was recovered.' : `${card.name} received its BFA result.`;
        message = `${recovered} Grade ${result.grade}/10. ${result.coins_spent.toLocaleString()} coins were used.`;
      }
      if (result.rarity_changed && result.new_rarity) {
        setRarityChangeConsumed(true);
        message += ` The custom card's rarity is now ${customCardGradingRarityLabel(result.new_rarity)}; its one-time change has been used.`;
      }
      setFeedback({ text: message, tone: 'success' });
      notify(message, 'success');
      refresh();
    } catch (error) {
      const message = playerErrorMessage(error, 'Could not grade this card. Your request is safe to retry.');
      setFeedback({ text: message, tone: 'error' });
      notify(message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return <section className={`card-grading-panel${compact ? ' is-compact' : ''}`} aria-label={`BFA grading for ${card.name}`} data-testid={`panel-card-grading-${card.id}`}>
    <div className="card-grading-heading">
      <span className="card-grading-icon"><BadgeCheck size={19} /></span>
      <div>
        <h3>BFA card grading</h3>
        <p>Each copy receives a random condition grade from 1 to 10. Grade 1 is lowest; 10 is highest. Standard grading takes 24 hours. You can pay an extra 1,000 coins for an immediate result.</p>
      </div>
    </div>
    <div className="card-grading-preview" data-testid={`preview-card-for-grading-${card.id}`}>
      <div className="card-grading-preview-art">
        <SpecimenCard item={card} artFit="cover" effectQuality="grid" effectsEnabled={false}
          showMythicSweep={false} testId={`specimen-card-for-grading-${card.id}`} />
      </div>
      <div className="card-grading-preview-copy">
        <span>Selected for grading</span>
        <strong>{card.name}</strong>
        <small>{card.rarity ?? 'common'} · Power {card.power} · {cardFinishLabel(card)} finish</small>
      </div>
    </div>
    <div className={`card-grading-finish ${cardFinishClass(card)}`} aria-live="polite" data-testid={`card-grading-finish-${card.id}`}>
      <strong>Selected card finish</strong>
      <span>{finishLabel}{finishLabel === 'Standard' ? ' finish' : ''}</span>
    </div>
    {canChangeRarity && <label className="card-grading-rarity" htmlFor={`card-grading-rarity-${card.id}`}>
      <span>
        <strong>Change rarity before grading</strong>
        <small>This custom card can use this permanent change once. It is saved only when you submit it for grading.</small>
      </span>
      <select
        id={`card-grading-rarity-${card.id}`}
        className="select"
        value={rarityChoice}
        onChange={event => setRarityChoice(event.target.value as CustomCardGradingRarity | '')}
        disabled={busy}
        data-testid={`select-custom-card-rarity-${card.id}`}
      >
        <option value="">Keep {customCardGradingRarityLabel(currentRarity)}</option>
        {customCardGradingRarityOptions(currentRarity).map(rarity =>
          <option key={rarity} value={rarity}>{customCardGradingRarityLabel(rarity)}</option>)}
      </select>
    </label>}
    {card.is_custom_card && card.custom_rarity_change_used && <p className="card-grading-rarity-used">
      This custom card's one-time rarity change has already been used.
    </p>}
    {gradedCopies.length > 0
      ? <div className="card-grading-results" aria-label="Existing BFA grades">
          {gradedCopies.map(copy => {
            const pending = copy.grade_status === 'pending';
            return <div className="card-grade-entry" key={copy.id} data-testid={`badge-card-grade-${copy.id}`}>
              {copy.grade !== null && <BfaGradeSeal card={card} grade={copy.grade} testId={`card-grade-seal-${copy.id}`} />}
              <div className="card-grade-copy">
                <span className="card-grade-chip">
                  <BadgeCheck size={14} />
                  {pending
                    ? copy.pending_regrade && copy.grade !== null
                      ? `Grade ${copy.grade}/10 · regrade in progress`
                      : 'Awaiting BFA grade'
                    : `Grade ${copy.grade ?? '—'}/10`}
                  {copy.in_trade ? ' · In trade' : ''}
                </span>
                {pending && <span className="card-grading-due">Expected by {formatResultDue(copy.result_due_at)}</span>}
                {copy.grade !== null && <BfaGradeCropButton card={card} grade={copy.grade} />}
                {!pending && copy.pending_regrade === false && copy.regrade_count < 1 && !copy.in_trade && <button
                  type="button"
                  className="btn secondary card-regrade-button"
                  disabled={busy}
                  onClick={() => void gradeCopy(copy.id)}
                  data-testid={`button-regrade-card-${copy.id}`}
                >
                  {busy ? <LoaderCircle size={15} className="card-grading-spinner" /> : <Sparkles size={15} />}
                  Use one-time regrade · {(GRADE_COST + (expedite ? EXPEDITE_COST : 0)).toLocaleString()} coins
                </button>}
                {!pending && copy.regrade_count >= 1 && <span className="card-grading-due">One-time regrade used</span>}
              </div>
            </div>;
          })}
        </div>
      : <p className="card-grading-empty">No copies of this card have been graded yet.</p>}
    <label className="card-grading-expedite">
      <input type="checkbox" checked={expedite} onChange={event => setExpedite(event.target.checked)} disabled={busy} />
      <span><strong>Get the result immediately</strong><small>Expedite for an additional {EXPEDITE_COST.toLocaleString()} coins.</small></span>
    </label>
    <div className="card-grading-footer">
      <span>{ungradedCopies.toLocaleString()} ungraded {ungradedCopies === 1 ? 'copy' : 'copies'} available</span>
      {ungradedCopies > 0 && <button type="button" className="btn" onClick={() => void gradeCopy()} disabled={busy}
        data-testid={`button-grade-card-${card.id}`}>
        {busy ? <LoaderCircle size={16} className="card-grading-spinner" /> : <Sparkles size={16} />}
        {busy ? 'Sending to BFA…' : `Grade a copy · ${(GRADE_COST + (expedite ? EXPEDITE_COST : 0)).toLocaleString()} coins`}
      </button>}
    </div>
    {feedback && <p className={`card-grading-feedback is-${feedback.tone}`} role={feedback.tone === 'error' ? 'alert' : 'status'}>{feedback.text}</p>}
  </section>;
}

function GradedCollectionCopyPreview({ card, grade, copyId }: {
  card: CardRecord;
  grade: number;
  copyId: string;
}) {
  return <Dialog>
    <DialogTrigger asChild>
      <button
        type="button"
        className="card-grading-copy-preview-trigger"
        aria-label={`Enlarge ${card.name}, BFA grade ${grade} out of 10`}
        title="Tap to enlarge"
        data-testid={`button-enlarge-bfa-copy-${copyId}`}
      >
        <BfaGradeSeal card={card} grade={grade} testId={`bfa-graded-seal-${copyId}`} />
        <span className="card-grading-copy-preview-hint"><Maximize2 size={11} aria-hidden="true" /> Tap to enlarge</span>
      </button>
    </DialogTrigger>
    <DialogContent className="card-grading-copy-preview-dialog" data-testid={`dialog-bfa-graded-copy-${copyId}`}>
      <DialogHeader className="card-grading-copy-preview-header">
        <DialogTitle>{card.name}</DialogTitle>
        <DialogDescription>
          BFA grade {grade}/10 · {card.element}{card.secondary_element ? ` + ${card.secondary_element}` : ''} · Close to return to your collection.
        </DialogDescription>
      </DialogHeader>
      <div className="card-grading-copy-preview-large">
        <BfaGradeSeal card={card} grade={grade} large testId={`bfa-graded-seal-large-${copyId}`} />
      </div>
    </DialogContent>
  </Dialog>;
}

export function CardGradingHub({
  cards,
  refresh,
  notify,
}: {
  cards: CardRecord[];
  refresh: () => void;
  notify: (text: string, tone?: 'error' | 'success') => void;
}) {
  const [search, setSearch] = useState('');
  const [cardId, setCardId] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'newest' | 'power' | 'rarity'>('name');
  const [gradedSearch, setGradedSearch] = useState('');
  const [gradedSort, setGradedSort] = useState<'grade' | 'graded-newest' | 'name' | 'newest' | 'power' | 'rarity'>('grade');
  const [gradedPage, setGradedPage] = useState(0);
  const available = useMemo(() => cards.filter(card => {
    const graded = card.graded_copies ?? [];
    return card.copies > graded.length || graded.some(copy =>
      copy.grade_status === 'pending'
      || (copy.grade_status === 'graded' && copy.regrade_count < 1 && !copy.in_trade));
  })
    .sort((a, b) => {
      const byName = a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
      if (sortBy === 'newest') {
        const aTime = Date.parse(a.created_at);
        const bTime = Date.parse(b.created_at);
        return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0) || byName;
      }
      if (sortBy === 'power') return b.power - a.power || byName;
      if (sortBy === 'rarity') {
        const aRarity = RARITY_ORDER[a.rarity ?? 'common'] ?? -1;
        const bRarity = RARITY_ORDER[b.rarity ?? 'common'] ?? -1;
        return bRarity - aRarity || byName;
      }
      return byName;
    }), [cards, sortBy]);
  const filtered = available.filter(card => card.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const selected = filtered.find(card => card.id === cardId) ?? filtered[0];
  const gradedCards = useMemo(() => cards
    .filter(card => (card.graded_copies?.length ?? 0) > 0)
    .filter(card => `${card.name} ${card.rarity ?? 'common'} ${card.category}`.toLocaleLowerCase().includes(gradedSearch.trim().toLocaleLowerCase()))
    .sort((a, b) => {
      const byName = a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
      const gradeOf = (card: CardRecord) => Math.max(0, ...(card.graded_copies ?? []).map(copy => copy.grade ?? 0));
      const latestGradeOf = (card: CardRecord) => Math.max(0, ...(card.graded_copies ?? []).map(copy => Date.parse(copy.created_at) || 0));
      if (gradedSort === 'grade') return gradeOf(b) - gradeOf(a) || byName;
      if (gradedSort === 'graded-newest') return latestGradeOf(b) - latestGradeOf(a) || byName;
      if (gradedSort === 'newest') {
        const aTime = Date.parse(a.created_at);
        const bTime = Date.parse(b.created_at);
        return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0) || byName;
      }
      if (gradedSort === 'power') return b.power - a.power || byName;
      if (gradedSort === 'rarity') {
        const aRarity = RARITY_ORDER[a.rarity ?? 'common'] ?? -1;
        const bRarity = RARITY_ORDER[b.rarity ?? 'common'] ?? -1;
        return bRarity - aRarity || byName;
      }
      return byName;
    }), [cards, gradedSearch, gradedSort]);
  const gradedPageSize = 20;
  const gradedPageCount = Math.max(1, Math.ceil(gradedCards.length / gradedPageSize));
  const visibleGradedPage = Math.min(gradedPage, gradedPageCount - 1);
  const visibleGradedCards = gradedCards.slice(visibleGradedPage * gradedPageSize, (visibleGradedPage + 1) * gradedPageSize);

  return <section className="card-grading-hub" data-testid="panel-bfa-grading-hub">
    <div className="card-grading-hub-intro">
      <span className="eyebrow">Beast Fusion Appraisal</span>
      <h2>Grade a card</h2>
       <p>Send a copy to BFA for a random condition score from 1 to 10. It costs 1,000 coins and takes 24 hours, or 2,000 coins for an immediate result. A completed grade can be regraded once for the same price; an optional 1,000-coin expedite also applies. Grades appear when a copy is offered in the Trading Market.</p>
    </div>
     {available.length > 0 ? <>
       <div className="card-grading-picker">
         <strong className="card-grading-picker-title">Choose a card</strong>
         <div className="card-grading-picker-tools">
           <label className="card-grading-select">
             <span>Search</span>
              <input className="input" type="search" value={search} onChange={event => setSearch(event.target.value)}
                placeholder="Search your collection" aria-label="Search cards to grade" data-testid="input-card-grading-search" />
           </label>
           <label className="card-grading-sort">
             <span>Sort by</span>
             <select className="select" value={sortBy} onChange={event => setSortBy(event.target.value as typeof sortBy)} aria-label="Sort cards to grade" data-testid="select-card-grading-sort">
               <option value="name">Name (A–Z)</option>
               <option value="newest">Newest</option>
               <option value="power">Power (high to low)</option>
               <option value="rarity">Rarity (high to low)</option>
             </select>
           </label>
         </div>
          {filtered.length ? <select className="select card-grading-card-select" value={selected?.id ?? ''} onChange={event => setCardId(event.target.value)}
            aria-label="Choose a card to grade" data-testid="select-card-to-grade">
            {filtered.map(card => <option key={card.id} value={card.id}>
                {card.name} · {card.rarity ?? 'common'} · {cardFinishLabel(card)} · {card.copies - (card.graded_copies?.length ?? 0)} ungraded
               {(card.graded_copies ?? []).some(copy => copy.grade_status === 'graded' && copy.regrade_count < 1 && !copy.in_trade)
                 ? ' · regrade available' : ''}
            </option>)}
          </select> : <p className="card-grading-empty">No gradeable cards match that search.</p>}
       </div>
      {selected && <CardGradingPanel card={selected} refresh={refresh} notify={notify} />}
    </> : <div className="notice" role="status">{cards.length ? 'Every card copy has been graded and its one-time regrade has been used.' : 'Add cards to your collection before sending one to BFA for grading.'}</div>}
     {gradedCards.length > 0 && <section className="card-grading-graded" aria-labelledby="heading-bfa-graded-cards" data-testid="section-bfa-graded-cards">
       <div className="card-grading-graded-heading">
         <div><span className="eyebrow">Your collection</span><h3 id="heading-bfa-graded-cards">Already graded</h3></div>
         <span className="card-grading-graded-count">{gradedCards.length} {gradedCards.length === 1 ? 'card' : 'cards'}</span>
       </div>
       <div className="card-grading-graded-tools">
         <label><span>Search graded cards</span>
           <input className="input" type="search" value={gradedSearch}
             onChange={event => { setGradedSearch(event.target.value); setGradedPage(0); }}
             placeholder="Name, rarity, or type" aria-label="Search already graded cards" data-testid="input-bfa-graded-search" />
         </label>
         <label><span>Sort graded cards</span>
           <select className="select" value={gradedSort} onChange={event => { setGradedSort(event.target.value as typeof gradedSort); setGradedPage(0); }}
             aria-label="Sort already graded cards" data-testid="select-bfa-graded-sort">
             <option value="grade">Highest grade</option><option value="graded-newest">Recently graded</option>
             <option value="name">Name (A–Z)</option><option value="newest">Newest acquired</option>
             <option value="power">Power (high to low)</option><option value="rarity">Rarity (high to low)</option>
           </select>
         </label>
       </div>
       {visibleGradedCards.length ? <div className="card-grading-graded-grid" data-testid="grid-bfa-graded-cards">
         {visibleGradedCards.map(card => {
           const copies = card.graded_copies ?? [];
           return <article className="card-grading-graded-card" key={card.id} data-testid={`card-bfa-graded-${card.id}`}>
             <div className="card-grading-graded-copies" aria-label={`${copies.length} graded copies`}>
               {copies.map((copy, index) => <div className="card-grading-graded-copy-item" key={copy.id}
                 data-testid={`card-bfa-graded-copy-${copy.id}`}>
                 <div className="card-grading-graded-copy-art">
                   {copy.grade !== null
                      ? <GradedCollectionCopyPreview card={card} grade={copy.grade} copyId={copy.id} />
                     : <SpecimenCard item={card} status="Grading" artFit="cover" effectQuality="grid" effectsEnabled={false}
                       showMythicSweep={false} testId={`specimen-bfa-graded-copy-${copy.id}`} />}
                 </div>
                 <span className="card-grading-copy-status" data-testid={`text-bfa-graded-copy-${copy.id}`}>
                   Copy {index + 1} · {copy.grade_status === 'pending' && copy.grade === null ? 'Grading' : `Grade ${copy.grade ?? '—'}/10`}
                 </span>
                 {(copy.pending_regrade || copy.in_trade) && <small className="card-grading-copy-detail">
                   {[copy.pending_regrade ? 'Regrade pending' : '', copy.in_trade ? 'In trade' : ''].filter(Boolean).join(' · ')}
                 </small>}
               </div>)}
             </div>
             <div className="card-grading-graded-copy">
               <strong>{card.name}</strong>
               <span>{card.rarity ?? 'common'} · {cardFinishLabel(card)}</span>
             </div>
           </article>;
         })}
       </div> : <p className="card-grading-empty">No graded cards match that search.</p>}
       {gradedCards.length > gradedPageSize && <nav className="card-grading-graded-pages" aria-label="Graded card pages">
         <button type="button" className="btn secondary" disabled={visibleGradedPage === 0}
           onClick={() => setGradedPage(visibleGradedPage - 1)} data-testid="button-bfa-graded-previous"><ArrowLeft size={15} />Previous</button>
         <span data-testid="text-bfa-graded-page">Page {visibleGradedPage + 1} of {gradedPageCount} · {visibleGradedPage * gradedPageSize + 1}–{Math.min(gradedCards.length, (visibleGradedPage + 1) * gradedPageSize)} of {gradedCards.length}</span>
         <button type="button" className="btn secondary" disabled={visibleGradedPage >= gradedPageCount - 1}
           onClick={() => setGradedPage(visibleGradedPage + 1)} data-testid="button-bfa-graded-next">Next<ArrowRight size={15} /></button>
       </nav>}
     </section>}
  </section>;
}
