import { useEffect, useState } from 'react';
import { ProceduralArt } from '@/components/card-traits';
import { cardDisplayArtPath, cardImageUrl, type CardRecord } from '@/lib/beast-db';
import { useBfaArtCrop, type BfaArtCrop } from '@/lib/bfa-art-crop';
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

export type BfaGradeCardSnapshot = {
  id?: string;
  name: string;
  species?: string | null;
  art_seed?: number | null;
  element?: string | null;
  secondary_element?: string | null;
  crop_x?: number | null;
  crop_y?: number | null;
  image_path?: string | null;
  shared_image_path?: string | null;
  discovery_private_image_path?: string | null;
  variant_id?: string | null;
  standalone_variant_id?: string | null;
  category?: string | null;
  is_golden?: boolean | null;
  is_monochrome?: boolean | null;
};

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

export function BfaGradeSeal({ card, grade, testId, imageUrl, onImageError, large = false, cropOverride }: {
  card: BfaGradeCardSnapshot;
  grade: number;
  testId?: string;
  imageUrl?: string | null;
  onImageError?: () => void;
  large?: boolean;
  cropOverride?: BfaArtCrop;
}) {
  const { crop: savedCrop } = useBfaArtCrop(card.id);
  const crop = cropOverride ?? savedCrop ?? { x: card.crop_x ?? 50, y: card.crop_y ?? 50, zoom: 1 };
  const [artUrl, setArtUrl] = useState<string | null>(null);
  const artPath = cardDisplayArtPath(card as CardRecord);
  const safeGrade = Number.isInteger(grade) && grade >= 1 && grade <= 10 ? grade : 1;
  const finish = card.is_monochrome ? 'monochrome' : card.is_golden ? 'golden' : undefined;
  const nameLength = Array.from(card.name.trim()).length;
  const nameFontSizeCqw = Math.min(6.5, 86 / Math.max(1, nameLength));

  useEffect(() => {
    let active = true;
    setArtUrl(null);
    if (imageUrl !== undefined) {
      setArtUrl(imageUrl);
    } else if (artPath) {
      void cardImageUrl(artPath)
        .then(url => { if (active) setArtUrl(url); })
        .catch(() => { if (active) setArtUrl(null); });
    }
    return () => { active = false; };
  }, [artPath, imageUrl]);

  return <div
    className={`bfa-grade-seal${large ? ' bfa-grade-seal--large' : ''}${finish ? ` is-${finish}` : ''}`}
    style={{ backgroundImage: `url("${GRADE_SEALS[safeGrade]}")` }}
    role="img"
    aria-label={`${card.name}, BFA grade ${safeGrade} out of 10`}
    data-grade={safeGrade}
    data-finish={finish}
    data-testid={testId ?? `bfa-grade-seal-${card.id ?? 'snapshot'}-${safeGrade}`}
  >
    <div className="bfa-grade-seal-window" aria-hidden="true">
      {artUrl
        ? <img src={artUrl} alt="" onError={onImageError} style={{
            objectPosition: `${crop.x}% ${crop.y}%`,
            transform: `scale(${crop.zoom})`,
            transformOrigin: `${crop.x}% ${crop.y}%`,
          }} />
        : <ProceduralArt
            species={card.species || card.name}
            seed={card.art_seed}
            element={card.element || 'earth'}
            secondary={card.secondary_element}
            label={card.name}
          />}
    </div>
    <span
      className="bfa-grade-seal-name"
      title={card.name}
      style={{ fontSize: `clamp(4px, ${nameFontSizeCqw}cqw, 10px)` }}
    >{card.name}</span>
  </div>;
}
