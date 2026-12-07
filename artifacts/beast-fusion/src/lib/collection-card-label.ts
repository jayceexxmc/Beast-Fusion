import { ALL_COMPLEX_ABILITIES } from '@/lib/complex-mode/rules';
import type { CardRecord } from '@/lib/beast-db';

type CardLabelFields = Pick<CardRecord, 'category' | 'complex_ability_id'>;

export function collectionCardTypeLabel(card: CardLabelFields, copies?: number | null): string {
  const showsAbility = card.category === 'Animal' || card.category === 'Fakimal';
  const ability = showsAbility && card.complex_ability_id
    ? card.complex_ability_id === 'none' ? 'No ability' : ALL_COMPLEX_ABILITIES.find((entry) => entry.id === card.complex_ability_id)?.name
      ?? card.complex_ability_id.replaceAll('_', ' ')
    : null;
  const copyCount = copies && copies > 1 ? ` ×${copies}` : '';
  return `${card.category}${ability ? ` · ${ability}` : ''}${copyCount}`;
}
