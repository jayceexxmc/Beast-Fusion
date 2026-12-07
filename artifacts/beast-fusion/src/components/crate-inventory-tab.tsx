import { Package, RefreshCw } from 'lucide-react';
import type { CrateKey, CrateOffer } from '@/lib/economy-db';
import { useEconomy } from '@/components/economy-provider';
import { CrateOpeningDialog } from '@/components/crate-opening-dialog';
import { useCrateArt, useCratePackArt } from '@/components/use-crate-art';
import { CrateBatchProgress } from '@/components/crate-batch-progress';
import { economyErrorMessage } from '@/lib/economy-errors';
import { crateDisplayName, useCratePackPreference } from '@/lib/crate-display-preference';
import boosterPackClosed from '@/assets/crate-booster-closed.webp';
import { MythicPlusPackInventory } from '@/components/mythic-plus-pack-inventory';

type Notify = (text: string, tone?: 'error' | 'success') => void;

function StoredCrate({ offer, quantity, disabled, usePacks, onOpen }: {
  offer: CrateOffer;
  quantity: number;
  disabled: boolean;
  usePacks: boolean;
  onOpen: (key: CrateKey, quantity: number) => void;
}) {
  const packMode = usePacks && offer.card_count > 0;
  const art = useCrateArt(offer.key, offer.closed_image_path ?? offer.image_path, offer.open_image_path ?? offer.image_path);
  const packArt = useCratePackArt(offer.pack_closed_image_path);
  const image = packMode
    ? packArt.closed ?? boosterPackClosed
    : art.kind === 'ready' ? art.closed : null;
  return <article className="crate-inventory-card" data-testid={`collection-crate-${offer.key}`}>
    <div className={`crate-inventory-art${image ? ' has-image' : ''}`} aria-hidden="true" data-art-mode={packMode ? 'pack' : 'crate'}>
      {image ? <img src={image} alt="" /> : <Package size={35} strokeWidth={1.5} />}
    </div>
    <div className="crate-inventory-copy">
      <h3>{crateDisplayName(offer.name, usePacks, offer.card_count > 0)}</h3>
      <p>{quantity} unopened</p>
      <div className="crate-inventory-actions">
        <button type="button" className="btn secondary" disabled={disabled} onClick={() => onOpen(offer.key, 1)} data-testid={`collection-open-one-${offer.key}`}>Open 1</button>
        {quantity > 1 && <button type="button" className="btn" disabled={disabled} onClick={() => onOpen(offer.key, Math.min(10, quantity))} data-testid={`collection-open-batch-${offer.key}`}>Open {Math.min(10, quantity)}</button>}
      </div>
    </div>
  </article>;
}

export function CrateInventoryTab({ offers, notify, userId, onMythicPlusCountChange }: {
  offers: CrateOffer[];
  notify: Notify;
  userId: string;
  onMythicPlusCountChange?: (count: number) => void;
}) {
  const eco = useEconomy();
  const usePacks = useCratePackPreference();
  const names = Object.fromEntries(offers.map((offer) => [offer.key, offer.key === 'mythic_plus' ? 'Mythic+ Pack' : crateDisplayName(offer.name, usePacks, offer.card_count > 0)]));
  const stock = offers.filter((offer) => offer.key !== 'mythic_plus' && (eco.state?.crate_inventory?.[offer.key] ?? 0) > 0);
  const hasCardlessStock = stock.some((offer) => offer.card_count === 0);
  const mythicPlusOffer = offers.find((offer) => offer.key === 'mythic_plus');
  const inventoryTitle = hasCardlessStock
    ? usePacks ? 'Unopened packs and crates' : 'Unopened crates and packs'
    : 'Unopened packs';

  const open = async (crate: CrateKey, quantity: number) => {
    try {
      await eco.run('open_crates', { crate, quantity });
    } catch (error) {
      const message = economyErrorMessage(error);
      notify(`${message} Any completed crates are saved; resume the same batch to finish safely.`, 'error');
    }
  };

  return <section className="crate-inventory-panel" role="tabpanel" aria-label={inventoryTitle} data-testid="panel-collection-crates">
    <div className="section-head" style={{ marginTop: 0 }}>
      <div><h2>{inventoryTitle}</h2><p className="row-sub">Saved to your account, so they stay here when you return on another device.</p></div>
      <button type="button" className="btn secondary" onClick={() => void eco.reload(true)} disabled={eco.loading} data-testid="button-refresh-crates"><RefreshCw size={15} /> Refresh</button>
    </div>
    {eco.error && <div className="notice error" role="alert" data-testid="error-crate-inventory">{eco.error}</div>}
    <CrateBatchProgress
      busy={eco.busy === 'open_crates'}
      progress={eco.openingProgress}
      error={eco.openingError}
      canRecover={eco.canRecoverOpening}
      onRecover={() => void eco.recoverCrateBatch()}
      onRefresh={() => void eco.reload(true)}
      itemLabel={usePacks ? 'pack' : 'crate'}
      onResume={() => void eco.resumeCrateBatch()}
    />
    {eco.loading && !eco.state ? <div className="loading-shimmer" style={{ height: 150 }} /> : <div className="crate-inventory-grid">
      {stock.map((offer) => <StoredCrate key={offer.key} offer={offer} quantity={eco.state?.crate_inventory?.[offer.key] ?? 0} disabled={!!eco.busy} usePacks={usePacks} onOpen={(key, quantity) => void open(key, quantity)} />)}
      <MythicPlusPackInventory key={userId} userId={userId} offer={mythicPlusOffer} placement="collection" showEmptyState={!stock.length} refreshKey={eco.state?.crate_inventory} onCountChange={onMythicPlusCountChange} />
    </div>}
    {eco.recovering && <p className="row-sub" role="status">Recovering your last crate action safely…</p>}
    {eco.lastOpenings.length > 0 && <CrateOpeningDialog key={eco.lastOpenings.map((opening) => opening.id).join('|')} openings={eco.lastOpenings} initialMode={eco.openingMode} names={names} allowPackMode onClose={eco.dismissOpenings} onRewardsRevealed={eco.refreshCollectionAfterCrateReveal} />}
  </section>;
}
