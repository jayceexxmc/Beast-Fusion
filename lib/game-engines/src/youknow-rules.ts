export type YouKnowMode = 'solo' | 'teams';

export type YouKnowCardLike = { id: string; color?: string; value?: string };

const YOUKNOW_COLORS = new Set(['red', 'yellow', 'green', 'blue']);

function currentYouKnowColor(activeColor?: string | null, topCard?: YouKnowCardLike | null) {
  if (activeColor && YOUKNOW_COLORS.has(activeColor)) return activeColor;
  return topCard?.color && YOUKNOW_COLORS.has(topCard.color) ? topCard.color : undefined;
}

export function canPlayYouKnowDrawFour(
  card: YouKnowCardLike,
  hand: YouKnowCardLike[],
  activeColor?: string | null,
  topCard?: YouKnowCardLike | null,
) {
  if (card.value !== 'draw4') return false;
  const currentColor = currentYouKnowColor(activeColor, topCard);
  if (!currentColor) return true;
  return !hand.some((other) => other.id !== card.id
    && other.value !== 'draw4' && other.value !== 'wild'
    && other.color === currentColor);
}

/** Shared by the authoritative engine and the player's online/offline hand UI. */
export function isLegalYouKnowPlay(
  card: YouKnowCardLike,
  hand: YouKnowCardLike[],
  activeColor?: string | null,
  topCard?: YouKnowCardLike | null,
  drawnId?: string | null,
) {
  if (drawnId && card.id !== drawnId) return false;
  const currentColor = currentYouKnowColor(activeColor, topCard);
  if (card.value === 'draw4') return canPlayYouKnowDrawFour(card, hand, currentColor, topCard);
  return card.color === 'wild' || card.value === 'wild' || !card.color
    || card.color === currentColor || card.value === topCard?.value;
}

export function youKnowCardValue(card: { value?: string }): number {
  if (card.value === 'wild' || card.value === 'draw4') return 40;
  if (card.value === 'draw2') return 20;
  if (card.value === 'skip' || card.value === 'reverse') return 10;
  if (card.value && /^[0-9]$/.test(card.value)) return Number(card.value);
  throw new Error('Unknown YouKnow card value');
}

export function youKnowResults(
  players: { seat: number; hand: { value?: string }[] }[],
  winner: number,
  mode: YouKnowMode,
  rewardVersion = 3,
) {
  const coinMultiplier = rewardVersion >= 5 ? 2 : 1;
  const values = players.map((player) => ({
    seat: player.seat,
    hand_value: player.hand.reduce((sum, card) => sum + youKnowCardValue(card), 0),
  }));
  const byValue = (a: typeof values[number], b: typeof values[number]) =>
    a.hand_value - b.hand_value || a.seat - b.seat;
  const ranked = [
    values.find((player) => player.seat === winner)!,
    ...values.filter((player) => player.seat !== winner).sort((a, b) =>
      mode === 'teams'
        ? Number(b.seat % 2 === winner % 2) - Number(a.seat % 2 === winner % 2) || byValue(a, b)
        : byValue(a, b)),
  ];
  const high = values.filter((player) => player.seat !== winner).map((player) => player.hand_value).sort((a, b) => b - a);
  const second = Math.max(1, high[1] ?? 0);
  const first = Math.max(2, high[0] ?? 0, second + 1);
  const teamPot = values.filter((player) => player.seat % 2 !== winner % 2)
    .reduce((sum, player) => sum + player.hand_value, 0);
  return ranked.map((player, index) => {
    const bonus = index < 2 && rewardVersion >= 3 ? (mode === 'teams' ? 40 : 20) : 0;
    const handPayout = index >= 2 ? -player.hand_value : mode === 'teams'
      ? rewardVersion >= 3 ? teamPot : Math.max(1, index === 0 ? Math.ceil(teamPot / 2) : Math.floor(teamPot / 2))
      : index === 0 ? first : second;
    return {
      ...player,
      place: index + 1,
      ...(mode === 'teams' ? { team: player.seat % 2 } : {}),
      outcome: index < 2 ? 'win' as const : 'loss' as const,
      base_win_coins: bonus * coinMultiplier,
      hand_value_coins: handPayout * coinMultiplier,
      coins: (handPayout + bonus) * coinMultiplier,
      bet: 0,
    };
  });
}
