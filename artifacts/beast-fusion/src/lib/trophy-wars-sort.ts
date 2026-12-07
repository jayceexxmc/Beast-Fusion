import type { TrophyWarsForm } from './trophy-wars-engine';

export type TrophyWarsInventorySort = 'newest' | 'wins' | 'monochrome' | 'invaluable';

export type TrophyWarsInventoryChoice = {
  trophy_id: string;
  form: TrophyWarsForm;
  stockKey: string;
  label: string;
};

type TrophySortRecord = {
  id: string;
  name: string;
  created_at: string;
  acquired_at?: string;
};

type TrophyProgressRecord = {
  trophy_id: string;
  wins: number;
};

const formPriority: Record<TrophyWarsForm, number> = {
  monochrome: 0,
  invaluable: 1,
  gold: 2,
  standard: 3,
};

function timestamp(value: string | undefined) {
  const parsed = value ? Date.parse(value) : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

export function sortTrophyWarsInventoryChoices(
  choices: readonly TrophyWarsInventoryChoice[],
  trophies: readonly TrophySortRecord[],
  progress: readonly TrophyProgressRecord[],
  mode: TrophyWarsInventorySort,
): TrophyWarsInventoryChoice[] {
  const trophyById = new Map(trophies.map((trophy) => [trophy.id, trophy]));
  const winsById = new Map(progress.map((entry) => [entry.trophy_id, entry.wins]));

  return [...choices].sort((a, b) => {
    const aWins = winsById.get(a.trophy_id) ?? 0;
    const bWins = winsById.get(b.trophy_id) ?? 0;
    const aTrophy = trophyById.get(a.trophy_id);
    const bTrophy = trophyById.get(b.trophy_id);

    if (mode === 'wins') {
      const aFeatComplete = aWins >= 20;
      const bFeatComplete = bWins >= 20;
      if (aFeatComplete !== bFeatComplete) return Number(aFeatComplete) - Number(bFeatComplete);
      if (aWins !== bWins) return bWins - aWins;
    }
    if (mode === 'monochrome' || mode === 'invaluable') {
      const preferredForm = mode;
      const aPriority = a.form === preferredForm ? 0 : 1;
      const bPriority = b.form === preferredForm ? 0 : 1;
      if (aPriority !== bPriority) return aPriority - bPriority;
    }

    const aNewest = timestamp(aTrophy?.acquired_at) || timestamp(aTrophy?.created_at);
    const bNewest = timestamp(bTrophy?.acquired_at) || timestamp(bTrophy?.created_at);
    const newestFirst = bNewest - aNewest;
    if (newestFirst !== 0) return newestFirst;
    if (mode !== 'wins' && aWins !== bWins) return bWins - aWins;
    const nameOrder = (aTrophy?.name ?? a.label).localeCompare(bTrophy?.name ?? b.label);
    if (nameOrder !== 0) return nameOrder;
    return formPriority[a.form] - formPriority[b.form] || a.trophy_id.localeCompare(b.trophy_id);
  });
}
