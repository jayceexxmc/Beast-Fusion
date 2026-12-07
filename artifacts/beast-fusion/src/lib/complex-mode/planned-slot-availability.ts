export type PlannedSlotAction = {
  action?: 'play' | 'move';
  instance_id: string;
  lane: string;
  slot: number;
};

export type CurrentBoardSlot = {
  instanceId: string;
  ownerId: string;
  lane: string | null;
  slot: number | null;
  destroyed?: boolean;
};

export function plannedOccupiedSlots(
  board: readonly CurrentBoardSlot[],
  plan: readonly PlannedSlotAction[],
  laneId: string,
  userId: string,
  beforePlanIndex: number,
  excludedPlanCardId?: string,
) {
  const movedOutIds = new Set(plan.slice(0, beforePlanIndex)
    .filter((play) => play.action === 'move' && play.lane !== laneId)
    .map((play) => play.instance_id));
  const used = new Set(board
    .filter((card) => card.lane === laneId && card.ownerId === userId && !card.destroyed
      && !movedOutIds.has(card.instanceId))
    .map((card) => card.slot ?? -1));
  for (const play of plan) {
    if (play.lane === laneId && play.instance_id !== excludedPlanCardId) used.add(play.slot);
  }
  return used;
}
