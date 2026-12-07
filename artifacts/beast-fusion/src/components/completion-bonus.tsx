import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Link } from 'wouter';
import { Gift, RefreshCw } from 'lucide-react';
import { collectCompletionBonus, type CompletionDrop, type CompletionSource } from '@/lib/completion-bonus';
import { cardDisplayArtPath, cardImageUrl } from '@/lib/beast-db';
import { ProceduralArt, RarityBadge } from '@/components/card-traits';
import { RewardCardPreview } from '@/components/reward-card-preview';
import './completion-bonus.css';

export function CompletionBonus({
  source,
  id,
  refresh,
  autoOpenOnAward = false,
  rewardLabel = 'Completion bonus · 5% roll',
  missMessage,
}: {
  source: CompletionSource;
  id: string;
  refresh?: () => void;
  autoOpenOnAward?: boolean;
  rewardLabel?: string;
  missMessage?: string;
}) {
  const [drop, setDrop] = useState<CompletionDrop | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(true), [error, setError] = useState('');
  const generation = useRef(0), refreshRef = useRef(refresh); refreshRef.current = refresh;
  const load = useCallback(async () => {
    const request = ++generation.current;
    setBusy(true); setError('');
    try {
      const items = await collectCompletionBonus(source, id);
      if (request !== generation.current) return;
      setDrop(items[0] ?? null);
      if (items[0]?.newly_awarded) {
        if (refreshRef.current) refreshRef.current();
        else window.dispatchEvent(new Event('beast:completion-card'));
      }
    } catch (e) {
      if (request === generation.current) setError(playerErrorMessage(e, 'Completion reward could not be checked.'));
    } finally { if (request === generation.current) setBusy(false); }
  }, [source, id]);
  useEffect(() => { setDrop(null); void load(); return () => { ++generation.current; }; }, [load]);
  useEffect(() => {
    let active = true; setImage(null);
    if (drop?.card) void cardImageUrl(cardDisplayArtPath(drop.card)).then((url) => {
      if (active) setImage(url);
    });
    return () => { active = false; };
  }, [drop?.card]);
  if (busy) return <p className="row-sub" role="status">Checking completion card bonus…</p>;
  if (error) return <div className="notice error" role="alert">{error} <button className="text-link eco-linkbtn" onClick={() => void load()}>Retry card reward</button></div>;
  if (!drop) return null; // Older games have no new roll; opening history never rerolls them.
  if (drop.status === 'miss') return <p className="row-sub" data-testid="text-completion-card-miss">{missMessage ?? <>No bonus card this game · <Link href="/odds#completion-card" className="text-link">5% chance per completion</Link></>}</p>;
  if (drop.status === 'pending') return <div className="notice" role="status" data-testid="status-completion-card-pending">
    You earned a bonus card, but no eligible animal has a free copy slot right now. Your reward is saved and will be delivered when one is available.
    <button className="text-link eco-linkbtn" onClick={() => void load()}><RefreshCw size={13} /> Retry delivery</button>
  </div>;
  const card = drop.card!;
  return <div className="soft-panel completion-bonus-panel" style={{ margin: '14px 0' }}
    role="status" data-testid="panel-completion-card-bonus">
    <RewardCardPreview item={card} className="reward-card-preview-trigger--completion" autoOpen={autoOpenOnAward && drop.newly_awarded} testId="button-completion-card-preview">
      <div className="completion-bonus-art" style={{ width: 68, height: 68, borderRadius: 12, overflow: 'hidden' }}>
        {image ? <img src={image} alt={card.shared_name || card.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <ProceduralArt species={card.species} seed={card.art_seed} element={card.element} secondary={card.secondary_element} label={card.name} />}
      </div>
      <div className="row-main completion-bonus-copy"><div className="eyebrow"><Gift size={13} /> {rewardLabel}</div>
        <strong data-testid="text-completion-card-name">{card.shared_name || card.name}</strong>
        <div className="row-sub">+1 card added to your collection <RarityBadge rarity={card.rarity} compact /></div>
      </div>
    </RewardCardPreview>
    <Link className="btn secondary" href="/collection">View collection</Link>
  </div>;
}
