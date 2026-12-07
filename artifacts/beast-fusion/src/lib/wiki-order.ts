export type WikiNamedEntry = { name: string };
export type WikiNamedCategory = { label: string };

const alphabetical = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: 'base' });

export function sortWikiEntries<T extends WikiNamedEntry>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => alphabetical(a.name, b.name));
}

export function sortWikiCategories<T extends WikiNamedCategory>(categories: readonly T[]): T[] {
  return [...categories].sort((a, b) => alphabetical(a.label, b.label));
}
