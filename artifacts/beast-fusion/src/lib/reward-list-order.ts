export function orderQuestsForClaim<T extends { completed: boolean; claimed: boolean }>(
  quests: readonly T[],
): T[] {
  return quests
    .map((quest, index) => ({
      quest,
      index,
      priority: quest.completed && !quest.claimed ? 0 : !quest.completed ? 1 : 2,
    }))
    .sort((a, b) => a.priority - b.priority || a.index - b.index)
    .map(({ quest }) => quest);
}

export function orderMilestonesForClaim<T extends { status: 'locked' | 'pending' | 'awarded' }>(
  milestones: readonly T[],
): T[] {
  const priority = { pending: 0, locked: 1, awarded: 2 } as const;
  return milestones
    .map((milestone, index) => ({ milestone, index, priority: priority[milestone.status] }))
    .sort((a, b) => a.priority - b.priority || a.index - b.index)
    .map(({ milestone }) => milestone);
}
