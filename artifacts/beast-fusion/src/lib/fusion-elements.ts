import { cardElements, type CardRecord, type ElementType } from './beast-db';

export type FusionElements = { element: ElementType; secondaryElement: ElementType | ''; tertiaryElement: ElementType | '' };
export function fusionIngredientElements(ingredients: Pick<CardRecord, 'element' | 'secondary_element' | 'tertiary_element'>[]): ElementType[] {
  const pool = new Set(ingredients.flatMap(cardElements));
  return (['Air', 'Water', 'Earth'] as ElementType[]).filter(element => pool.has(element));
}
export function normalizeFusionElements(value: FusionElements, available: ElementType[], count: number): FusionElements {
  const element = available.includes(value.element) ? value.element : available[0] ?? 'Air';
  const secondaryElement = value.secondaryElement && available.includes(value.secondaryElement) && value.secondaryElement !== element ? value.secondaryElement : '';
  const tertiaryElement = count === 3 && secondaryElement && value.tertiaryElement && available.includes(value.tertiaryElement)
    && value.tertiaryElement !== element && value.tertiaryElement !== secondaryElement ? value.tertiaryElement : '';
  return { element, secondaryElement, tertiaryElement };
}
export function validFusionElements(value: FusionElements, available: ElementType[], count: number): boolean {
  if (count !== 2 && count !== 3) return false;
  const normalized = normalizeFusionElements(value, available, count);
  return available.includes(value.element) && normalized.element === value.element
    && normalized.secondaryElement === value.secondaryElement && normalized.tertiaryElement === value.tertiaryElement;
}
