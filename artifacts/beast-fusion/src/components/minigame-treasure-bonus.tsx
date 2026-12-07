import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { Gift, RefreshCw } from 'lucide-react';
import { playerErrorMessage } from '@/lib/player-message';
import {
  collectMinigameTreasureBonus,
  type MinigameTreasure,
  type MinigameTreasureDrop,
  type MinigameTreasureGame,
} from '@/lib/completion-bonus';
import { treasureImageUrl } from '@/lib/treasures-db';
import { TreasureRewardCelebration } from '@/components/treasure-reward-celebration';
import './completion-bonus.css';

const rarityNames: Record<string, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
  mythical: 'Mythical',
  one_of_one: '1/1',
};

const raidTreasureGames = new Set<MinigameTreasureGame>(['weekly_raid', 'room_raid', 'solo_raid']);

function TreasureReward({ treasure, oneOfOne = false, isRaidTreasure = false, newlyAwarded = false }: {
  treasure: MinigameTreasure;
  oneOfOne?: boolean;
  isRaidTreasure?: boolean;
  newlyAwarded?: boolean;
}) {
  const isUnique = oneOfOne || treasure.is_one_of_one || treasure.rarity === 'one_of_one';
  return <TreasureRewardCelebration treasureId={treasure.id} isOneOfOne={isUnique} playFanfare={newlyAwarded}>
    <div className="soft-panel completion-bonus-panel" role="status" aria-live="polite" data-testid={isUnique ? 'panel-minigame-one-of-one-treasure' : 'panel-minigame-treasure'}>
      <div className="completion-bonus-art" style={{ width: 68, height: 68, borderRadius: 12, overflow: 'hidden' }}>
        <img
          src={treasureImageUrl(treasure.image_path)}
          alt={`${treasure.name} artwork`}
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      </div>
      <div className="row-main completion-bonus-copy">
        <div className="eyebrow"><Gift size={13} /> {isUnique
          ? 'Unique 1/1 treasure · 1 in 1,000 completions'
          : `${isRaidTreasure ? 'Raid' : 'Minigame'} treasure · 5% chance`}</div>
        <strong data-testid={isUnique ? 'text-minigame-one-of-one-name' : 'text-minigame-treasure-name'}>{treasure.name}</strong>
        <div className="row-sub">{rarityNames[treasure.rarity] ?? treasure.rarity} treasure added to your collection</div>
      </div>
      <Link className="btn secondary" href="/collection">View collection</Link>
    </div>
  </TreasureRewardCelebration>;
}

export function MinigameTreasureBonus({
  game,
  id,
  refresh,
}: {
  game: MinigameTreasureGame;
  id: string;
  refresh?: () => void;
}) {
  const isRaidTreasure = raidTreasureGames.has(game);
  const [drop, setDrop] = useState<MinigameTreasureDrop | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  const load = useCallback(async () => {
    const request = ++generation.current;
    setBusy(true);
    setError('');
    try {
      const drops = await collectMinigameTreasureBonus(game, id);
      if (request !== generation.current) return;
      const current = drops[0] ?? null;
      setDrop(current);
      if (current?.newly_awarded || current?.newly_awarded_one_of_one) {
        if (refreshRef.current) refreshRef.current();
        else window.dispatchEvent(new Event('beast:completion-card'));
      }
    } catch (cause) {
      if (request === generation.current) setError(playerErrorMessage(cause, 'The bonus treasure could not be checked.'));
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }, [game, id]);

  useEffect(() => {
    setDrop(null);
    void load();
    return () => { ++generation.current; };
  }, [load]);

  if (busy) return <p className="row-sub" role="status">Checking bonus treasure…</p>;
  if (error) return <div className="notice error" role="alert">
    {error} <button className="text-link eco-linkbtn" onClick={() => void load()}>Retry treasure</button>
  </div>;
  if (!drop) return null;

  const rewards = [
    drop.treasure_status === 'awarded' && drop.treasure
      ? <TreasureReward key="treasure" treasure={drop.treasure} isRaidTreasure={isRaidTreasure} newlyAwarded={drop.newly_awarded} />
      : null,
    drop.one_of_one_status === 'awarded' && drop.one_of_one_treasure
      ? <TreasureReward key="one-of-one" treasure={drop.one_of_one_treasure} oneOfOne newlyAwarded={drop.newly_awarded_one_of_one} />
      : null,
  ].filter(Boolean);
  const hasPending = drop.treasure_status === 'pending' || drop.one_of_one_status === 'pending';
  if (!rewards.length && !hasPending) {
    return <p className="row-sub" data-testid="text-minigame-treasure-miss">
      {isRaidTreasure
        ? 'No bonus treasure this raid · 5% chance.'
        : 'No bonus treasure this game · 5% chance, plus a separate 1-in-1,000 chance for a unique treasure.'}
    </p>;
  }

  return <>
    {rewards}
    {hasPending && <div className="notice" role="status" data-testid="status-minigame-treasure-pending">
      A treasure reward is saved and will be delivered when an eligible treasure is available.
      <button className="text-link eco-linkbtn" onClick={() => void load()}><RefreshCw size={13} /> Retry delivery</button>
    </div>}
  </>;
}
