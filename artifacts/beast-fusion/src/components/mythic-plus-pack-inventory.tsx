import { useCallback, useEffect, useRef, useState } from 'react';
import { Package, RefreshCw } from 'lucide-react';
import { CrateOpeningDialog } from '@/components/crate-opening-dialog';
import { useEconomy } from '@/components/economy-provider';
import { useCratePackArt } from '@/components/use-crate-art';
import boosterPackClosed from '@/assets/crate-booster-closed.webp';
import { playerErrorMessage } from '@/lib/player-message';
import { loadMythicPlusPackCount, rankedAction } from '@/lib/ranked-db';
import type { CrateOffer } from '@/lib/economy-db';
import './mythic-plus-pack-inventory.css';

type Placement = 'shop' | 'collection';

export function MythicPlusPackInventory({
  userId,
  offer,
  placement,
  showEmptyState = false,
  refreshKey,
  onCountChange,
}: {
  userId: string;
  offer?: CrateOffer;
  placement: Placement;
  showEmptyState?: boolean;
  refreshKey?: unknown;
  onCountChange?: (count: number) => void;
}) {
  const eco = useEconomy();
  const packArt = useCratePackArt(offer?.pack_closed_image_path);
  const [quantity, setQuantity] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [openings, setOpenings] = useState<Awaited<ReturnType<typeof rankedAction>>['openings']>([]);
  const countChangeRef = useRef(onCountChange);
  countChangeRef.current = onCountChange;
  const image = packArt.closed ?? (!packArt.loading ? boosterPackClosed : null);

  const refresh = useCallback(async () => {
    if (!userId) {
      setQuantity(0);
      countChangeRef.current?.(0);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const count = await loadMythicPlusPackCount(userId);
      setQuantity(count);
      countChangeRef.current?.(count);
    } catch (cause) {
      setError(playerErrorMessage(cause, 'Could not load stored Mythic+ packs.'));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { void refresh(); }, [refresh, refreshKey]);
  useEffect(() => {
    const refreshWhenVisible = () => {
      if (!document.hidden) void refresh();
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [refresh]);

  const openOne = async () => {
    if (busy || !quantity) return;
    setBusy(true);
    setError('');
    try {
      const result = await rankedAction('open_mythic_plus');
      if (!result.openings?.length) {
        throw new Error('The saved pack result was not returned. Retry Open 1 to safely resume this opening.');
      }
      setQuantity(result.state.inventory.mythic_plus);
      countChangeRef.current?.(result.state.inventory.mythic_plus);
      setOpenings(result.openings);
      void eco.reload();
      void eco.refreshCollectionAfterCrateReveal();
    } catch (cause) {
      setError(`${playerErrorMessage(cause, 'Could not open this pack.')} Retry Open 1 to safely resume the same opening.`);
    } finally {
      setBusy(false);
    }
  };

  const onClose = () => {
    setOpenings([]);
    void refresh();
  };
  const revealNames = { mythic_plus: 'Mythic+ Pack' };

  if (loading && quantity === null) {
    return <div className="loading-shimmer mythic-plus-pack-loading" role="status" aria-label="Loading stored Mythic+ packs" />;
  }
  if (error && quantity === null) {
    return <div className="notice error mythic-plus-pack-error" role="alert" data-testid={`${placement}-mythic-plus-pack-error`}>
      <span>{error}</span>
      <button type="button" className="btn secondary" onClick={() => void refresh()} disabled={loading}>
        <RefreshCw size={14} /> Retry
      </button>
    </div>;
  }
  if (error && quantity === 0) {
    return <div className="notice error mythic-plus-pack-error" role="alert" data-testid={`${placement}-mythic-plus-pack-error`}>
      <span>{error}</span>
      <button type="button" className="btn secondary" onClick={() => void refresh()} disabled={loading}>
        <RefreshCw size={14} /> Retry
      </button>
    </div>;
  }
  if (!quantity) {
    return showEmptyState
      ? <div className="crate-inventory-empty mythic-plus-pack-empty" data-testid={placement === 'collection' ? 'text-collection-crates-empty' : 'text-no-crate-stock'}>
          <Package size={30} /><h3>No unopened packs</h3><p>Buy one from the Shop, or save it after earning it. It will appear here until you open or trade it.</p>
        </div>
      : null;
  }

  return <>
    <article
      className={placement === 'shop' ? 'eco-pick eco-stock-card mythic-plus-pack-shop-card' : 'crate-inventory-card mythic-plus-pack-card'}
      data-testid={placement === 'shop' ? 'stock-crate-mythic_plus' : 'collection-crate-mythic_plus'}
    >
      <div className="mythic-plus-pack-art" aria-hidden="true">
        {image ? <img src={image} alt="" /> : <Package size={32} strokeWidth={1.5} />}
      </div>
      <div className="mythic-plus-pack-copy">
        <strong>Mythic+ Pack</strong>
        <span>{quantity} unopened {quantity === 1 ? 'pack' : 'packs'}</span>
        {placement === 'collection' && <p className="row-sub">Earned in Ranked. Saved to your account.</p>}
        <div className={placement === 'shop' ? 'eco-stock-actions' : 'crate-inventory-actions'}>
          <button
            type="button"
            className="btn secondary"
            onClick={() => void openOne()}
            disabled={busy || !quantity}
            data-testid={placement === 'shop' ? 'button-open-crate-mythic_plus' : 'collection-open-one-mythic_plus'}
          >
            {busy ? 'Opening…' : 'Open 1'}
          </button>
        </div>
      </div>
      {error && <div className="notice error mythic-plus-pack-error" role="alert" data-testid={`${placement}-mythic-plus-pack-error`}>
        {error}
      </div>}
    </article>
    {openings?.length ? <CrateOpeningDialog
      key={openings.map((opening) => opening.id).join('|')}
      openings={openings}
      initialMode="tap"
      names={revealNames}
      allowPackMode
      onClose={onClose}
      onRewardsRevealed={() => {
        void eco.reload();
        void eco.refreshCollectionAfterCrateReveal();
      }}
    /> : null}
  </>;
}
