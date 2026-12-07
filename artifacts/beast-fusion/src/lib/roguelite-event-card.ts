type RogueliteEventCard = { id: string; name: string; source_card_id?: string; copy_number?: number };
type RogueliteCardEvent = {
  id?: string;
  type?: string;
  description?: string;
  card_reward_id?: string | null;
} | null | undefined;
type RoguelitePowerUpgradeEvent = {
  id?: string;
  type?: string;
  description?: string;
} | null | undefined;

export function resolveRogueliteEventCard<Card extends RogueliteEventCard>(
  event: RogueliteCardEvent,
  cards: Card[],
): Card | null {
  if (!event || (event.id !== 'nonexclusive_card' && event.type !== 'nonexclusive_card')) return null;

  if (event.card_reward_id) {
    return cards.find((card) => card.id === event.card_reward_id)
      ?? cards.filter((card) => card.source_card_id === event.card_reward_id)
        .sort((left, right) => (right.copy_number ?? 0) - (left.copy_number ?? 0))[0]
      ?? null;
  }

  // Older saved events only contain the message, so recover their granted card
  // by name while continuing to support newly saved events by stable card ID.
  const match = /^Added (.+?) to this run and your collection\./.exec(event.description ?? '');
  if (!match) return null;
  return cards.find((card) => card.name === match[1]) ?? null;
}

export function resolveRogueliteEventPowerUpgradeCard<Card extends RogueliteEventCard>(
  event: RoguelitePowerUpgradeEvent,
  activeDeck: Card[],
  cards: Card[],
): Card | null {
  if (!event || (event.id !== 'quiet_return_power' && event.type !== 'power_upgrade')) return null;
  const match = /^(.+?) gained \+1 Power for this run\./.exec(event.description ?? '');
  if (!match) return null;
  return activeDeck.find((card) => card.name === match[1])
    ?? cards.find((card) => card.name === match[1])
    ?? null;
}
