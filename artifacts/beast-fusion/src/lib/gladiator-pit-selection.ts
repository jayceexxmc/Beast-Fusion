export type GladiatorSelectionSnapshot = {
  previousFightId: string | null;
  previousFighterIdentity: string;
  nextFightId: string | null;
  fighterIdentities: readonly string[];
  betFighterIdentity?: string | null;
};

export function reconcileGladiatorSelection({
  previousFightId,
  previousFighterIdentity,
  nextFightId,
  fighterIdentities,
  betFighterIdentity,
}: GladiatorSelectionSnapshot) {
  const valid = (identity: string | null | undefined) =>
    !!identity && fighterIdentities.includes(identity);

  if (valid(betFighterIdentity)) {
    return { fightId: nextFightId, fighterIdentity: betFighterIdentity! };
  }
  if (previousFightId !== nextFightId) {
    return { fightId: nextFightId, fighterIdentity: '' };
  }
  return {
    fightId: nextFightId,
    fighterIdentity: valid(previousFighterIdentity) ? previousFighterIdentity : '',
  };
}
