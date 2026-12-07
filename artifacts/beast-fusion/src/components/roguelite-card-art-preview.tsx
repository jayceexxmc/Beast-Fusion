import { useEffect, useState } from 'react';
import { cardImageUrl } from '@/lib/beast-db';
import { rogueliteCardImagePath } from '@/lib/roguelite-card-art';
import { CardArtworkMedia } from '@/components/card-artwork-media';

export type RogueliteEditorCard = {
  id: string;
  name: string;
  rarity: string;
  power: number;
  elements: string[];
  complex_ability_id: string | null;
  image_path: string | null;
  category?: 'Animal' | 'Fusion' | 'Fakimal' | string;
  run_copies?: number;
  source_card_id?: string;
  copy_number?: number;
  copy_count?: number;
  is_golden?: boolean;
  is_monochrome?: boolean;
  fixed_power?: number;
  run_modifier?: { power?: number; ability_id?: string; rarity?: string; elements?: string[]; fixed_power?: number };
};

export function RogueCardArtPreview({ card }: { card: RogueliteEditorCard }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const artPath = rogueliteCardImagePath(card.image_path);
  useEffect(() => {
    let live = true;
    setUrl(null);
    setFailed(false);
    if (artPath) {
      void cardImageUrl(artPath)
        .then((next) => { if (live) setUrl(next); })
        .catch(() => { if (live) setFailed(true); });
    } else {
      setFailed(true);
    }
    return () => { live = false; };
  }, [card.image_path]);
  return <div className="complex-card-thumbnail" role="img" aria-label={`Artwork preview for ${card.name}`}>
    {url && !failed ? <CardArtworkMedia src={url} path={artPath} alt="" loading="lazy" onError={() => setFailed(true)} /> : <span>{failed ? 'Art unavailable' : 'Loading art'}</span>}
  </div>;
}
