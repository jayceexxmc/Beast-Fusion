export type AvatarBorderStyle = { key: string; name: string; colors: [string, string, string]; animated?: boolean };
export type AvatarHatStyle = {
  key: string; name: string; symbol: string; scale?: number;
  imageUrl?: string | null; imagePath?: string | null;
  imageScale?: number; imageOffsetX?: number; imageOffsetY?: number;
  unlockLabel?: string;
};

/** Profile-only looks: independent of the reusable cosmetics assigned to creature cards. */
export const AVATAR_BORDER_STYLES: AvatarBorderStyle[] = [
  { key: 'aurora', name: 'Aurora Ribbon', colors: ['#4ce2bc', '#4f7cff', '#d66bff'], animated: true },
  { key: 'nebula', name: 'Nebula Drift', colors: ['#15164a', '#bc48e8', '#60d5ff'], animated: true },
  { key: 'galaxy', name: 'Galaxy Stars', colors: ['#261248', '#734de7', '#ffd87a'], animated: true },
  { key: 'solar-flare', name: 'Solar Flare', colors: ['#ffef58', '#ff7a35', '#d93268'], animated: true },
  { key: 'rainbow-prism', name: 'Rainbow Prism', colors: ['#ff5470', '#ffe456', '#54e6c4'], animated: true },
  { key: 'candy-swirl', name: 'Candy Swirl', colors: ['#ff5bc8', '#a979ff', '#55d9f2'], animated: true },
  { key: 'neon-arcade', name: 'Neon Arcade', colors: ['#63ff48', '#00cbff', '#fa43dd'], animated: true },
  { key: 'electric-reef', name: 'Electric Reef', colors: ['#25f2de', '#1478dd', '#a045f5'], animated: true },
  { key: 'dragonfire', name: 'Dragonfire', colors: ['#fa453d', '#ffbb3f', '#9a243e'], animated: true },
  { key: 'emberglow', name: 'Ember Glow', colors: ['#ffdf52', '#ff7433', '#ae2942'] },
  { key: 'lava-flow', name: 'Lava Flow', colors: ['#381b2e', '#fd512e', '#ffb62e'], animated: true },
  { key: 'ocean-current', name: 'Ocean Current', colors: ['#70f3ec', '#218cd8', '#273c9d'], animated: true },
  { key: 'tropical-tide', name: 'Tropical Tide', colors: ['#2be0b1', '#20a9dc', '#d8ee66'] },
  { key: 'glacier', name: 'Glacier Shard', colors: ['#e8ffff', '#66d6ed', '#5986df'] },
  { key: 'arctic-aurora', name: 'Arctic Aurora', colors: ['#e0fbff', '#80e9cb', '#8a9bff'], animated: true },
  { key: 'blossom', name: 'Blossom Festival', colors: ['#ff8eac', '#f2c4ff', '#ffd76f'] },
  { key: 'sakura', name: 'Sakura Petals', colors: ['#fd7bac', '#fff0f6', '#b580ed'] },
  { key: 'rose-gold', name: 'Rose Gold', colors: ['#ffd1b5', '#df8794', '#8f4d79'] },
  { key: 'rainbow-petal', name: 'Rainbow Petal', colors: ['#f76494', '#ffc94d', '#59d9b6'], animated: true },
  { key: 'verdant-vines', name: 'Verdant Vines', colors: ['#194b33', '#58c76b', '#b4e66e'] },
  { key: 'mossy-grove', name: 'Mossy Grove', colors: ['#304d37', '#8eb454', '#d5c77a'] },
  { key: 'emerald-crown', name: 'Emerald Crown', colors: ['#b6ffe0', '#10b978', '#087c71'] },
  { key: 'gold-rush', name: 'Gold Rush', colors: ['#fff3a0', '#ffbd32', '#bd7620'] },
  { key: 'silver-moon', name: 'Silver Moon', colors: ['#f8ffff', '#b8c8e2', '#7f80bd'], animated: true },
  { key: 'copper-coil', name: 'Copper Coil', colors: ['#ffe0ae', '#ce713d', '#784434'] },
  { key: 'opal-shimmer', name: 'Opal Shimmer', colors: ['#e0f8ff', '#fbade0', '#a5edc8'], animated: true },
  { key: 'hologram', name: 'Hologram Foil', colors: ['#5af6e2', '#ff70c5', '#ffe874'], animated: true },
  { key: 'starlight', name: 'Starlight', colors: ['#162447', '#839dff', '#fff0a0'] },
  { key: 'moonbeam', name: 'Moonbeam', colors: ['#e8ebff', '#b5a9ff', '#637dc1'] },
  { key: 'comet-trail', name: 'Comet Trail', colors: ['#ffe47a', '#ff9f59', '#8ddcf6'], animated: true },
  { key: 'meteor-shower', name: 'Meteor Shower', colors: ['#35265f', '#dc84ff', '#ffce67'], animated: true },
  { key: 'sunburst', name: 'Sunburst', colors: ['#fff4a3', '#ffb330', '#f56842'] },
  { key: 'thundercloud', name: 'Thundercloud', colors: ['#c8c9ff', '#6662bb', '#ffd54b'], animated: true },
  { key: 'jellyfish-glow', name: 'Jellyfish Glow', colors: ['#ff82e5', '#806cff', '#69eaff'], animated: true },
  { key: 'bioluminescence', name: 'Bioluminescence', colors: ['#112e61', '#31edcf', '#b7ff7b'], animated: true },
  { key: 'coral-reef', name: 'Coral Reef', colors: ['#ff8b67', '#f6559a', '#45d8ca'] },
  { key: 'butterfly-wing', name: 'Butterfly Wing', colors: ['#ffca62', '#ee56af', '#745ff2'] },
  { key: 'honeycomb', name: 'Honeycomb Gold', colors: ['#fff28c', '#efa932', '#b96628'] },
  { key: 'berry-burst', name: 'Berry Burst', colors: ['#ff80a8', '#c83d9b', '#714ed7'] },
  { key: 'cotton-candy', name: 'Cotton Candy', colors: ['#ff9fce', '#a6c3ff', '#b9f7f0'] },
  { key: 'twilight', name: 'Twilight', colors: ['#f085af', '#7152c7', '#243f91'] },
  { key: 'desert-sunset', name: 'Desert Sunset', colors: ['#ffe37a', '#f68d58', '#a7549c'] },
  { key: 'alpine-sky', name: 'Alpine Sky', colors: ['#ebfbff', '#8cc9e9', '#5377b6'] },
  { key: 'crystal-cave', name: 'Crystal Cave', colors: ['#e6d9ff', '#7d7cea', '#5ed9d1'], animated: true },
  { key: 'peacock', name: 'Peacock Plume', colors: ['#00ccb9', '#176fbb', '#a04dd3'] },
  { key: 'carnival', name: 'Carnival Lights', colors: ['#ff4d6d', '#ffe34e', '#3dd9b4'], animated: true },
  { key: 'confetti', name: 'Confetti Pop', colors: ['#ef4b9b', '#ffc53d', '#29bce4'], animated: true },
  { key: 'mystic-rune', name: 'Mystic Runes', colors: ['#2b225c', '#51d4ce', '#c767ed'] },
  { key: 'spirit-flame', name: 'Spirit Flame', colors: ['#b4ffbd', '#4cdaae', '#8079ef'], animated: true },
  { key: 'arctic-fox', name: 'Arctic Fox', colors: ['#f7fbff', '#91cced', '#8094c8'] },
];

export const AVATAR_HAT_STYLES: AvatarHatStyle[] = [
  { key: 'top-hat', name: 'Top Hat', symbol: '🎩' },
  { key: 'fedora', name: 'Fedora', symbol: '🤵' },
  { key: 'halo', name: 'Halo', symbol: '😇' },
  { key: 'horns', name: 'Little Horns', symbol: '👹' },
  { key: 'snapback', name: 'Snapback', symbol: '🧢' },
  { key: 'turtle', name: 'Tiny Turtle', symbol: '🐢' },
  { key: 'nest-egg', name: 'Bird Nest & Egg', symbol: '🪺🥚' },
  { key: 'crown', name: 'Royal Crown', symbol: '👑' },
  { key: 'flower-crown', name: 'Flower Crown', symbol: '🌼' },
  { key: 'wizard', name: 'Wizard Hat', symbol: '🧙' },
  { key: 'party-hat', name: 'Party Hat', symbol: '🥳' },
  { key: 'beanie', name: 'Cozy Beanie', symbol: '🧶' },
  { key: 'pirate', name: 'Pirate Hat', symbol: '🏴‍☠️' },
  { key: 'cowboy', name: 'Cowboy Hat', symbol: '🤠' },
  { key: 'deer-antlers', name: 'Deer Antlers', symbol: '🫎' },
  { key: 'headphones', name: 'Headphones', symbol: '🎧' },
  { key: 'rain-cloud', name: 'Rain Cloud', symbol: '🌧️' },
  { key: 'butterfly', name: 'Butterfly Clip', symbol: '🦋' },
  { key: 'chef', name: 'Chef Toque', symbol: '👨‍🍳' },
  { key: 'jester', name: 'Jester Cap', symbol: '🤹' },
  { key: 'propeller', name: 'Propeller Cap', symbol: '🚁' },
  { key: 'shell', name: 'Sea Shell', symbol: '🐚' },
  { key: 'sprout', name: 'Little Sprout', symbol: '🌱' },
  { key: 'starry-veil', name: 'Starry Veil', symbol: '🌟' },
  { key: 'birthday-party-hat', name: 'Birthday Party Hat', symbol: '🎂', unlockLabel: 'Birthday reward' },
];

export type PlayerAvatarAppearance = {
  user_id: string;
  username?: string | null;
  avatar_url: string | null;
  avatar_border: string | null;
  avatar_hat: string | null;
};

export function avatarInitials(username: string) {
  return username.replace(/\(.*?\)/g, '').trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toLocaleUpperCase() ?? '').join('') || '?';
}

export const isAvatarBorderKey = (key: string | null | undefined) => !!key && AVATAR_BORDER_STYLES.some((style) => style.key === key);
export const isAvatarHatKey = (key: string | null | undefined) => !!key && AVATAR_HAT_STYLES.some((style) => style.key === key);
