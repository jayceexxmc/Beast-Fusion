import { useMemo } from 'react';
import { CardArtworkMedia } from '@/components/card-artwork-media';
import { TreasureRewardCelebration } from '@/components/treasure-reward-celebration';
import { requireDb } from '@/lib/beast-db';
import './roguelite-treasure-reward.css';

export type RogueliteTreasureRewardData = {
  id: string;
  name: string;
  rarity: string;
  image_path: string;
};

export function RogueliteTreasureReward({
  reward,
  testId,
  compact = false,
}: {
  reward: RogueliteTreasureRewardData;
  testId: string;
  compact?: boolean;
}) {
  const imageUrl = useMemo(() => requireDb().storage.from('care-treasures').getPublicUrl(reward.image_path).data.publicUrl, [reward.image_path]);
  const rarity = reward.rarity.replaceAll('_', ' ');
  const isOneOfOne = reward.rarity === 'one_of_one' || reward.rarity === '1/1';
  return <TreasureRewardCelebration treasureId={reward.id} isOneOfOne={isOneOfOne && !compact} playFanfare={!compact}>
    <div className={`rogue-treasure-reward${compact ? ' is-compact' : ''}`} data-testid={testId}>
      <CardArtworkMedia className="rogue-treasure-reward-art" src={imageUrl} path={reward.image_path} alt="" aria-hidden="true" loading="lazy" />
      <span className="rogue-treasure-reward-copy">
        <small>Treasure · {rarity}</small>
        <strong>{reward.name}</strong>
        {!compact && <em>Added to your treasure collection</em>}
      </span>
    </div>
  </TreasureRewardCelebration>;
}
