import assert from 'node:assert/strict';
import test from 'node:test';
import type { AuthShowcaseCard } from '@workspace/api-client-react';
import { pickAuthShowcaseCards } from '../lib/auth-catalog-background-cards';

test('the login backdrop uses the full unique animal pool when no Fusions are available', () => {
  const rarities: AuthShowcaseCard['rarity'][] = [
    ...Array(72).fill('common'),
    ...Array(32).fill('uncommon'),
    ...Array(20).fill('rare'),
    ...Array(12).fill('epic'),
    ...Array(4).fill('legendary'),
    ...Array(4).fill('mythical'),
  ];
  const animals = rarities.map((rarity, index) => ({
    id: `animal-${index}`,
    name: `Animal ${index}`,
    category: 'Animal',
    rarity,
    element: 'earth',
    power: index,
    image_url: `https://example.test/animal-${index}.webp`,
  } as AuthShowcaseCard));

  const picked = pickAuthShowcaseCards(animals);

  assert.equal(picked.length, 144);
  assert.equal(new Set(picked.map((card) => card.id)).size, 144);
});
