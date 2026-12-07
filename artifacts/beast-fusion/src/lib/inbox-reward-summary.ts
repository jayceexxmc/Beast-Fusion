import type { InboxClaim, InboxGift } from './inbox-db';

const KIND: Record<InboxGift['kind'], string> = {
  coins: 'coins', fusion_cells: 'Fusion Cells', food: 'food', medals: 'Decathlon medals',
  gems: 'Trophy Wars gems', pet_pills: 'Pet Pills', coin_shields: 'Coin Shields',
  variant_tokens: 'Variant Tokens', custom_voucher: 'Custom-card voucher', card: 'card',
  variant: 'variant card', cosmetic: 'style', avatar_cosmetic: 'avatar hat', crate: 'crate',
  trophy: 'trophy', shop_item: 'shop item', blessed_crate: 'Blessed Crate',
  raid_variant: 'event-exclusive variant', youknow_mythic: 'random Mythic card',
  minigame_weekly_mythic: 'random Mythic card', minigame_weekly_unowned_card: 'random unowned card',
  minigame_league_card: 'random rarity card', minigame_league_variant: 'random variant',
};

export const giftText = (gift: InboxGift) => {
  const form = gift.kind === 'trophy' && gift.form && gift.form !== 'standard'
    ? `${gift.form[0].toUpperCase()}${gift.form.slice(1)} trophy · `
    : gift.kind === 'card' && gift.finish && gift.finish !== 'standard'
      ? `${gift.finish[0].toUpperCase()}${gift.finish.slice(1)} `
      : '';
  return `${gift.quantity.toLocaleString()} x ${form}${gift.name || KIND[gift.kind]}`;
};

const giftSummaryLabel = (gift: InboxGift) => giftText({ ...gift, quantity: 1 }).replace(/^1 x /, '');
const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};

export const shopGrantDetail = (value: unknown) => {
  const result = asRecord(value);
  const amount = (key: string) => typeof result[key] === 'number' ? (result[key] as number).toLocaleString() : '';
  if (amount('coins')) return `+${amount('coins')} coins`;
  if (amount('fusion_cells')) return `+${amount('fusion_cells')} Fusion Cells`;
  if (amount('coin_shields')) return `+${amount('coin_shields')} Coin Shields`;
  if (amount('artwork_retry_credits')) return `+${amount('artwork_retry_credits')} artwork retry credits`;
  if (Array.isArray(result.voucher_ids)) return `${result.voucher_ids.length} custom-card vouchers added`;
  if (typeof result.voucher_id === 'string') return '1 custom-card voucher added';
  if (typeof result.fusion_card === 'object' && result.fusion_card !== null) {
    const card = asRecord(result.fusion_card);
    return `Fusion added: ${typeof card.name === 'string' ? card.name : 'Mythic fusion'}`;
  }
  if (Array.isArray(result.daily_spin_rewards)) {
    const categories = result.daily_spin_rewards.map((entry) => {
      const spin = asRecord(entry);
      return typeof spin.category === 'string' ? spin.category : 'reward';
    });
    return `Spinner results: ${categories.join(', ')}`;
  }
  if (typeof result.devotional_pack_credits_per_day === 'number')
    return '10 devotional credits per day for 30 days (unused credits carry forward)';
  if (typeof result.expires_at === 'string')
    return `Supporter benefits active until ${new Date(result.expires_at).toLocaleDateString()}`;
  return 'Added to your account';
};

export function summarizeAcceptedRewards(claims: InboxClaim[]) {
  const totals = new Map<string, number>();
  const add = (label: string, quantity = 1) => {
    const amount = Number.isFinite(quantity) ? Math.max(0, quantity) : 0;
    if (label.trim() && amount > 0) totals.set(label, (totals.get(label) ?? 0) + amount);
  };

  for (const claim of claims) {
    const gifts = claim.gifts ?? [];
    const hasStoredPacks = !!claim.stored_crates?.length;
    const hasPackOpenings = !!claim.openings?.length;
    for (const gift of gifts) {
      if (gift.kind === 'shop_item' && claim.shop_items?.length) continue;
      if ((gift.kind === 'youknow_mythic' || gift.kind === 'minigame_weekly_mythic')
        && claim.mythic_cards?.length) continue;
      if (gift.kind === 'minigame_weekly_unowned_card' && claim.weekly_unowned_card) continue;
      if ((gift.kind === 'minigame_league_card' || gift.kind === 'minigame_league_variant')
        && claim.league_reward) continue;
      if (gift.kind === 'crate' && (hasStoredPacks || hasPackOpenings)) continue;
      add(giftSummaryLabel(gift), gift.quantity);
    }

    for (const pack of claim.stored_crates ?? [])
      add(`${pack.name} · unopened pack`, pack.quantity);

    for (const opening of claim.openings ?? []) {
      add(`${opening.crate_name || 'Pack'} · opened`);
      for (const card of opening.cards) add(`Pack card · ${card.name}`);
      if (opening.variant)
        add(`Pack variant · ${opening.variant.parent_name} · ${opening.variant.label}`);
      if (opening.food) add('Food', opening.food);
      if (opening.account_xp) add('Account XP', opening.account_xp);
      if (opening.fusion_cells) add('Fusion Cells', opening.fusion_cells);
      if (opening.bonus_coins) add('Coins', opening.bonus_coins);
      if (opening.coin_shield_awarded) add('Coin Shield');
      for (const reward of opening.bonus_rewards ?? [])
        if (reward.status === 'awarded') add(reward.name, reward.quantity);
    }

    for (const card of claim.mythic_cards ?? []) add(`Mythic card · ${card.name}`);
    if (claim.weekly_unowned_card) add(`Weekly card · ${claim.weekly_unowned_card.name}`);
    if (claim.league_reward?.kind === 'card')
      add(`Monthly league card · ${claim.league_reward.card?.name ?? claim.league_reward.rarity ?? 'Card'}`, claim.league_reward.quantity ?? 1);
    else if (claim.league_reward?.kind === 'variant')
      add(`Monthly league variant · ${claim.league_reward.variant?.parent_name ?? 'Card'} · ${claim.league_reward.variant?.label ?? 'Variant'}`, claim.league_reward.quantity ?? 1);
    else if (claim.league_reward?.kind === 'variant_token')
      add('Monthly league Variant Token', claim.league_reward.quantity ?? 1);

    for (const item of claim.shop_items ?? [])
      add(`${item.name} · ${shopGrantDetail(item.result)}`, item.quantity || 1);
  }

  return [...totals].map(([label, quantity]) =>
    quantity === 1 ? label : `${quantity.toLocaleString()} × ${label}`);
}
