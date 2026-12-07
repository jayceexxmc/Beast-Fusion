export type ComplexOutcomeCelebration = 'victory' | 'defeat';

export function complexOutcomeCelebrationDurationMs(outcome: ComplexOutcomeCelebration) {
  return outcome === 'victory' ? 6000 : 2000;
}
