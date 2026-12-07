import { useEffect, type ReactNode } from 'react';
import { playFakimalJackpotFanfare } from '@/lib/fakimal-jackpot-audio';
import './treasure-reward-celebration.css';

const playedFanfareKeys = new Set<string>();
const FANFARE_STORAGE_PREFIX = 'beast-fusion:treasure-1of1-fanfare:';

function claimFanfareKey(treasureId: string): boolean {
  const key = `${FANFARE_STORAGE_PREFIX}${treasureId}`;
  if (playedFanfareKeys.has(key)) return false;
  try {
    if (window.localStorage.getItem(key)) {
      playedFanfareKeys.add(key);
      return false;
    }
    window.localStorage.setItem(key, 'played');
  } catch {
    // The in-memory guard still prevents duplicate playback if storage is unavailable.
  }
  playedFanfareKeys.add(key);
  return true;
}

export function TreasureRewardCelebration({
  treasureId,
  isOneOfOne,
  playFanfare = false,
  children,
}: {
  treasureId: string;
  isOneOfOne: boolean;
  playFanfare?: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!isOneOfOne || !playFanfare || !treasureId || !claimFanfareKey(treasureId)) return;
    return playFakimalJackpotFanfare();
  }, [isOneOfOne, playFanfare, treasureId]);

  if (!isOneOfOne) return <>{children}</>;
  return <div className="treasure-reward-celebration" data-treasure-celebration="one-of-one">
    <div className="treasure-reward-celebration__content">{children}</div>
  </div>;
}
