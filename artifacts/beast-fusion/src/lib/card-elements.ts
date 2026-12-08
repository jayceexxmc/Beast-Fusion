export type ElementType = 'Air' | 'Water' | 'Earth';

export type CardElementSource = {
  element: ElementType;
  secondary_element?: ElementType | null;
  tertiary_element?: ElementType | null;
};

export function cardElements(card: CardElementSource): ElementType[] {
  return [...new Set([card.element, card.secondary_element, card.tertiary_element].filter(Boolean))] as ElementType[];
}
