const unpredictablePowerAbilities = new Set([
  'sprayer', 'klepto', 'mimicry', 'scavenge', 'crusher', 'leech', 'farmer', 'blast',
  'eco_builder', 'geyser', 'magnetize', 'opportunist', 'blood_pact', 'escape_artist',
  'venomous', 'sting', 'dive', 'zap', 'lickback', 'freeze', 'tidal_splash', 'eruption',
  'possession', 'stardust', 'grav_shift', 'wind_slicer', 'comet_strike', 'thick_skin',
  'reinforcer', 'supporter', 'intimidate', 'lone_hunter', 'ambush', 'beam_blast',
  'forager', 'puff_away', 'starry_way', 'shell', 'tithe',
]);

export function activePreviewMoveCardId(
  draggingPlannedCardId: string,
  movingPlannedCardId: string,
  chosenHandCardId: string,
  draggingHandCardId: string,
) {
  if (draggingPlannedCardId) return draggingPlannedCardId;
  if (chosenHandCardId || draggingHandCardId) return '';
  return movingPlannedCardId;
}

export function shouldHideMovementDestinationPreview(
  plan: readonly { instance_id: string }[],
  cards: readonly { instanceId: string; abilityId: string }[],
  hasActiveTraveler: boolean,
) {
  if (hasActiveTraveler) return true;
  const abilityByCard = new Map(cards.map((card) => [card.instanceId, card.abilityId]));
  return plan.some((play) => {
    const abilityId = abilityByCard.get(play.instance_id);
    return abilityId === 'traveler' || abilityId === 'pronking';
  });
}

export function shouldHideRandomOutcomePreview(
  plan: readonly { instance_id: string; lane: string }[],
  lanes: readonly { id: string; factor: string }[],
  turn?: number,
  cards: readonly { instanceId: string; abilityId: string }[] = [],
) {
  const factorByLane = new Map(lanes.map((lane) => [lane.id, lane.factor]));
  const abilityByCard = new Map(cards.map((card) => [card.instanceId, card.abilityId]));
  return (turn === 5 && lanes.some((lane) => lane.factor === 'equalizer'))
    || plan.some((play) => factorByLane.get(play.lane) === 'random_power'
      || unpredictablePowerAbilities.has(abilityByCard.get(play.instance_id) ?? ''));
}
