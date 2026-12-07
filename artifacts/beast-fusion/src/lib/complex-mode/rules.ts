export const COMPLEX_RARITIES = [
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
  'mythical',
] as const;
export type ComplexStandardRarity = typeof COMPLEX_RARITIES[number];
export type ComplexRarity = ComplexStandardRarity | 'one_of_one';
export const COMPLEX_DECK_RARITIES = [...COMPLEX_RARITIES, 'one_of_one'] as const satisfies readonly ComplexRarity[];
export const COMPLEX_MYTHICAL_DECK_LIMIT = 2;

export const COMPLEX_RARITY_DICE_COUNT: Record<ComplexStandardRarity, number> = {
  common: 1,
  uncommon: 2,
  rare: 3,
  epic: 4,
  legendary: 5,
  mythical: 6,
};

export function complexPowerPotentialLabel(rarity: ComplexRarity): string {
  if (rarity === 'one_of_one') return 'Random 3–6D4 (12–24 Max)';
  const diceCount = COMPLEX_RARITY_DICE_COUNT[rarity];
  return `${diceCount}D4 (${diceCount * 4} Max)`;
}

export const COMPLEX_ELEMENTS = ['Air', 'Water', 'Earth'] as const;
export type ComplexElement = typeof COMPLEX_ELEMENTS[number];
export const COMPLEX_LANES = ['left', 'middle', 'right'] as const;
export type ComplexLaneId = typeof COMPLEX_LANES[number];

export type CardAbilityDefinition = {
  id: string;
  name: string;
  description: string;
  deckLimit?: number;
  laneLimit?: number;
  fakimalOnly?: boolean;
};

export const COMPLEX_NO_ABILITY_ID = 'none' as const;
export type ComplexCardAbilityId = ComplexAbilityId | typeof COMPLEX_NO_ABILITY_ID;

export const COMPLEX_ABILITIES = [
  { id: 'herd', name: 'Herd', description: 'Beginning at the end of the turn after this card is played, create one copy in an open slot in this lane each turn. Copies have no ability and gain +1 Power per copy created. Mythical copies gain +2 Power per copy created.' },
  { id: 'pack_leader', name: 'Pack Leader', description: 'Your lane total gains +5 for each occupied slot beyond your side’s original four. Mythical Pack Leaders also gain +5 for every lane where your side fills all four original slots; the bonus goes away when a card leaves or is destroyed.' },
  { id: 'allogenic', name: 'Burrow', description: 'When revealed, add one slot to either side of this lane, chosen by this card’s controller. Mythical Burrow adds two slots. If slots are added to your side, you may immediately play another card into one if you have an action available.' },
  { id: 'hoard', name: 'Hoard', description: 'Double all Power changes to your cards in this lane. If this Hoard is Mythic, only double Power gains.', deckLimit: 1 },
  { id: 'nullified', name: 'Nullifier', description: 'When played, choose a revealed enemy card in this lane. When revealed, nullify its ability.' },
  { id: 'sprayer', name: 'Sprayer', description: 'When revealed, reduce each enemy card in this lane by 1–2 Power. Mythical Sprayers reduce them by 1–4.' },
  { id: 'grouper', name: 'Grouper', description: 'At the end of each turn, adjust this card by +2 Power for each other allied card in this lane. Mythical Groupers gain +3 per ally.' },
  { id: 'devour', name: 'Devour', description: 'Destroy the weakest allied card in this lane and gain +4 Power. Mythical Devour gains half that card’s Power, rounded down.' },
  { id: 'consumer', name: 'Consumer', description: 'When revealed, gain the combined Base Power of destroyed friendly cards. Mythics gain the Power of all destroyed cards.', deckLimit: 1 },
  { id: 'protector', name: 'Protector', description: 'Friendly cards in this lane cannot be destroyed while protection is active. Only Mythical Protectors have reveal priority.' },
  { id: 'brooder', name: 'Brooder', description: 'When revealed, choose a side of this lane to receive a 1-Power Egg if a slot is open. Mythical Brooders create up to two Eggs.' },
  { id: 'klepto', name: 'Klepto', description: 'Steal a random 2–4 Power from an enemy card in this lane and add the amount stolen to this card. Mythical cards steal 2–6.' },
  { id: 'mimicry', name: 'Mimicry', description: 'Copy the ability of the last card you played and trigger it twice. If Mimicry is your first card, it has nothing to copy.', laneLimit: 1 },
  { id: 'thanatosis', name: 'Thanatosis', description: 'On reveal, keep this card’s Power and become immune to Power changes. After reveal, gain +1 Power at end of turn, or +2 if Mythical.' },
  { id: 'autotomy', name: 'Autotomy', description: 'When this card would lose Power, redirect the negative amount to a token on the enemy side of this lane. Mythical Autotomy tokens cannot be healed, moved, removed from the board, or destroyed.' },
  { id: 'batesian_mimicry', name: 'Batesian Mimicry', description: 'Remain unrevealed until game end; gain +1 Power for each turn unrevealed. Mythical cards gain +2 each turn.' },
  { id: 'decoy', name: 'Decoy', description: 'Enemy abilities in this lane target this card when it is eligible. Unrevealed cards remain untargetable. Mythical Decoys cannot be nullified.' },
  { id: 'healer', name: 'Healer', description: 'Remove all negative Power from an allied card, then grant it +2 bonus Power. Mythical Healers affect every eligible ally in this lane.' },
  { id: 'forager', name: 'Forager', description: 'Randomly gain +1 to +2 Power each turn, or +1 to +3 if Mythical. If destroyed, the card that destroyed this one absorbs its Power.' },
  { id: 'crusher', name: 'Crusher', description: 'When revealed, destroy one random eligible enemy card in this lane with equal or less Current Power than this card. Mythical Crushers destroy the strongest eligible enemy on the field, regardless of its Power.' },
  { id: 'pack', name: 'Pack', description: 'Create one copy in an open slot on your side of this lane. Mythical Packs create two copies if possible. If a regular Pack is nullified, its copies disappear; Mythical copies remain.' },
  { id: 'leech', name: 'Leech', description: 'At the end of each turn, steal 1–2 Power from a random eligible enemy in this lane. Mythical cards steal 1–4.' },
  { id: 'farmer', name: 'Farmer', description: 'At the end of each turn, while in hand or on the field, randomly gain +2 Power or lose 1 Power. Mythical Farmers instead gain +1 or +3 Power.' },
  { id: 'zombificate', name: 'Zombificate', description: 'Limit 1 per deck and lane. Steal an enemy card in this lane and move it to your side. Non-Mythical cards halve its Current Power; Mythical cards keep its Current Power.', deckLimit: 1, laneLimit: 1 },
  { id: 'torpor', name: 'Torpor', description: 'Convert negative Power afflictions into positive Power gains of the same magnitude.' },
  { id: 'poisonous', name: 'Poisonous', description: 'When revealed, steal 1 Power from every other card in this lane. Mythical cards steal 2 Power from each.' },
  { id: 'commander', name: 'Commander', description: 'Play one additional card this turn. If this card is Mythical, instead play two cards for free next turn.' },
  { id: 'pronking', name: 'Pronking', description: 'Jump to a different lane once per turn. Gain +1 Power when it moves, or +2 if Mythical.' },
  { id: 'traveler', name: 'Traveler', description: 'At end of turn, move to an available lane your side is not already winning. Never enter a Lowest Wins lane. Mythical Travelers gain +2 Power when they move.' },
  { id: 'blast', name: 'Blast', description: 'Deal 2–5 Power damage to a random eligible enemy in this lane. Mythical Blast deals 3–6 and has a 55% chance to chain another hit; the chain stops after the first failed chance and can hit the same enemy again.' },
  { id: 'supporter', name: 'Supporter', description: 'Allied cards sharing this lane, including this card, gain +1 to +3 Power. Mythical Supporters grant +2 to +4.' },
  { id: 'rally', name: 'Rally', description: 'While this card is active on the field, all allied cards with no ability gain +3 Power. Multiple active Rally cards stack.', deckLimit: 2 },
  { id: 'eco_builder', name: 'Eco Builder', description: 'When revealed, change this lane factor to another factor, avoiding a second rarity-restricted lane. Mythical Eco Builders let you choose from a searchable, alphabetical list with full descriptions.' },
  { id: 'carrion', name: 'Carrion', description: 'Gain +2 Power for every card destroyed throughout the game. Mythical Carrion gains +3 each time.' },
  { id: 'immune', name: 'Immune', description: 'This card’s Power cannot be changed by positive or negative effects, including Hoard.' },
  { id: 'overclock', name: 'Overclock', description: 'Double this card’s Power for this turn, then destroy it at end of turn. Mythical Overclock has a 50% chance to survive.' },
  { id: 'phase', name: 'Phase', description: 'Ignore lane-factor placement restrictions, including Heavyweight Lane’s extra action cost. Movement penalties still apply. Mythical Phase cards cannot be destroyed.' },
  { id: 'vampiric', name: 'Vampiric', description: 'Whenever an enemy card in this lane loses Power, permanently gain half that loss, rounded up. Mythical Vampirics gain the full loss from enemies anywhere on the field.' },
  { id: 'sentry', name: 'Sentry', description: 'Enemy cards cannot move into or out of this lane while Sentry is active. Mythical Sentry also prevents the enemy from playing more cards here than you have.' },
  { id: 'catalyst', name: 'Catalyst', description: 'Activate once per card per battle. When destroyed, choose a lane and trigger your active allied abilities there again. Mythical Catalysts can instead be tapped while active to choose a lane.' },
  { id: 'mirage', name: 'Mirage', description: 'Limit 1 per deck. Copy the Power of your last played card when played. Stay disguised until revealed or damaged; damage returns this card to its original Power.', deckLimit: 1 },
  { id: 'resonant', name: 'Resonant', description: 'At end of turn, gain +3 Power if you control at least one card in all three lanes. Mythical cards gain +5.' },
  { id: 'synergy_link', name: 'Synergy Link', description: 'At end of turn, gain +2 Power for each allied card in this lane sharing an element, and lose the bonus if it stops matching. Mythical cards gain or lose 3 per match.' },
  { id: 'submerged', name: 'Submerged', description: 'On reveal, this card cannot be targeted or destroyed that turn. If you play no card in this lane on your next turn, gain +4 Power, or +6 if Mythical.' },
  { id: 'geyser', name: 'Geyser', description: 'Limit 2 per deck. When revealed, move a random eligible enemy card to a random open slot in another lane.', deckLimit: 2 },
  { id: 'overburden', name: 'Overburden', description: 'Each enemy card in this lane loses 1 Power for each enemy slot filled here. Mythical cards apply −2 Power per filled slot.' },
  { id: 'tithe', name: 'Tithe', description: 'Limit 4 per deck. At end of turn, transfer 1–2 Power to your highest-Power non-Tithe card in hand. Mythical cards transfer 1–4.', deckLimit: 4 },
  { id: 'reclaim', name: 'Reclaim', description: 'When destroyed, return this card to your hand with +2 Power. Mythical cards return with +4. This can happen repeatedly, including in Dead Zone.' },
  { id: 'spike_trap', name: 'Spike Trap', description: 'When revealed, the next enemy card played in this lane receives −2 Power. Mythical cards deal −4.' },
  { id: 'magnetize', name: 'Magnetize', description: 'When revealed, pull one random allied card from another lane into an open slot here. That card gains +2 Power, or +3 if this card is Mythical.' },
  { id: 'overgrowth', name: 'Overgrowth', description: 'If your side is full at end of turn, grant all allied cards in this lane +1 Power. Mythical cards grant +2.' },
  { id: 'ambusher', name: 'Ambusher', description: 'Gain +3 Power if an enemy card was revealed earlier this turn. Mythical Ambushers gain +5 for each enemy card revealed this turn.' },
  { id: 'berserk', name: 'Berserk', description: 'Gain +2 Power whenever another allied card here is destroyed. Mythical Berserk gains +3 and has a 50% chance to destroy a random card in this lane. Cannot be destroyed by allied cards.' },
  { id: 'reinforcer', name: 'Reinforcer', description: 'When revealed, grant +1–2 Power to each allied card in an adjacent lane. Mythical Reinforcers grant +1–3.' },
  { id: 'opportunist', name: 'Opportunist', description: 'Whenever an enemy card is played in this lane, gain a random +1 or +2 Power. Mythical Opportunists gain +2 or +3.' },
  { id: 'blood_pact', name: 'Blood Pact', description: 'Lose a random 1–3 Power to grant each other allied card in this lane +1–3 Power. Mythical Blood Pact cards grant +1–4.' },
  { id: 'predator', name: 'Predator', description: 'Gain +2 Power for each lower-Power enemy in this lane when revealed, and whenever one is played or moved here. Mythical cards gain +3 each.' },
  { id: 'shell', name: 'Shell', description: 'At the end of each turn when no lane factor or enemy ability targeted this card, gain 1–2 Power. Mythical cards gain 1–4.' },
  { id: 'thick_skin', name: 'Thick Skin', description: 'Reduce Power damage dealt to allied cards in this lane by 2. The first time each turn this reduces damage, gain +1–3 Power, or +1–4 if Mythical.' },
  { id: 'intimidate', name: 'Intimidate', description: 'When revealed, the highest-Power enemy card in this lane loses 2–4 Power, or 2–6 if this card is Mythical.' },
  { id: 'pack_hunter', name: 'Pack Hunter', description: 'Gain +2 Power for each other allied Pack Hunter in this lane. Mythical Pack Hunters grant +3 Power each.' },
  { id: 'lone_hunter', name: 'Lone Hunter', description: 'If this is the only card on your side of the lane, gain +2–4 Power, or +3–6 if Mythical. Double that gain if the enemy has only one revealed card in this lane as well.' },
  { id: 'colony', name: 'Colony', description: 'When revealed, gain +1 Power for every allied card on the board. Mythical Colonies gain +2 per ally.' },
  { id: 'alpha', name: 'Alpha', description: 'Other allied cards in this lane gain +3 Power while this card has the highest Power on your side. Mythical Alpha grants +4.' },
  { id: 'ambush', name: 'Bamboozle', description: 'If revealed after an enemy card in this lane, deal 2–4 Power damage to that enemy. Mythical Bamboozle deals 2–5 to revealed enemies played earlier this turn in this or an adjacent lane.' },
  { id: 'pursuit', name: 'Pursuit', description: 'When an enemy moves out of this lane, gain +3 Power, or +4 if Mythical. On your next turn, you may move this card to that lane.' },
  { id: 'scavenge', name: 'Scavenge', description: 'When an enemy card is destroyed anywhere, gain +1–2 Power. Mythical cards gain +1–3.' },
  { id: 'camouflage', name: 'Camouflage', description: 'The first enemy ability that would target this card each turn fails. Gain +2 Power when this succeeds, or +3 if Mythical.' },
  { id: 'escape_artist', name: 'Escape Artist', description: 'The first time this card would be destroyed, move it to a random open slot in another lane instead. Mythical Escape Artists do this every time.' },
  { id: 'regenerate', name: 'Regenerate', description: 'The first time this card is destroyed, return it to your hand with its Base Power. Mythical cards return with twice their Base Power.' },
  { id: 'venomous', name: 'Venomous', description: 'When revealed, choose a random enemy in this lane. At end of every turn, it loses 1–2 Power, or 1–3 if this card is Mythical.' },
  { id: 'toxic', name: 'Toxic', description: 'Whenever an enemy in this lane loses Power, it loses 1 additional Power. Mythical cards deal 2 additional Power damage.' },
  { id: 'sting', name: 'Sting', description: 'When revealed, deal 1–3 Power damage to a random enemy in this lane. Mythical cards deal 2–6.' },
  { id: 'agile', name: 'Agile', description: 'This card costs no play actions. Limit 2 per deck.', deckLimit: 2 },
  { id: 'migratory', name: 'Migratory', description: 'At the end of every turn, move to the lowest-Power lane other than a Lowest Wins lane, if possible. Gain +1 Power when moving, or +3 if Mythical.' },
  { id: 'territorial', name: 'Territorial', description: '50% chance to gain +1 Power whenever an enemy is played in this lane or an adjacent lane. Mythical cards have a 70% chance.' },
  { id: 'trample', name: 'Trample', description: 'When revealed, every enemy card in this lane loses 1 Power. Mythical Trample hits all revealed enemies on the field for 1–2 Power.' },
  { id: 'massive', name: 'Massive', description: 'Gain +4 Power if played on Turn 5 or later. Mythical cards gain +8.' },
  { id: 'heavy', name: 'Heavy', description: 'Limit 1 per lane per player. Gain +5 Power, or +6 if Mythical, but this card cannot move between lanes.', laneLimit: 1 },
  { id: 'soar', name: 'Soar', description: 'On your next turn, you may move one allied card from this lane to another lane. Mythical Soar can move cards every turn.' },
  { id: 'dive', name: 'Dive', description: 'At the end of each turn, move to a random available lane containing a Water card. Gain +2 Power whenever this card moves, or +3 if Mythical.' },
  { id: 'inflate', name: 'Inflate', description: 'Whenever any card ability would target this card, gain +3 Power instead, including allied abilities. Mythical Inflate gains +4.' },
  { id: 'play_dead', name: 'Play Dead', description: 'The first time this card would be destroyed, set its Power to 0 instead. At the end of each later turn, gain +3 Power, or +4 if Mythical.' },
  { id: 'zap', name: 'Zap', description: 'When revealed, a random enemy card in this lane loses 1–4 Power. Mythical Zap hits 1–3 revealed enemies anywhere for 2–4 Power each.' },
  { id: 'echolocation', name: 'Echolocation', description: 'Next turn after this card is played, show where your opponent will play their cards. You cannot play cards until they lock their turn. Enemy cards stay hidden.' },
  { id: 'lickback', name: 'LickBack', description: 'When this card is destroyed or permanently loses Power, deal 2 Power damage to a random revealed enemy card in this lane. Mythical Lickback hits every enemy in the lane.' },
  { id: 'vore', name: 'Vore', description: 'When revealed, destroy all other allied cards in this lane and add their Current Power to this card. Mythical Vore has a 33% chance to spit one destroyed ally back into the lane.' },
  { id: 'resurrect', name: 'Resurrect', description: 'When revealed, revive the last allied card destroyed last turn into this lane if there is room.' },
  { id: 'execution', name: 'Execution', description: 'The next card you play after this is destroyed, this gains Power equal to its rarity tier: +1 Common through +6 Mythical. Mythical Execution doubles the amount.' },
  { id: 'shove', name: 'Shove', description: 'When revealed, move all cards in this lane one lane to the right when possible. Gain +1 Power for each card that moves, or +2 if Mythical.' },
] as const satisfies readonly CardAbilityDefinition[];

export const FAKIMAL_ABILITIES = [
  { id: 'freeze', name: 'Freeze', description: 'On reveal, freeze a random enemy card in this lane until the match ends. Frozen cards cannot move, be destroyed, or gain or lose Power. If no enemy card is present, this ability has no effect.', fakimalOnly: true },
  { id: 'nip_the_bud', name: 'Nip the Bud', description: 'Destroy a hidden enemy in this lane. If successful, gain +4 Power.', fakimalOnly: true },
  { id: 'tidal_splash', name: 'Tidal Splash', description: 'When played, randomly move up to two enemies in this lane to other lanes, even if hidden, or gain +1–3 Power for every enemy here.', fakimalOnly: true },
  { id: 'eruption', name: 'Eruption', description: 'When played, randomly select five cards on the field. Allies gain +1–3 Power and enemies lose 1–4 Power.', fakimalOnly: true },
  { id: 'puff_away', name: 'Puff Away', description: 'Starting next turn, this card may move to another lane once per turn. When it moves, gain +1–3 Power and has a 20% chance to leave a no-ability clone with equal Power in its previous slot.', fakimalOnly: true },
  { id: 'starry_way', name: 'Starry Way', description: 'Whenever an allied card moves, it gains +1–3 Power.', fakimalOnly: true },
  { id: 'assimilation', name: 'Assimilation', description: 'When played, steal an enemy card in this lane. When this card is destroyed, the stolen card has a 50% chance to return to its owner or be destroyed.', fakimalOnly: true },
  { id: 'possession', name: 'Possession', description: 'When played, steal a random enemy card and transform into its exact clone. If destroyed, return the enemy card at half Power and return Phasmos to this lane with no ability and half that Power.', fakimalOnly: true },
  { id: 'big_step', name: 'Big Step', description: 'Starting next turn, this card may move once per turn. Moving left gives all allies +1 Power; moving middle may place a random card from either hand here; moving right gives enemies there −1 Power.', fakimalOnly: true },
  { id: 'kings_decree', name: "King's Decree", description: 'Cards cannot be played in this lane unless their Power is higher than this card’s.', fakimalOnly: true },
  { id: 'stardust', name: 'Stardust', description: 'Give +1 Power to two random cards on the field. This card gains +1 Power for each successful gain it grants.', fakimalOnly: true },
  { id: 'kamoflauge', name: 'Kamoflauge', description: 'This ability is hidden from enemies until first targeted. Enemy abilities that target this card are reflected back at the enemy instead.', fakimalOnly: true },
  { id: 'grav_shift', name: 'Grav Shift', description: 'Move all enemies in this lane to another random lane. Each card moved has a 25% chance to activate its ability again.', fakimalOnly: true },
  { id: 'beam_blast', name: 'Beam Blast', description: 'When played, reveal hidden cards in this lane. Gain +2–6 Power for each card revealed.', fakimalOnly: true },
  { id: 'wind_slicer', name: 'Wind Slicer', description: 'This card can move twice. Its first move deals −3 Power to a random enemy; its second move deals −5 Power to a random enemy.', fakimalOnly: true },
  { id: 'comet_strike', name: 'Comet Strike', description: 'When this card is revealed, randomly deal 0, −1, or −2 damage to all revealed cards on the field. Hidden cards are unaffected.', fakimalOnly: true },
] as const satisfies readonly CardAbilityDefinition[];

export type ComplexAbilityId =
  | typeof COMPLEX_ABILITIES[number]['id']
  | typeof FAKIMAL_ABILITIES[number]['id'];
export const ALL_COMPLEX_ABILITIES = [...COMPLEX_ABILITIES, ...FAKIMAL_ABILITIES] as const;
export const FAKIMAL_ONLY_ABILITY_IDS = new Set<string>(FAKIMAL_ABILITIES.map((ability) => ability.id));
export const COMPLEX_ABILITIES_ALPHABETICAL = [...COMPLEX_ABILITIES]
  .sort((left, right) => left.name.localeCompare(right.name));
export const FAKIMAL_ABILITIES_ALPHABETICAL = [...FAKIMAL_ABILITIES]
  .sort((left, right) => left.name.localeCompare(right.name));
export const ALL_COMPLEX_ABILITIES_ALPHABETICAL = [...ALL_COMPLEX_ABILITIES]
  .sort((left, right) => left.name.localeCompare(right.name));

export type LaneFactorDefinition = {
  id: string;
  name: string;
  description: string;
  rarityRestriction?: ComplexRarity;
};

export const COMPLEX_LANE_FACTORS = [
  { id: 'common_only', name: 'Common Only', description: 'Only Common cards may be played in this lane.', rarityRestriction: 'common' },
  { id: 'double_negative', name: '2x Negative', description: 'Negative Power debuffs applied in this lane are doubled.' },
  { id: 'no_abilities', name: 'No Abilities', description: 'Abilities of cards played in this lane cannot trigger; abilities resolving from a player’s hand are unaffected.' },
  { id: 'per_turn_plus_one', name: '+1 Per Turn', description: 'All cards in this lane gain +1 Power at end of turn.' },
  { id: 'lowest_wins', name: 'Lowest Wins', description: 'The lower total Power wins among occupied sides. If only one side has cards, that side wins; an empty lane is a tie.' },
  { id: 'only_five_turns', name: 'Only 5 Turns', description: 'The match ends immediately after Turn 5.' },
  { id: 'water_plus_two', name: 'Water +2', description: 'Water cards gain +2 Base Power in this lane.' },
  { id: 'air_plus_two', name: 'Air +2', description: 'Air cards gain +2 Base Power in this lane.' },
  { id: 'earth_plus_two', name: 'Earth +2', description: 'Earth cards gain +2 Base Power in this lane.' },
  { id: 'hidden_lane', name: 'Hidden Lane', description: 'Cards stay unrevealed until game end; abilities trigger when revealed then.' },
  { id: 'one_card_only', name: '1 Card Only', description: 'Each player may have at most one card on their side of this lane.' },
  { id: 'turn_seven', name: 'Turn 7', description: 'Adds one extra turn; players may play up to three cards. Multiple factors add only one turn.' },
  { id: 'random_power', name: 'Random Power', description: 'When revealed here, reroll Base Power using a random 1d4 to 5d4 formula.' },
  { id: 'dead_zone', name: 'Dead Zone', description: 'The first card played here is destroyed by each player.' },
  { id: 'mirror_hall', name: 'Mirror Hall', description: 'Each player’s first card played here is mirrored to the opponent’s side as a copy with matching Power and stats, but no ability.' },
  { id: 'bountiful', name: 'Bountiful', description: 'Playing here draws one extra card at the start of the next turn.' },
  { id: 'quicksand', name: 'Quicksand', description: 'All cards here lose 1 Power at end of turn.' },
  { id: 'high_ground', name: 'High Ground', description: 'Filling all four original slots grants your cards here +3 permanent Power.' },
  { id: 'elemental_nexus', name: 'Elemental Nexus', description: 'Doubles Elemental Resonance from +1 to +2.' },
  { id: 'overcrowded', name: 'Overcrowded', description: 'Adds one card slot to each side of this lane.' },
  { id: 'no_entry', name: 'Rough Entry', description: 'Moving a card into or out of this lane costs that card 2 Power.' },
  { id: 'volcanic_vent', name: 'Volcanic Vent', description: 'At end of Turn 3, all cards here take 2 Power damage.' },
  { id: 'high_tide', name: 'High Tide', description: 'Cards played here automatically gain the Water element.' },
  { id: 'unstable_ground', name: 'Unstable Ground', description: 'At the end of the randomly selected turn shown at match start, cards randomly move to either other lane if a valid open slot exists.' },
  { id: 'vault', name: 'Vault', description: 'Cards here cannot be destroyed by abilities.' },
  { id: 'equalizer', name: 'Splitter', description: 'At the end of Turn 5, randomly redistribute the combined Power of eligible cards in this lane between them. Frozen and Immune cards are unchanged.' },
  { id: 'sanctuary', name: 'Sanctuary', description: 'Cards here are immune to negative Power afflictions.' },
  { id: 'double_tap', name: 'Double Tap', description: 'When Revealed abilities trigger twice in this lane.' },
  { id: 'heavyweight_lane', name: 'Heavyweight Lane', description: 'Playing a card here costs two play actions.' },
  { id: 'no_play', name: 'No Play', description: 'Cards cannot be played directly from hand into this lane.' },
  { id: 'uncommon_zone', name: 'Uncommon Zone', description: 'Only Uncommon cards may be played in this lane.', rarityRestriction: 'uncommon' },
  { id: 'rare_realm', name: 'Rare Realm', description: 'Only Rare cards may be played in this lane.', rarityRestriction: 'rare' },
  { id: 'epic_citadel', name: 'Epic Citadel', description: 'Only Epic cards may be played in this lane.', rarityRestriction: 'epic' },
  { id: 'legendary_spire', name: 'Legendary Spire', description: 'Only Legendary cards may be played in this lane.', rarityRestriction: 'legendary' },
  { id: 'mythic_sanctuary', name: 'Mythic Sanctuary', description: 'Only Mythic cards may be played in this lane.', rarityRestriction: 'mythical' },
  { id: 'volatile_terrain', name: 'Volatile Terrain', description: 'At end of each turn, the highest-Power card on each side loses 2 Power.' },
  { id: 'crystal_cavern', name: 'Crystal Cavern', description: 'Cards here with 7 or less Current Power gain +7 Power.' },
  { id: 'cursed_ground', name: 'Cursed Ground', description: 'Cards enter this lane with -2 Power.' },
  { id: 'frozen_wasteland', name: 'Frozen Wasteland', description: 'After Turn 3, cards cannot be played here or moved into or out of this lane.' },
  { id: 'treasure_grounds', name: 'Treasure Grounds', description: 'The first card each player plays here gains +4 permanent Power.' },
  { id: 'free_eden', name: 'Free Eden', description: 'Cards played here cost no play actions.' },
  { id: 'stampede', name: 'Stampede', description: 'The side with the most cards in this lane wins it, regardless of Power.' },
  { id: 'fenced_off', name: 'Fenced Off', description: 'Cards cannot be played from hand into this lane. They may only enter by moving from another lane.' },
] as const satisfies readonly LaneFactorDefinition[];

export const COMPLEX_LANE_FACTORS_ALPHABETICAL = [...COMPLEX_LANE_FACTORS]
  .sort((first, second) => first.name.localeCompare(second.name));

export type ComplexLaneFactorId = typeof COMPLEX_LANE_FACTORS[number]['id'];

export function complexAbility(id: ComplexAbilityId) {
  return ALL_COMPLEX_ABILITIES.find((ability) => ability.id === id)!;
}

export function complexLaneFactor(id: ComplexLaneFactorId) {
  return COMPLEX_LANE_FACTORS.find((factor) => factor.id === id)!;
}
