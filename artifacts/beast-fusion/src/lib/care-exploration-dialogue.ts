import type { CareEvent } from './care-db';

const pick = <T,>(choices: readonly T[]): T => choices[Math.floor(Math.random() * choices.length)];

const coinStories: Array<(amount: number) => string> = [
  (amount) => `Your pet sniffed out a buried treasure pouch and found ${amount} coins.`,
  (amount) => `Beneath an old tree root, your pet uncovered a tiny chest with ${amount} coins.`,
  (amount) => `A trail of shiny beetles led your pet to a lost purse holding ${amount} coins.`,
  (amount) => `Your pet helped a traveling cart find its way and earned ${amount} coins.`,
  (amount) => `Inside a hollow stump, your pet discovered a forgotten cache of ${amount} coins.`,
];

const foodStories: Array<(amount: number) => string> = [
  (amount) => `Your pet found a sun-warmed patch of berries and brought home ${amount} food.`,
  (amount) => `A woodland picnic left behind a basket of ${amount} food for your pet to carry home.`,
  (amount) => `Your pet dug up crisp roots and gathered ${amount} food for the Care Den.`,
  (amount) => `Beside a clear stream, your pet found ${amount} food tucked safely under broad leaves.`,
  (amount) => `Your pet followed an acorn trail to a tasty stash and brought back ${amount} food.`,
];

const xpStories = [
  'A patient old tortoise showed your pet a clever trail trick.',
  'Your pet helped a lost traveler find the path and learned from the journey.',
  'A flock of birds taught your pet to read the wind.',
  'Your pet crossed a rocky ridge and returned more sure-footed.',
  "A quiet forest guardian shared a lesson your pet won't forget.",
] as const;

const cardStories = [
  'Your pet rescued a stranded animal beside the road and brought home a new Creature card.',
  'A shy creature followed your pet home after being guided out of the brambles. You earned its Creature card.',
  'Your pet helped a lost animal find its way back and welcomed a new Creature card to your collection.',
  'Your pet found a frightened animal near the trail, earned its trust, and brought home its Creature card.',
  'After sharing shelter through a storm, your pet returned with a new Creature card.',
] as const;

export function withCareExplorationDialogue(event: CareEvent): CareEvent {
  switch (event.kind) {
    case 'coins':
      return { ...event, message: pick(coinStories)(event.coins ?? 0) };
    case 'food':
      return { ...event, message: pick(foodStories)(event.food ?? 0) };
    case 'xp':
      return { ...event, message: pick(xpStories) };
    case 'card':
      return { ...event, message: (event.new_cards?.length ?? 0) > 1
         ? `Your pet guided new animal friends home and brought ${event.new_cards!.length} Creature cards back to your collection.`
        : pick(cardStories) };
    default:
      return event;
  }
}
