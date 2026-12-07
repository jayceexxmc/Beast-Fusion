export const FAKIMAL_ODDS_NUMERATOR = 7;
export const FAKIMAL_RESET_DENOMINATOR = 7777;

export function fakimalOddsLabel(denominator: number, numerator = FAKIMAL_ODDS_NUMERATOR) {
  return `${numerator}/${denominator.toLocaleString()}`;
}
