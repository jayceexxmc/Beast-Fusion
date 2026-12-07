import type { CardRecord } from './beast-db';

export function automaticFusionName(ingredients: Pick<CardRecord, 'name'>[]) {
  const words = ingredients.map(card => card.name.replace(/[^a-zA-Z ]/g, '').trim().split(/\s+/).pop() || 'Beast');
  const blend = words.map((word, index) => index === 0
    ? word.slice(0, Math.max(2, Math.ceil(word.length / 2)))
    : word.slice(Math.floor(word.length / 2)).toLowerCase()).join('');
  const name = blend.slice(0, 32);
  return name ? name[0].toUpperCase() + name.slice(1) : name;
}
