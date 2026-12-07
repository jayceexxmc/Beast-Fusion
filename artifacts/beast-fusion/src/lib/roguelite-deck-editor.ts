import { ALL_COMPLEX_ABILITIES_ALPHABETICAL, COMPLEX_DECK_RARITIES } from './complex-mode/rules';

export {
  createRogueliteDeckDraft,
  rogueliteDeckAdditionBlockReason,
  rogueliteDeckIssues,
  rogueliteRarityLimit,
  uniqueRogueliteCardIds,
  uniqueRogueliteSourceCards,
} from './roguelite-deck-rules';
export type { RogueliteDeckRuleCard } from './roguelite-deck-rules';

export type RogueliteEditorSortMode =
  | 'name'
  | 'rarity'
  | 'rarity-desc'
  | 'available'
  | 'in-deck'
  | 'type'
  | 'element'
  | 'ability';

type SortableRogueliteCard = {
  id: string;
  name: string;
  rarity: string;
  elements: string[];
  category?: string;
  complex_ability_id: string | null;
  run_copies?: number;
  run_modifier?: { power?: number; ability_id?: string; rarity?: string; elements?: string[] };
};

export function rogueliteRunUpgradeLabels(card: Pick<SortableRogueliteCard, 'rarity' | 'elements' | 'complex_ability_id' | 'run_modifier'>) {
  const modifier = card.run_modifier;
  if (!modifier) return [];

  const labels: string[] = [];
  const power = Math.trunc(modifier.power ?? 0);
  if (power > 0) labels.push(`+${power} Power upgrade${power === 1 ? '' : 's'}`);

  if (modifier.ability_id && modifier.ability_id !== card.complex_ability_id) {
    const abilityName = ALL_COMPLEX_ABILITIES_ALPHABETICAL.find((ability) => ability.id === modifier.ability_id)?.name
      ?? modifier.ability_id.replaceAll('_', ' ');
    labels.push(`Ability changed to ${abilityName}`);
  }

  if (modifier.rarity && modifier.rarity !== card.rarity) {
    const rarityName = modifier.rarity.replaceAll('_', ' ');
    labels.push(`Rarity upgraded to ${rarityName.charAt(0).toUpperCase()}${rarityName.slice(1)}`);
  }

  const addedElements = [...new Set(modifier.elements ?? [])].filter((element) => !card.elements.includes(element));
  if (addedElements.length) labels.push(`Added element${addedElements.length === 1 ? '' : 's'}: ${addedElements.join(' / ')}`);

  return labels;
}

function effectiveRarity(card: SortableRogueliteCard) {
  return card.run_modifier?.rarity ?? card.rarity;
}

function effectiveElements(card: SortableRogueliteCard) {
  return [...new Set([...card.elements, ...(card.run_modifier?.elements ?? [])])];
}

function effectiveAbility(card: SortableRogueliteCard) {
  return card.run_modifier?.ability_id ?? card.complex_ability_id ?? '';
}

export function sortRogueliteEditorCards<T extends SortableRogueliteCard>(
  cards: readonly T[],
  sort: RogueliteEditorSortMode,
  selectedCounts: Readonly<Record<string, number>>,
) {
  const abilityNames = new Map<string, string>(ALL_COMPLEX_ABILITIES_ALPHABETICAL.map((ability) => [ability.id, ability.name]));
  return [...cards].sort((left, right) => {
    let comparison = 0;
    if (sort === 'rarity' || sort === 'rarity-desc') {
      comparison = COMPLEX_DECK_RARITIES.indexOf(effectiveRarity(left) as typeof COMPLEX_DECK_RARITIES[number])
        - COMPLEX_DECK_RARITIES.indexOf(effectiveRarity(right) as typeof COMPLEX_DECK_RARITIES[number]);
      if (sort === 'rarity-desc') comparison *= -1;
    } else if (sort === 'available') {
      const leftAvailable = selectedCounts[left.id] ? 0 : 1;
      const rightAvailable = selectedCounts[right.id] ? 0 : 1;
      comparison = rightAvailable - leftAvailable;
    } else if (sort === 'in-deck') {
      comparison = (selectedCounts[right.id] ?? 0) - (selectedCounts[left.id] ?? 0);
    } else if (sort === 'type') {
      comparison = (left.category ?? 'Animal').localeCompare(right.category ?? 'Animal');
    } else if (sort === 'element') {
      comparison = (effectiveElements(left)[0] ?? '').localeCompare(effectiveElements(right)[0] ?? '');
    } else if (sort === 'ability') {
      comparison = (abilityNames.get(effectiveAbility(left)) ?? effectiveAbility(left))
        .localeCompare(abilityNames.get(effectiveAbility(right)) ?? effectiveAbility(right));
    }
    return comparison || left.name.localeCompare(right.name);
  });
}
