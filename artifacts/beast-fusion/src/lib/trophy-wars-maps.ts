import bambooBraid from '@/assets/trophy-wars-maps/bamboo-braid.webp';
import eldertreeRing from '@/assets/trophy-wars-maps/elder-tree-ring.webp';
import hollowWoods from '@/assets/trophy-wars-maps/hollow-woods.webp';
import jungleTemple from '@/assets/trophy-wars-maps/jungle-temple.webp';
import ridgebackPines from '@/assets/trophy-wars-maps/ridgeback-pines.webp';
import sunpetalPlains from '@/assets/trophy-wars-maps/sunpetal-plains.webp';
import switchbackGorge from '@/assets/trophy-wars-maps/switchback-gorge.webp';
import twinForkFalls from '@/assets/trophy-wars-maps/twin-fork-falls.webp';

export const TROPHY_WARS_REALMS = [
  { id: 'forest', name: 'Forest Realm' },
  { id: 'desert', name: 'Desert Realm' },
  { id: 'ice', name: 'Ice Realm' },
  { id: 'sky', name: 'Sky Realm' },
  { id: 'sea', name: 'Sea Realm' },
  { id: 'island', name: 'Island Realm' },
  { id: 'earth', name: 'Earth Realm' },
] as const;

export type TrophyWarsRealm = typeof TROPHY_WARS_REALMS[number]['id'];

export const TROPHY_WARS_MAP_ART: Record<string, { name: string; image: string; realm: TrophyWarsRealm }> = {
  ridgeback: { name: 'Ridgeback Pines', image: ridgebackPines, realm: 'forest' },
  elder: { name: 'Eldertree Ring', image: eldertreeRing, realm: 'forest' },
  switchback: { name: 'Switchback Gorge', image: switchbackGorge, realm: 'forest' },
  twinfork: { name: 'Twin Fork Falls', image: twinForkFalls, realm: 'forest' },
  bamboo: { name: 'Bamboo Braid', image: bambooBraid, realm: 'forest' },
  jungle: { name: 'Jungle Temple', image: jungleTemple, realm: 'forest' },
  hollow: { name: 'Hollow Woods', image: hollowWoods, realm: 'forest' },
  sunpetal: { name: 'Sunpetal Plains', image: sunpetalPlains, realm: 'forest' },
};
