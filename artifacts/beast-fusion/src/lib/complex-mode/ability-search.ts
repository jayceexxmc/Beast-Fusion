import type { CardAbilityDefinition } from './rules';

export function complexAbilityMatchesQuery(
  ability: Pick<CardAbilityDefinition, 'name' | 'description'>,
  query: string,
): boolean {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const searchable = `${ability.name} ${ability.description}`.toLocaleLowerCase();
  return terms.every((term) => searchable.includes(term));
}
