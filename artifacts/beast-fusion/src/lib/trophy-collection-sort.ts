export type TrophyCollectionSort = 'newest' | 'invaluable' | 'monochrome' | 'name';

export type TrophyCollectionSortItem = {
  id: string;
  name: string;
  created_at: string;
  acquired_at?: string | null;
  invaluable_quantity?: number;
  monochrome_quantity?: number;
};

function parsedTime(value: string | null | undefined) {
  if (!value) return 0;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : 0;
}

export function sortOwnedTrophies<T extends TrophyCollectionSortItem>(
  trophies: T[],
  sort: TrophyCollectionSort,
) {
  return [...trophies].sort((a, b) => {
    const byName = a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    if (sort === 'newest') {
      return parsedTime(b.acquired_at ?? b.created_at) - parsedTime(a.acquired_at ?? a.created_at) || byName;
    }
    if (sort === 'name') return byName;

    const aHasForm = (sort === 'invaluable' ? a.invaluable_quantity : a.monochrome_quantity) ?? 0;
    const bHasForm = (sort === 'invaluable' ? b.invaluable_quantity : b.monochrome_quantity) ?? 0;
    return Number(bHasForm > 0) - Number(aHasForm > 0) || byName;
  });
}
