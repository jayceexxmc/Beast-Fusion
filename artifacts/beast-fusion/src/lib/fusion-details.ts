import type { CardRecord, ElementType } from './beast-db';
import { fusionIngredientElements } from './fusion-elements';
import { automaticFusionName } from './fusion-name';

/** Cosmetic defaults only; the server still validates traits and derives special Mythic elements. */
export function automaticFusionDetails(ingredients: CardRecord[], random = Math.random) {
  if (ingredients.length < 2 || ingredients.length > 3) throw new Error('Choose two or three ingredients first.');
  const name = automaticFusionName(ingredients);
  const power = Math.floor(random() * 11);
  const pool: ElementType[] = fusionIngredientElements(ingredients);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return { name, power, element: pool[0], secondaryElement: pool[1] ?? null,
    tertiaryElement: ingredients.length === 3 ? pool[2] ?? null : null };
}
