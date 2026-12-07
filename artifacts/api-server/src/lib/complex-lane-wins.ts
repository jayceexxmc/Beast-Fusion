type Lane = { id: string; factor: string };
type LaneTotalsByPlayer = Record<string, Record<string, number>>;
type BoardCard = { ownerId: string; lane: string | null; destroyed?: boolean };

export function countLaneWinsForPlayer(
  lanes: readonly Lane[],
  laneTotals: LaneTotalsByPlayer,
  playerId: string,
  opponentId: string,
  board?: readonly BoardCard[],
): number {
  const ownTotals = laneTotals[playerId] ?? {};
  const opponentTotals = laneTotals[opponentId] ?? {};
  return lanes.reduce((wins, lane) => {
    const own = lane.factor === 'stampede'
      ? (board ?? []).filter((card) => !card.destroyed && card.lane === lane.id && card.ownerId === playerId).length
      : ownTotals[lane.id] ?? 0;
    const opponent = lane.factor === 'stampede'
      ? (board ?? []).filter((card) => !card.destroyed && card.lane === lane.id && card.ownerId === opponentId).length
      : opponentTotals[lane.id] ?? 0;
    const ownCount = board?.filter((card) => !card.destroyed && card.lane === lane.id && card.ownerId === playerId).length;
    const opponentCount = board?.filter((card) => !card.destroyed && card.lane === lane.id && card.ownerId === opponentId).length;
    const won = lane.factor === 'lowest_wins'
      ? ownCount !== undefined && opponentCount !== undefined
        ? ownCount > 0 && (opponentCount === 0 || own < opponent)
        : own < opponent
      : own > opponent;
    return wins + Number(won);
  }, 0);
}
