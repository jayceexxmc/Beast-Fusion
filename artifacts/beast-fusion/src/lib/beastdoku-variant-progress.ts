export type BeastdokuVariantStats = {
  easiest_completed?: number;
  easy_completed: number;
  normal_completed: number;
};

const MILESTONES = [
  { difficulty: 'easiest', title: 'Easy', stat: 'easiest_completed', winsNeeded: 20 },
  { difficulty: 'easy', title: 'Normal', stat: 'easy_completed', winsNeeded: 10 },
  { difficulty: 'normal', title: 'Hard', stat: 'normal_completed', winsNeeded: 3 },
] as const;

export function beastdokuVariantProgress(stats: BeastdokuVariantStats) {
  return MILESTONES.map(({ difficulty, title, stat, winsNeeded }) => {
    const wins = stats[stat] ?? 0;
    const remainder = wins % winsNeeded;
    const milestoneJustReached = wins > 0 && remainder === 0;
    const progress = milestoneJustReached ? winsNeeded : remainder;
    return {
      difficulty,
      title,
      winsNeeded,
      progress,
      wins,
      milestoneJustReached,
      percent: (progress / winsNeeded) * 100,
    };
  });
}
