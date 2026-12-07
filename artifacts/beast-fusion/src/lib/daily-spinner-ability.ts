import { ALL_COMPLEX_ABILITIES } from '@/lib/complex-mode/rules';

export function dailySpinnerCardAbility(abilityId: string | null | undefined) {
  if (!abilityId) return null;
  const ability = ALL_COMPLEX_ABILITIES.find((candidate) => candidate.id === abilityId);
  return ability ? { name: ability.name, description: ability.description } : null;
}
