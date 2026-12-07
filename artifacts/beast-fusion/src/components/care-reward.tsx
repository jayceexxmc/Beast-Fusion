import { useEffect, useRef } from 'react';
import { Link } from 'wouter';
import { X } from 'lucide-react';
import type { CardRecord } from '@/lib/beast-db';
import type { CareAction, CareEvent } from '@/lib/care-db';
import type { CrateOpening } from '@/lib/economy-db';
import { CosmeticSwatch, KIND_LABEL } from '@/components/cosmetics';
import { CoinTally } from '@/components/coin-tally';
import { FusionCellIcon } from '@/components/fusion-cell-icon';
import { RewardCardPreview } from '@/components/reward-card-preview';
import { SpecimenCard } from '@/components/specimen-card';
import { TreasureRewardCelebration } from '@/components/treasure-reward-celebration';
import './care-reward.css';

const eventKeys = new WeakMap<object, string>();
let eventSeq = 0;
const keyOf = (e: CareEvent) => { let k = eventKeys.get(e); if (!k) { k = `care:${++eventSeq}:${e.kind}`; eventKeys.set(e, k); } return k; };

export type CareRewardLocation = 'companion' | 'level' | 'feed' | 'explore' | 'battle' | 'clean' | 'breed';
export const CARE_REWARD_LOCATION: Record<CareAction, CareRewardLocation> = {
  select: 'companion', buy_slot: 'companion', assign_slot: 'companion', activate_slot: 'companion', remove_slot: 'companion',
  claim_slot_level: 'level', claim_level: 'level', feed: 'feed', feed_slot: 'feed', heal: 'companion', start_explore: 'explore',
  tap: 'explore', finish_explore: 'explore', battle: 'battle', clean: 'clean',
  prepare_breed: 'breed', start_breed: 'breed', claim_breed: 'breed',
  prepare_golden_breed: 'breed', start_golden_breed: 'breed', claim_golden_breed: 'breed',
};
const LEVEL_LABEL: Record<string, string> = {
  fusion_cell: 'Fusion Cell', crate: 'Free crate', account_xp: 'Account XP', coins: 'Coins', card: 'Creature card',
};
const CARE_EVENT_LABEL: Record<string, string> = { injury: 'Injury', card: 'Creature card', xp: 'Pet XP', account_xp: 'Account XP', coins: 'Coins', food: 'Food', golden_breeding: 'Golden coin reward', golden_breeding_prepared: 'Golden breeding', golden_breeding_started: 'Golden breeding' };
const TREASURE_RARITY_LABEL: Record<string, string> = {
  common: 'Common', uncommon: 'Uncommon', rare: 'Rare', epic: 'Epic',
  legendary: 'Legendary', mythical: 'Mythical', one_of_one: '1/1',
};

function CareRewardCardPreview({ item, testId }: { item: CardRecord; testId: string }) {
  return <RewardCardPreview item={item} className="reward-card-preview-trigger--care" testId={testId}>
    <SpecimenCard item={item} status="Care Den reward" testId={`${testId}-card`} />
  </RewardCardPreview>;
}

export function CareReward({ event, location, dismiss, viewCrate, testId = 'panel-care-event', scrollIntoView = true }: {
  event?: CareEvent; location: CareRewardLocation; dismiss: () => void;
  viewCrate: (opening: CrateOpening) => void;
  testId?: string;
  scrollIntoView?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!scrollIntoView || !event || !ref.current) return;
    const bounds = ref.current.getBoundingClientRect();
    // Keep the result near its activity, including when a finished trip removes its tall tap pad.
    if (bounds.top < 80 || bounds.bottom > window.innerHeight - 90) {
      ref.current.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
  }, [event, scrollIntoView]);
  if (!event) return null;
  const levelRewards = event.kind === 'level'
    ? event.level_rewards ?? (event.reward ? [{ level: event.level_after ?? 0, reward: event.reward }] : [])
    : [];
  const card = event.new_cards?.length ? null : event.new_card ?? (event.kind === 'level' ? null : event.reward?.card) ?? event.card;
  const randomCardGroups = (event.new_cards ?? event.random_cards ?? []).reduce<{ card: CardRecord; count: number }[]>((groups, rewardCard) => {
    const existing = groups.find((group) => group.card.id === rewardCard.id);
    if (existing) { existing.count += 1; existing.card = rewardCard; }
    else groups.push({ card: rewardCard, count: 1 });
    return groups;
  }, []);
  return <div ref={ref} className={`care-event k-${event.kind}`} role="status" aria-live="polite" aria-atomic="true" data-testid={testId} data-care-activity={location}>
    <div className="row-main"><div className="eyebrow care-event-kind" data-testid="text-care-reward-kind">{CARE_EVENT_LABEL[event.kind] ?? event.kind.replaceAll('_', ' ')}</div><strong>{event.message}</strong>
      {event.roll != null && <span className="pill" data-testid="text-die-roll">Die: {event.roll}</span>}
      <div className="care-deltas">
        {event.kind !== 'level' && !!event.account_xp && <span>+{event.account_xp} Account XP</span>}
        {!!event.duplicates && <span>+{event.duplicates} duplicate(s)</span>}
        {!!event.variant_tokens && <span>+{event.variant_tokens} variant token(s)</span>}
        {!!event.xp_change && <span className={event.xp_change < 0 ? 'neg' : ''}>{event.xp_change > 0 ? '+' : ''}{event.xp_change} Pet XP</span>}
        {!!event.coins && <span>{event.coins > 0 ? <CoinTally value={event.coins} receiptKey={keyOf(event)} signed /> : event.coins} coins</span>}
        {!!event.food && <span>{event.food > 0 ? '+' : ''}{event.food} food</span>}
        {!!event.cells && <span><FusionCellIcon size={15} /> +{event.cells} Fusion Cell</span>}
        {!!event.coin_shields && <span className="coin-shield-reward">+{event.coin_shields} Coin Shield</span>}
      </div>
    </div>
    {event.cosmetic && <div className="care-newcard care-cosfind care-reward-item" data-testid="panel-cosmetic-find"><CosmeticSwatch kind={event.cosmetic.kind} styleKey={event.cosmetic.key} /><div><div className="eyebrow">Bonus style found</div><div className="row-title">{event.cosmetic.name}</div><div className="row-sub">{KIND_LABEL[event.cosmetic.kind]} · <Link href="/collection" className="text-link">Customize</Link></div></div></div>}
    {!!event.treasures?.length && <div className="care-treasure-rewards" data-testid="list-care-treasures">
      {event.treasures.map(treasure => {
        const isOneOfOne = treasure.is_one_of_one || treasure.rarity === 'one_of_one';
        return <TreasureRewardCelebration key={treasure.id} treasureId={treasure.id} isOneOfOne={isOneOfOne} playFanfare>
          <article className={`care-treasure-reward${isOneOfOne ? ' is-one-of-one' : ''}`} data-testid={`panel-care-treasure-${treasure.id}`}>
            {treasure.image_url && <img src={treasure.image_url} alt={`${treasure.name} artwork`} loading="lazy" />}
            <div className="care-treasure-reward-copy">
              <span className="eyebrow">{isOneOfOne ? 'Unique 1/1 treasure' : 'Treasure found'}</span>
              <strong>{treasure.name}</strong>
              <span>{TREASURE_RARITY_LABEL[treasure.rarity] ?? treasure.rarity}</span>
              <Link href="/collection" className="text-link">View treasures</Link>
            </div>
          </article>
        </TreasureRewardCelebration>;
      })}
    </div>}
    {event.kind === 'level' && levelRewards.length > 0 && <div className="care-level-reward-list" aria-label={`${levelRewards.length} level rewards`} data-reward-count={levelRewards.length} data-testid="list-care-level-rewards">
      <div className="care-level-reward-list-heading">{levelRewards.length} level rewards</div>
      {levelRewards.map(({ level, reward }, index) => <div className="care-level-reward-row" key={`${level}-${index}`} data-testid="text-level-reward">
        <strong>{level > 0 ? `Level ${level}` : 'Level reward'} · {reward.kind === 'fusion_cell' && <FusionCellIcon size={15} />} {LEVEL_LABEL[reward.kind] ?? reward.kind}</strong>
        <div className="care-deltas">
          {!!reward.account_xp && <span>+{reward.account_xp} Account XP</span>}
          {!!reward.coins && <span><CoinTally value={reward.coins} receiptKey={`${keyOf(event)}:reward:${level || index}`} signed /> coins</span>}
          {!!reward.cells && <span>{reward.kind !== 'fusion_cell' && <FusionCellIcon size={15} />} +{reward.cells} Fusion Cell</span>}
          {reward.opening && <button type="button" className="text-link eco-linkbtn" onClick={() => viewCrate(reward.opening!)} data-testid="button-view-free-crate">View free crate</button>}
          {reward.crate_key && !reward.opening && <Link href="/collection" className="text-link eco-linkbtn" data-testid="link-care-crate-inventory">Find it in Collection → Crates</Link>}
        </div>
        {reward.card && <CareRewardCardPreview item={reward.card} testId={`button-care-level-card-${level || index}`} />}
      </div>)}
    </div>}
    {card && <CareRewardCardPreview item={card} testId="button-care-card-preview" />}
    {randomCardGroups.length > 0 && <div className="care-random-card-grid" data-testid="list-care-random-cards">
      {randomCardGroups.map(({ card: rewardCard, count }) => <div className="care-random-card-entry" key={rewardCard.id}>
        <CareRewardCardPreview item={rewardCard} testId={`button-care-random-card-${rewardCard.id}`} />
        {count > 1 && <span className="care-random-card-count">×{count}</span>}
      </div>)}
    </div>}
    <button type="button" className="icon-btn" aria-label={`Dismiss ${location} result`} onClick={dismiss} data-testid="button-dismiss-event"><X size={14} /></button>
  </div>;
}
