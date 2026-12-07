import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Link } from 'wouter';
import { Gift, RefreshCw, X } from 'lucide-react';
import { RewardCardPreview } from '@/components/reward-card-preview';
import { SpecimenCard } from '@/components/specimen-card';
import { claimWinCardRewards, type WinCardReward, type WinRewardGame } from '@/lib/minigame-win-card-rewards';
import './minigame-win-card-reward.css';

const GAME_NAME: Record<WinRewardGame, string> = { beastdoku: 'Beastdoku', chess: 'Chess', checkers: 'Checkers' };
const labelRarity = (rarity: string) => rarity === 'mythical' ? 'Mythic' : rarity.charAt(0).toUpperCase() + rarity.slice(1);

export function MinigameWinCardReward({ game, sourceId }: { game: WinRewardGame; sourceId: string }) {
  return <WinCardRewards game={game} sourceId={sourceId} openOnAward />;
}

export function PendingMinigameWinCardRewards() {
  return <WinCardRewards />;
}

function WinCardRewards({ game, sourceId, openOnAward = false }: { game?: WinRewardGame; sourceId?: string; openOnAward?: boolean }) {
  const [items, setItems] = useState<WinCardReward[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [popupReward, setPopupReward] = useState<WinCardReward | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setItems(await claimWinCardRewards(game, sourceId)); }
    catch (e) { setError(playerErrorMessage(e, 'Win milestone rewards could not be checked.')); }
    finally { setLoading(false); }
  }, [game, sourceId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!openOnAward || loading || popupReward || !game || !sourceId) return;
    const awarded = items.find((item) => item.status === 'awarded' && item.reward);
    if (!awarded) return;
    const key = `bf:minigame-win-card:${game}:${sourceId}:${awarded.win_count}`;
    try { if (window.localStorage.getItem(key) === 'seen') return; } catch {}
    setPopupReward(awarded);
  }, [game, items, loading, openOnAward, popupReward, sourceId]);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (popupReward && dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, [popupReward]);

  const dismissPopup = () => {
    if (popupReward && game && sourceId) {
      try { window.localStorage.setItem(`bf:minigame-win-card:${game}:${sourceId}:${popupReward.win_count}`, 'seen'); } catch {}
    }
    setPopupReward(null);
  };

  if (loading) return <p className="row-sub" role="status">Checking 5-win card rewards…</p>;
  if (error) return <div className="notice error" role="alert" data-testid="error-minigame-win-card">{error}
    <button className="text-link eco-linkbtn" onClick={() => void load()}><RefreshCw size={13} /> Retry</button>
  </div>;
  if (!items.length) return null;

  return <>
    <div className="mg-win-card-rewards" data-testid="panel-minigame-win-card-rewards">
    {items.map((item) => {
      const reward = item.reward;
      const card = reward?.card;
      const title = `${GAME_NAME[item.game]} · ${item.win_count} wins`;
      if (item.status === 'pending') return <div className="notice" role="status" key={`${item.game}-${item.win_count}`} data-testid="status-minigame-win-card-pending">
        <strong>{title}: {labelRarity(item.reward_type)} reward waiting.</strong> {item.message ?? 'It will be delivered when an eligible card is available.'}
        <button className="text-link eco-linkbtn" onClick={() => void load()}><RefreshCw size={13} /> Retry</button>
      </div>;
      return <section className="soft-panel" role="status" key={`${item.game}-${item.win_count}`} data-testid="status-minigame-win-card-awarded">
        <div className="eyebrow"><Gift size={13} /> Five-win milestone · {title}</div>
        {card ? <RewardCardPreview item={card} className="reward-card-preview-trigger--stacked mg-win-card-preview"
          testId={`button-win-card-preview-${item.game}-${item.win_count}`}>
          <SpecimenCard
            item={card}
            status={reward?.kind === 'variant'
              ? `Variant · ${reward.variant?.label ?? card.variant_label ?? 'Exclusive'}`
              : 'Added to your collection'}
            showFinishStamp
            testId={`card-win-card-preview-${item.game}-${item.win_count}`}
          />
        </RewardCardPreview> : <div className="row-sub">{reward?.kind === 'variant_token' ? 'A Variant Token was added to your inventory because no unowned eligible variant was available.' : `${labelRarity(item.reward_type)} reward added.`}</div>}
        <Link className="btn secondary" href="/collection">View collection</Link>
      </section>;
    })}
    </div>
    {openOnAward && popupReward && <dialog ref={dialogRef} className="mg-win-reward-dialog" aria-labelledby="mg-win-reward-title"
      onCancel={(event) => { event.preventDefault(); dismissPopup(); }} data-testid="dialog-minigame-win-card">
      <div className="mg-win-reward-dialog-panel">
        <button type="button" className="icon-btn mg-win-reward-close" onClick={dismissPopup} aria-label="Close reward">
          <X size={18} />
        </button>
        <div className="eyebrow"><Gift size={14} /> Five-win milestone</div>
        <h2 id="mg-win-reward-title">{popupReward.reward?.card ? 'You earned a card!' : 'Milestone reward earned!'}</h2>
        {popupReward.reward?.card ? <RewardCardPreview item={popupReward.reward.card} className="reward-card-preview-trigger--stacked mg-win-card-preview"
          testId={`button-win-card-popup-${game}-${popupReward.win_count}`}>
          <SpecimenCard
            item={popupReward.reward.card}
            status={popupReward.reward.kind === 'variant'
              ? `Variant · ${popupReward.reward.variant?.label ?? popupReward.reward.card.variant_label ?? 'Exclusive'}`
              : 'Added to your collection'}
            showFinishStamp
            testId={`card-win-card-popup-${game}-${popupReward.win_count}`}
          />
        </RewardCardPreview> : <p className="row-sub">Your milestone reward is saved in your collection.</p>}
        <div className="mg-win-reward-dialog-actions">
          <Link className="btn secondary" href="/collection" onClick={dismissPopup}>View collection</Link>
          <button type="button" className="btn" onClick={dismissPopup}>Continue</button>
        </div>
      </div>
    </dialog>}
  </>;
}
