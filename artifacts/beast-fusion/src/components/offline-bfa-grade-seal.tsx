import type { BfaGradeCardSnapshot } from './bfa-grade-seal';
import { ProceduralArt } from './card-traits';
import grade1Seal from '@/assets/bfa-grade-seals/grade-1.webp';
import grade2Seal from '@/assets/bfa-grade-seals/grade-2.webp';
import grade3Seal from '@/assets/bfa-grade-seals/grade-3.webp';
import grade4Seal from '@/assets/bfa-grade-seals/grade-4.webp';
import grade5Seal from '@/assets/bfa-grade-seals/grade-5.webp';
import grade6Seal from '@/assets/bfa-grade-seals/grade-6.webp';
import grade7Seal from '@/assets/bfa-grade-seals/grade-7.webp';
import grade8Seal from '@/assets/bfa-grade-seals/grade-8.webp';
import grade9Seal from '@/assets/bfa-grade-seals/grade-9.webp';
import grade10Seal from '@/assets/bfa-grade-seals/grade-10.webp';
import './bfa-grade-seal.css';

const GRADE_SEALS: Record<number, string> = {
  1: grade1Seal,
  2: grade2Seal,
  3: grade3Seal,
  4: grade4Seal,
  5: grade5Seal,
  6: grade6Seal,
  7: grade7Seal,
  8: grade8Seal,
  9: grade9Seal,
  10: grade10Seal,
};

export function OfflineBfaGradeSeal({
  card,
  grade,
  imageUrl,
  large = false,
}: {
  card: BfaGradeCardSnapshot;
  grade: number;
  imageUrl?: string | null;
  large?: boolean;
}) {
  const safeGrade = Number.isInteger(grade) && grade >= 1 && grade <= 10 ? grade : 1;
  const finish = card.is_monochrome ? 'monochrome' : card.is_golden ? 'golden' : undefined;
  const nameLength = Array.from(card.name.trim()).length;
  const nameFontSizeCqw = Math.min(6.5, 86 / Math.max(1, nameLength));
  const cropX = Number.isFinite(card.crop_x) ? card.crop_x! : 50;
  const cropY = Number.isFinite(card.crop_y) ? card.crop_y! : 50;
  return (
    <div
      className={`bfa-grade-seal${large ? ' bfa-grade-seal--large' : ''}${finish ? ` is-${finish}` : ''}`}
      style={{ backgroundImage: `url("${GRADE_SEALS[safeGrade]}")` }}
      role="img"
      aria-label={`${card.name}, BFA grade ${safeGrade} out of 10`}
      data-grade={safeGrade}
    >
      <div className="bfa-grade-seal-window" aria-hidden="true">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt=""
            style={{
              objectPosition: `${cropX}% ${cropY}%`,
              transform: 'scale(1)',
              transformOrigin: `${cropX}% ${cropY}%`,
            }}
          />
        ) : (
          <ProceduralArt
            species={card.species || card.name}
            seed={card.art_seed}
            element={card.element || 'earth'}
            secondary={card.secondary_element}
            label={card.name}
          />
        )}
      </div>
      <span className="bfa-grade-seal-name" title={card.name} style={{ fontSize: `clamp(4px, ${nameFontSizeCqw}cqw, 10px)` }}>
        {card.name}
      </span>
    </div>
  );
}
