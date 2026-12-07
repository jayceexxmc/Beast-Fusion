// Small derivatives of 30 illustrated, active animals from the shared catalog.
// Bundled URLs work without runtime database queries or artwork signing.
const files = import.meta.glob('../assets/bot-avatars/*.webp', { eager: true, query: '?url', import: 'default' });
export const BOT_AVATAR_NAMES = [
  'Black-throated Magpie-Jay', 'Black-throated Mango', 'African Jacana', 'Barbary Partridge',
  'African Tree Toad', 'Black Flying Squirrel', 'Ameline Swiftlet', 'Bluebanded Goby',
  "Bradfield's Dwarf Gecko", 'Black Lemur', 'Ambilobe Dwarf Gecko', "Blanford's Rock Gecko",
  'Altai Snowcock', "Anna's Hummingbird", 'Brown Palm Civet', 'Barracuda',
  'Banded Lizard-fingered Gecko', 'Anatolian Shepherd Dog', 'African Cuckoo-hawk', 'Ainu Dog',
  'Andean Tinamou', 'American Cocker Spaniel', "Bedriaga's Plate-tailed Gecko", 'Bolivian Grass Mouse',
  "Alexander's Bush Squirrel", 'Augur Buzzard', 'Alpine Shrew', 'African Palm Civet',
  'Golden Hamster', "Angel's Madagascar Frog",
] as const;
export const BOT_AVATARS = Object.entries(files).sort(([a], [b]) => a.localeCompare(b))
  .map(([, imageUrl], index) => ({ imageUrl: imageUrl as string, name: BOT_AVATAR_NAMES[index] }));
if (BOT_AVATARS.length !== 30) throw new Error('The bot portrait pool must contain exactly 30 animal images.');

export function botAvatarFor(identity: string) {
  let hash = 2166136261;
  for (let i = 0; i < identity.length; i++) hash = Math.imul(hash ^ identity.charCodeAt(i), 16777619);
  return BOT_AVATARS[(hash >>> 0) % BOT_AVATARS.length];
}
