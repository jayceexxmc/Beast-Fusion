import { createPortal } from 'react-dom';
import { SpecimenCard, type SpecimenLike } from '@/components/specimen-card';
import { RewardCardPreview } from '@/components/reward-card-preview';
import './card-finish-reward-notice.css';

export type CardFinishReward = {
  cardId: string;
  finish: 'golden' | 'monochrome';
  name: string;
  copies: number;
  card?: SpecimenLike;
};

const CONFETTI_COLORS = ['#f2c94c', '#fff2b2', '#d9dde2', '#a7c7b9', '#f6f0d9'];

export function CardFinishRewardNotice({
  awards,
  onClose,
}: {
  awards: CardFinishReward[];
  onClose: () => void;
}) {
  if (!awards.length || typeof document === 'undefined') return null;

  const finishes = new Set(awards.map((award) => award.finish));
  const title = finishes.size === 1
    ? `${finishes.has('golden') ? 'Golden' : 'Monochrome'} card earned!`
    : 'Rare card finishes earned!';

  return createPortal(
    <aside className="card-finish-reward-notice" role="status" aria-live="polite" data-testid="card-finish-reward-notice">
      <div className="card-finish-reward-confetti" aria-hidden="true">
        {Array.from({ length: 24 }, (_, index) => (
          <i
            key={index}
            style={{
              left: `${(index * 37 + 5) % 100}%`,
              animationDelay: `${-((index * 13) % 17) / 10}s`,
              animationDuration: `${1.7 + (index % 6) * 0.19}s`,
              backgroundColor: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
            }}
          />
        ))}
      </div>
      <div className="card-finish-reward-content">
        <strong>{title}</strong>
        <ul>
          {awards.map((award, index) => (
            <li key={`${award.finish}-${award.cardId}-${index}`} className={award.card ? 'has-card-preview' : undefined}>
              {award.card ? <>
                <div className="card-finish-reward-preview" data-testid={`card-finish-reward-preview-${award.cardId}`}>
                  {award.card.category === 'Fakimal' && (award.card.is_golden || award.card.is_monochrome)
                    ? <RewardCardPreview item={award.card} showFinishStamp showHint={false}
                        className="card-finish-reward-preview-trigger"
                        testId={`button-fakimal-finish-preview-${award.cardId}`}>
                        <SpecimenCard item={award.card} showFinishStamp eagerArtwork
                          testId={`card-finish-reward-art-${award.cardId}`} />
                      </RewardCardPreview>
                    : <SpecimenCard
                        item={award.card}
                        eagerArtwork
                        testId={`card-finish-reward-art-${award.cardId}`}
                      />}
                </div>
                <div className="card-finish-reward-card-copy">
                  <b>{award.finish === 'golden' ? 'Golden' : 'Monochrome'} · {award.name}</b>
                  <span>Added to your collection and any active Rogue Run</span>
                  {award.copies > 1 && <span>{award.copies} copies</span>}
                </div>
              </> : <>
                {award.finish === 'golden' ? 'Golden' : 'Monochrome'} · {award.name}
                {award.copies > 1 ? ` ×${award.copies}` : ''}
              </>}
            </li>
          ))}
        </ul>
        <button type="button" onClick={onClose} aria-label="Dismiss card reward notification">Dismiss</button>
      </div>
    </aside>,
    document.body,
  );
}
