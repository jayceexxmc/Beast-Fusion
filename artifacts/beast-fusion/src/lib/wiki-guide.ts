import coinShieldArt from '../assets/coin-shield.webp';
import fusionCellArt from '../assets/fusion-cell.webp';
import careDenPlaypenArt from '../assets/care-den-training-preview.webp';
import { ROGUELITE_BOSSES, ROGUELITE_CURSED_RELICS, ROGUELITE_PLAYER_RELICS } from './roguelite-wiki-reference';
import { COMPLEX_ABILITIES } from './complex-mode/rules';

export type WikiWay = { place: string; details: string; href: string };
export type WikiSection = { title: string; items: string[] };
export type WikiEntry = {
  id: string; name: string; aliases: string[]; category: string; description: string;
  obtain: WikiWay[]; use: WikiWay[]; notes: string[];
  image?: { src: string; alt: string };
  sections?: WikiSection[];
};
export const WIKI_CATEGORIES = [
  { id: 'resources', label: 'Resources' }, { id: 'progression', label: 'XP & levels' },
  { id: 'cards', label: 'Cards & crates' }, { id: 'trophies', label: 'Trophies' }, { id: 'cosmetics', label: 'Cosmetics' },
  { id: 'gameplay', label: 'Gameplay & rewards' }, { id: 'roguelite', label: 'Roguelite run' },
];
const at = (place: string, href: string, details: string): WikiWay => ({ place, href, details });
const care = (details: string) => at('Care Den', '/minigames/care', details);
const ranked = (details: string) => at('Simple Mode rewards', '/ranked', details);
const raids = (details: string) => at('Raids', '/raid', details);
const store = (details: string) => at('Paid Shop', '/store', details);
const levels = (details: string) => at('Account level rewards', '/levels', details);
const inbox = at('Inbox', '/inbox', 'Claim gifts when an admin, event or leaderboard awards this item.');
const entry = (id: string, name: string, category: string, description: string, obtain: WikiWay[], use: WikiWay[], notes: string[] = [], aliases: string[] = [], image?: WikiEntry['image'], sections?: WikiEntry['sections']): WikiEntry =>
  ({ id, name, category, description, obtain, use, notes, aliases, ...(image ? { image } : {}), ...(sections ? { sections } : {}) });

/**
 * Reference content, not reward logic. Only established acquisition paths belong
 * here; live prize previews determine current quantities and availability.
 */
export const WIKI_ENTRIES: WikiEntry[] = [
  entry('coins', 'Coins', 'resources', 'Your spendable game currency for collecting cards and other coin-priced items.', [
    at('Shop stipends', '/shop', 'Manually claim 100 hourly coins and 1,000 daily coins when ready. Active Supporter status doubles these regular stipends.'),
    at('Minigames', '/minigames', 'Earn mode-specific payouts from completed games. Wins, losses and difficulty have different rules.'),
    at('Battle Arena', '/play', 'A Duel loss earns +15 Coins as the Duel match reward. Results and Match history show the Duel match reward separately from Account XP; any win-streak bonus is listed separately.'),
    levels('Each new account level raises the level-up coin award by 100: level 2 gives 100, level 3 gives 200, up to a maximum of 1,000 coins for each level.'),
    care('Earn coins from rewarding activities and exploration outcomes.'),
    at('Bible Hub', '/bible', 'Claim eligible reading rewards and one-time devotional completion rewards.'),
    raids('Claim victory rewards when you qualify. Room rewards depend on their template.'),
    ranked('Weekly standings can award coins; check each board’s current prize table.'),
    at('Trading Market', '/trading-market', 'Sell eligible inventory to other players. Trading Market access requires a registered, non-guest account.'),
    at('Inbox gifts', '/inbox', 'Claim eligible gifts, including the Sunday family coin gift.'),
    store('Coin packs and Supporter benefits are listed here when available.'),
  ], [at('Shop & Market Hub', '/shop', 'Buy crates and the currently featured cards.'), at('Trading Market', '/trading-market', 'Buy listings from other players.'), at('Minigames', '/minigames', 'Some games use a coin stake; read their rules before playing.')],
  ['Shop coin history shows the source and amount of recorded coin changes. A displayed balance is not the same thing as lifetime earnings.']),
  entry('fusion-cells', 'Fusion Cells', 'resources', 'A consumable used to create fusions from ingredient cards. Each fusion also costs 1,000 coins per ingredient.', [
    at('Crates', '/shop', 'Eligible crate openings can include a bonus Fusion Cell; consult the current crate preview.'),
    care('Pet progression and eligible rewards can provide cells; inspect the reward previews.'),
    raids('Some configured raid victory bundles include cells.'),
    ranked('Cells are included in qualifying leaderboard prize tiers.'),
    store('Fusion Cell packs are available when listed.'), inbox,
  ], [at('Fusion Lab', '/fusion', 'Choose ingredients and create a fusion. Each ingredient costs 1,000 coins: a pair costs 2,000 and a triple costs 3,000, plus 1 Fusion Cell.')],
  ['A guaranteed Mythic upgrade adds 5,000 coins to a pair (7,000 total) or 10,000 coins to a triple (13,000 total). A private draft or crop preview is not a completed fusion. Confirming a fusion consumes the required coins, copies, and Fusion Cell.'], ['cells', 'fusion currency'],
  { src: fusionCellArt, alt: 'Beast Fusion Cell artwork' }),
  entry('food', 'Food', 'resources', 'A consumable that feeds pets and can pay for raid injury recovery.', [
    at('Crates', '/shop', 'Crate openings include the food range shown in their preview.'),
    care('Eligible exploration outcomes and pet progression rewards can supply food.'), inbox,
  ], [care('Choose a feeding quantity. The preview shows hunger restoration and total Pet XP, including the bulk-feed bonus.'), raids('Spend the displayed food cost to recover an injured raid pet, or wait for timed recovery.')],
  ['Hunger falls by 10 points every two hours. Check each pet’s hunger and feeding preview before spending food.']),
  entry('pet-pills', 'Pet Pills', 'resources', 'A consumable that adds a pet level without discarding its saved XP.', [
    at('Shop', '/shop', 'Buy Pet Pills for 2,500 coins each; every 10 paid pills grants one free.'), raids('Room templates can include Pet Pills in their victory rewards. Check the chosen boss’s reward list.'), inbox,
  ], [care('Use a pill on an eligible pet; multiple pills can be used together.')],
  ['One pill adds one claimed pet level and keeps the pet’s current XP unchanged. It does not increase the card’s Power.'], ['pills', 'pet level item']),
  entry('coin-shields', 'Coin Shields', 'resources', 'Optional protection for eligible coin losses in YouKnow and Blackjack.', [
    at('Crate bonuses', '/shop', 'Eligible crate openings can award a shield as a bonus.'),
    raids('Eligible raid awards can include a shield bonus.'),
    store('Coin Shield packs are listed here when available.'),
  ], [at('YouKnow & Blackjack lobbies', '/minigames', 'Turn on the Coin Shield option next to Ready before that game. Inspect the game’s protection rules.')],
  ['Protection is opt-in for each game and defaults off, including bot-only games. A shield is consumed only when an opted-in, eligible loss is protected; owning one does not enable it automatically.'], ['shield', 'loss protection'],
  { src: coinShieldArt, alt: 'Beast Fusion Coin Shield emblem' }),
  entry('account-xp', 'Account XP', 'progression', 'Experience that advances your account level and its milestone rewards.', [
    at('Minigames', '/minigames', 'Finish reward-eligible games. Difficulty and outcome affect XP.'),
    at('Battle Arena', '/play', 'Complete reward-eligible battles. Practice does not pay rewards.'),
    care('Feeding is Pet XP; rewarding activities such as cleaning, sparring and explorations can also award Account XP.'),
    at('Bible Hub', '/bible', 'Earn eligible reading rewards and complete new devotionals.'),
    raids('Qualifying victory bundles can include Account XP.'),
  ], [levels('See your progression, upcoming unlocks and claimable level rewards.')],
  ['Each distinct published or generated devotional awards exactly 1,000 Coins and 1,000 Account XP once. Rereads do not pay again. Players can generate one AI devotional per Eastern day; admins may generate as many as they like and receive the fixed reward for every distinct generated devotional they complete. Generated text is temporary and cannot be reopened after leaving.'], ['account experience', 'player xp']),
  entry('pet-xp', 'Pet XP', 'progression', 'Experience belonging to an individual pet, separate from Account XP and card Power.', [
    care('Feed, clean, spar and explore with pets. Feeding previews include any bulk bonus; cleaning and sparring scale by +1% per pet level.'),
    raids('Configured raid rewards grant the full Pet XP amount to the reward’s eligible pet.'),
  ], [care('Claim a pet’s level manually when it has enough XP; each claim spends only that level’s required XP.')],
   ['Pet XP from Care Den activities and raids continues accumulating beyond level thresholds. Claim level-ups whenever you are ready; each claim uses only that level’s required XP and keeps the rest.', 'Pet levels improve pet activities and raid damage; they do not change card Power.'], ['pet experience', 'animal xp']),
  entry('animal-cards', 'Creature cards & extra copies', 'cards', 'Collectible creature cards; extra copies are also useful fusion ingredients.', [
    at('Shop & Market Hub', '/shop', 'Open eligible crates or buy a featured Creature card.'),
    care('Exploration can award Creature cards; breeding can produce duplicate Creature cards.'),
    at('Minigames', '/minigames', 'Eligible completion bonuses and the free Daily Spinner can award cards.'),
    at('Trading Market', '/trading-market', 'Buy or trade eligible cards with other registered players.'), inbox,
  ], [at('Collection', '/collection', 'View and customize owned cards.'), at('Fusion Lab', '/fusion', 'Use eligible copies as ingredients; review the consumption preview.'), care('Raise eligible animals as pets.')],
  ['The Bestiary is a reference catalog, not a claim or purchase screen. Reward pools use eligible public shared artwork; private submissions are not general reward art.']),
  entry('fusion-cards', 'Fusion cards', 'cards', 'Unique recipe-based creatures made from ingredients, with personal artwork and an approval process for shared art.', [
    at('Fusion Lab', '/fusion', 'Combine eligible ingredients using Fusion Cells and optionally upload your own cropped artwork.'),
    at('Fusion Crates', '/shop', 'Open a Fusion Crate when one is available.'),
    at('Bible Hub', '/bible', 'The Blessed Crate includes a special fusion reward when an eligible recipe is available.'),
    store('Some offers, such as Supporter, include a fusion; read the current contents.'), inbox,
  ], [at('Collection', '/collection', 'View, customize and manage personal art.'), at('Battle Arena', '/play', 'Use eligible fusions in your decks.')],
  ['Shared artwork is admin-reviewed. Three Mythical ingredients produce a Mythical fusion; element choices remain subject to approval.']),
  entry('variants', 'Variant cards', 'cards', 'Alternate card editions, including animated and standalone cards. Their white-filled, gold-outlined V symbol identifies the edition; the card keeps its original rarity.', [
    at('Market Hub', '/shop', 'Buy the featured eligible variant; duplicate copies can be purchased after a later hourly refresh.'),
    ranked('Use variant rewards and eligible redemption tokens.'),
    raids('Win qualifying raids for their exclusive configured variant reward.'),
    at('Daily Spinner', '/minigames', 'A variant outcome can award an eligible public variant; when no eligible unowned variant is available, it can grant a token.'),
    at('Trading Market', '/trading-market', 'Browse eligible player listings.'),
  ], [at('Collection', '/collection', 'Browse owned variants and choose available editions.')],
   ['Exclusive raid and Simple Mode prize variants are not part of the ordinary rotating variant pool. Standalone variants do not need a parent card.', 'Look for the gold-outlined V on a card to identify a Variant; its underlying rarity is unchanged.']),
  entry('standard-crates', 'Wild, Air, Earth, Water & Fusion Crates', 'cards', 'Stored bundles you can open for cards and their displayed bonus rewards.', [
    at('Shop', '/shop', 'Buy available crate types with coins. They remain unopened until you choose to open them.'),
    care('Eligible pet level rewards can award crates.'), inbox,
    at('Trading Market', '/trading-market', 'Buy or trade eligible unopened crates.'),
  ], [at('Collection → Crates', '/collection', 'Open saved crates individually or in a supported batch.'), at('Shop inventory', '/shop', 'Open crates already saved to your account.')],
  ['Inspect the current preview for contents and eligibility. “Skip ALL crate reveals” skips every individual reveal in that opening batch; it does not remove the saved rewards.'], ['unopened crates', 'air crate', 'earth crate', 'water crate', 'wild crate', 'fusion crate']),
  entry('epic-crates', 'Epic Crates', 'cards', 'The Shop’s Epic crate tier; its internal legacy name is Enchanted.', [
    at('Shop', '/shop', 'Buy when the Epic Crate is enabled.'), inbox,
  ], [at('Collection / Shop', '/collection', 'Open the saved crate for the contents shown in its current preview.')], [], ['enchanted crate']),
  entry('mythical-crates', 'Mythical Crates', 'cards', 'A special crate tier with its own card and bonus-reward rules.', [
    at('Shop', '/shop', 'Buy available Mythical Crates with coins.'),
    care('Eligible milestone rewards can include Mythical Crates.'), inbox,
  ], [at('Collection → Crates', '/collection', 'Open saved Mythical Crates. Quantities and contents are shown before opening.')], [], ['mythic crate', 'mythical crate']),
  entry('mythic-plus-crates', 'Mythic+ Crates', 'cards', 'A separate reward crate, not the same thing as a normal Mythical Crate.', [
    ranked('Earn one every 20 lifetime Simple Mode wins, including after Eternal, or through eligible weekly prize tiers.'), inbox,
  ], [ranked('Open your Mythic+ inventory in the rewards area.')],
  ['Simple Mode wins count toward the permanent track; draws are not wins. Check the live rewards screen for exact crate contents.'], ['mythic plus', 'mythic_plus']),
  entry('unique-crates', 'Unique Crates', 'cards', 'Special reward crates held in your Simple Mode rewards inventory.', [
    ranked('Earn them through qualifying prize tiers and milestones.'),
  ], [ranked('Open the Unique Crates you have earned.')],
  ['These are separate from ordinary coin-priced Shop crates.'], ['unique_crates']),
  entry('blessed-crates', 'Blessed Crates', 'cards', 'A Bible Hub reward earned through reading claims.', [
    at('Bible Hub', '/bible', 'Earn a sealed Blessed Crate after six eligible reading reward claims.'),
  ], [at('Bible Hub', '/bible', 'Open your sealed crate to receive the complete reward bundle shown there.')],
  ['The rewards are granted together, not as a choice of only one reward. If no eligible undiscovered fusion recipe is available, the crate is reserved rather than consumed without its reward.']),
  entry('variant-tokens', 'Variant Tokens', 'resources', 'Tokens used for eligible variant redemptions.', [
    ranked('Earn tokens in qualifying reward paths; read the current prize information.'),
    at('Daily Spinner', '/minigames', 'A variant result can give a token when no eligible unowned variant is available.'),
  ], [ranked('Choose an available redemption. Standard and Animated redemptions spend the same token balance.')],
  ['A token is not itself an owned variant. Review the cost and eligible pool before redeeming.'], ['animated redemption', 'variant token']),
  entry('custom-vouchers', 'Custom-card vouchers', 'resources', 'An entitlement to submit a custom-card proposal for admin review.', [
    store('Buy a Custom-card voucher when offered.'),
    ranked('Qualifying custom-card prizes can award an entitlement.'),
    levels('Some milestone prizes include custom-card requests.'),
    at('Weekly raffle', '/shop', 'Check the current raffle prize list for custom-card entitlements.'),
  ], [ranked('Use the custom request area to submit the card proposal and artwork.')],
  ['Approval is required before a proposal becomes a playable card. Voucher status and any admin note are shown with the request.'], ['custom card', 'custom request', 'voucher']),
  entry('card-borders', 'Card border cosmetics', 'cosmetics', 'Reusable decorative frames for individual owned cards.', [
    care('Possible bonus-style exploration rewards include card borders.'),
    raids('A room’s configured victory cosmetic may be a border.'), inbox,
  ], [at('Collection → Customize', '/collection', 'Equip a border on one personal card at a time, or move it to another card.')],
  ['Reusable, not consumed when equipped. Replacing a slot returns its old item to your inventory. Card borders are different from avatar borders.'], ['chainmail', 'cosmetic border']),
  entry('card-stickers', 'Sticker cosmetics', 'cosmetics', 'Reusable sticker artwork applied to an owned card.', [
    care('Possible bonus-style exploration rewards include stickers.'),
    raids('A configured cosmetic reward can be a sticker.'), inbox,
  ], [at('Collection → Customize', '/collection', 'Equip or move a sticker. Each owned sticker item occupies one card at a time.')],
  ['An admin adding sticker art to the catalog does not automatically give every player that sticker. It must be earned or granted.'], ['stickers', 'sticker art']),
  entry('card-name-colors', 'Card name colors', 'cosmetics', 'Reusable color styling for a card’s name, not your account username.', [
    care('Possible bonus-style exploration rewards include name colors.'),
    raids('A configured cosmetic reward can be a name-color item.'), inbox,
  ], [at('Collection → Customize', '/collection', 'Apply the item to a personal card, or move it between cards.')],
  ['Card cosmetics affect appearance, not Power or rarity.'], ['name_color', 'card text color']),
  entry('avatar-borders', 'Avatar borders', 'cosmetics', 'Profile-picture frames and effects, separate from card borders.', [
    levels('Unlock eligible avatar cosmetics through account progression.'),
    store('Supporter includes an animated avatar border when offered.'),
  ], [at('Profile & Settings', '/profile', 'Choose an owned avatar border in your profile customization options.')],
  ['A cosmetic is normally a reusable unlock, not a consumable. Supporter’s selected border remains a cosmetic unlock.'], ['avatar frame', 'profile border']),
  entry('avatar-hats', 'Avatar hats', 'cosmetics', 'Decorative hats placed over your profile avatar.', [
    levels('Unlock eligible hats through account level rewards and check your available collection.'),
    at('Admin grants', '/inbox', 'Admins can grant supported avatar cosmetics; only owned hats can be equipped.'),
  ], [at('Profile & Settings', '/profile', 'Choose an owned hat from avatar customization.')],
  ['Hats do not affect gameplay stats. New catalog artwork is not automatically an inventory grant.'], ['hat', 'avatar cosmetics']),
  entry('username-effects', 'Username cosmetics & effects', 'cosmetics', 'Color and animation styling for your public account username.', [
    ranked('Qualifying prizes and milestones can unlock username effects.'),
    levels('See the username cosmetics included in account level milestones.'),
    store('Supporter includes a temporary animated username effect when offered.'),
  ], [ranked('Select an owned eligible username effect.'), at('Profile', '/profile', 'See how your chosen username styling appears to other players.')],
  ['Some unlocks are permanent; Supporter’s username effect lasts for its displayed 30-day period. This is separate from card-name cosmetics.'], ['username color', 'name effect']),
  entry('supporter', 'Supporter time', 'resources', 'A timed pack benefit, not a recurring subscription.', [
    store('Purchase an available 30-day Supporter Pack. Read the current one-time bundle contents.'),
  ], [at('Shop', '/shop', 'While active, claim the separate Supporter daily coins and receive its eligible stipend benefits.')],
  ['The daily Supporter coin claim is manual, once per Eastern day while active. The pack’s timed username effect is not the same thing as a permanent cosmetic unlock.']),
  entry('raffle-tickets', 'Weekly raffle tickets', 'resources', 'Entries for the current weekly raffle, not a permanent currency.', [
    at('Home', '/', 'Claim the available daily ticket. When coin purchases are enabled, buy additional tickets at the price displayed in the raffle.'),
  ], [at('Home', '/', 'Tickets enter the current week’s draw automatically. Check the current draw window and prize list; expand or condense the raffle from its heading.')],
  ['Tickets belong to their raffle period. Buying a ticket is not a guaranteed prize. The Home page remembers your raffle panel preference in this browser.'], ['raffle entries']),
  entry('community-goals', 'Weekly community goals', 'gameplay', 'Shared challenges that gather progress from players during the Eastern-calendar week.', [
    at('Home', '/', 'Review active goals and the shared progress shown for each one.'),
  ], [at('Home', '/', 'When a goal is completed, its reward is sent to players through the Inbox.')],
  ['Expand or condense the goals section from its heading. The Home page remembers your choice in this browser.'], ['community goals', 'weekly goals']),
  entry('spinner-rewards', 'Daily Spinner & paid spins', 'cards', 'The free spinner can award cards, variants, coins, or a random non-exclusive cosmetic every 12 hours; a spin is not the same as a crate.', [
    at('Daily Spinner', '/minigames', 'Claim your free spin when its 12-hour cooldown ends.'),
    store('When available, purchased spins are fulfilled as part of the order; review the result and bundle contents.'),
  ], [at('Collection', '/collection', 'Use cards and variants awarded by completed spins.'), ranked('Use an awarded fallback Variant Token here.')],
  [
    'Odds: Common 6.25%, Uncommon 6.25%, Rare/Epic/Legendary/Mythic/Variant/Cosmetic 12.5% each, 5,000 coins 8.5%, and 10,000 coins 4%.',
    'The former 1,000-coin prize is a random non-exclusive cosmetic. Exclusive cosmetics and the free black and white name outlines are not eligible.',
    'Free and paid spins are separate. A spin’s result is saved; closing its animation does not undo a delivered reward.',
  ], ['free spin', 'daily spin', 'paid spinner']),
  entry('ranked-leagues', 'Simple Mode leagues', 'gameplay', 'A permanent competitive track for Simple Mode wins.', [
    at('Battle Arena', '/simple-mode', 'Choose Simple Mode and complete matches. Draws do not count as wins.'),
  ], [ranked('View your current league, leaderboard, and reward inventory.')],
  ['Promotions happen at 20, 40, 60, and 80 lifetime wins. A Mythic+ crate is earned every 20 wins, including after Eternal.']),
  entry('monthly-minigame-leagues', 'Monthly minigame leagues', 'gameplay', 'Separate monthly win tracks for eligible competitive minigames; standings reset each Eastern-calendar month.', [
    at('Minigames', '/minigames', 'Play eligible matches; Beastdoku puzzle clears count as wins.'),
  ], [at('Minigame leaderboards', '/minigames', 'Open each game’s leaderboard to see your current monthly rank and standings.')],
  ['Promotions and reward milestones occur every 20 wins: Rare + 1 Mythic Crate at 20, Epic + 2 at 40, Legendary + 3 at 60, Mythic + 4 at 80, then a random variant, 1,000 coins, and a card cosmetic every further 20 wins.']),
  entry('complex-mode', 'Complex Mode', 'gameplay', 'A strategic card battle played across three lanes with a separate 16-card deck, card abilities, lane rules, and its own win streak.', [
    at('Battle Arena', '/complex-mode', 'Choose a saved Complex Mode deck, start a match, or join an open room.'),
    at('Complex Mode decks', '/complex-decks', 'Build and save a 16-card deck separately from your Simple Mode deck.'),
  ], [at('Complex Mode', '/complex-mode', 'Play cards into lanes and use their abilities to compete for lane power.')], [
    'Turns last 60 seconds. Complex Mode has its own streak and weekly wins board; wins do not change Simple Mode standings.',
    'Card abilities and lane factors can change Power, placement, and scoring. The complete non-Fakimal ability list is below.',
  ], ['complex battle', 'three lane mode', 'complex abilities'], undefined, [{
    title: `Complex Mode abilities (${COMPLEX_ABILITIES.length})`,
    items: [...COMPLEX_ABILITIES]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
      .map((ability) => `${ability.name} — ${ability.description}`),
  }]),
  entry('roguelite-run', 'Roguelite Run', 'roguelite', 'A run-based Complex Mode campaign: build a run-only roster, earn Rogue Points, buy upgrades and relics, and face stronger opponents and Bosses as you climb floors.', [
    at('Battle hub', '/complex-mode', 'Open Roguelite and start a run for 2,000 coins. A new run begins with one Bonus Life and a 16-card draft.'),
  ], [at('Roguelite run', '/complex-roguelite', 'Use the run screen to manage decks, review Boss relics, prepare for battles, and shop with Rogue Points.')], [
    'You can save up to three run decks. The Main deck is used in battles, and each deck can use a card only once. Extra run copies and their separate upgrades stay saved but are hidden from the deck and run-collection views.',
    'Cards earned during a run also enter your permanent collection. Run decks, upgrades, lives, and relics reset when the run is completed or forfeited.',
    'Battles award Rogue Points for cards played, lanes won at the end of each turn, and match margin. Defeating a Boss adds 50 RP and 300 coins to the normal battle rewards.',
    'A post-battle event occurs on a 50% base chance; Treasure Map doubles that chance. A Quiet Return is not an event. On a Quiet Return, an eligible run card has a 60% chance to gain +1 Power; if no card can be upgraded, you may accept or decline an unowned non-cursed relic.',
    'A Boss appears every 10 floors. Bosses use stronger decks, get two plays per turn and an extra slot in each lane, and apply two cursed relics per 10-floor milestone. Optional Boss events before Floor 10 have one curse; later optional Bosses follow the current floor milestone and can be skipped.',
    'At Floor 50, ordinary bot opponents begin receiving a random cursed relic, then gain another at each additional 50-floor milestone. Bosses use their normal floor-based curse count and do not receive this extra bot curse.',
    'The first Floor 10 Boss can be retried with a fresh set of lane factors or skipped to Floor 11. Boss relics are previewed before the match so you can adjust your Main deck; Boss avatars have animated borders.',
  ], ['roguelite', 'rogue run', 'rogue mode', 'rogue points', 'rp'], undefined, [{
    title: `Boss roster (${ROGUELITE_BOSSES.length})`,
    items: ROGUELITE_BOSSES.map(([name, archetype, style]) => `${name} — ${archetype} · ${style}`),
  }]),
  entry('roguelite-relics', 'Roguelite Relics', 'roguelite', 'Persistent run items that add a benefit to your Roguelite battles. Each relic’s effect is listed below.', [
    at('Roguelite shop', '/complex-roguelite', 'Buy relics with Rogue Points when they appear in the run shop. Current prices and discounts are shown before purchase.'),
  ], [at('Roguelite battle', '/complex-roguelite', 'Relics apply automatically according to each effect. Review your active relics from the battle header.')], [
    'Relics and other run upgrades only last for the current run. They do not carry into a new run after completion or forfeiture.',
  ], ['relic', 'rogue relic'], undefined, [{
    title: `Player relics (${ROGUELITE_PLAYER_RELICS.length})`,
    items: ROGUELITE_PLAYER_RELICS.map(([name, description, price]) =>
      `${name}${price ? ` (${price} RP)` : ''} — ${description}`,
    ),
  }]),
  entry('roguelite-cursed-relics', 'Roguelite Cursed Relics', 'roguelite', 'Negative relic effects imposed by Boss battles. Curses affect the player and remain active for the battle in which they are listed.', [
    at('Boss battles', '/complex-roguelite', 'Review the Boss relic preview before starting. The run screen and battle header list the curses affecting the upcoming or active match.'),
  ], [at('Roguelite battle', '/complex-roguelite', 'Curses apply automatically; plan your deck and plays around their descriptions.')], [
    'Bosses apply curses according to the floor milestone. Relic Blocker is itself a cursed relic: at the start of battle it randomly nullifies one of the player’s relics for that battle.',
  ], ['cursed relic', 'boss curse', 'roguelite curse'], undefined, [{
    title: `Cursed relics (${ROGUELITE_CURSED_RELICS.length})`,
    items: ROGUELITE_CURSED_RELICS.map(([name, description]) => `${name} — ${description}`),
  }]),
  entry('beastdoku', 'Beastdoku', 'gameplay', 'An endless Sudoku game with a separate saved puzzle for Easy, Normal, and Hard.', [
    at('Minigames', '/minigames/beastdoku', 'Choose a difficulty and fill each row, column, and box without repeating a number.'),
  ], [at('Beastdoku', '/minigames/beastdoku', 'Check entries for mistakes; a full, correct board completes the puzzle. Start another puzzle or switch difficulties without discarding the other saved boards.')], [
    'Easy uses a 6×6 grid. Normal and Hard use 9×9 grids.',
    'Variant milestones are tracked separately by difficulty: every 20 Easy wins, 10 Normal wins, or 3 Hard wins reaches a reward milestone.',
    'A milestone may award an eligible unowned Beastdoku variant. Progress starts toward the next milestone after each one.',
  ], ['sudoku']),
  entry('beast-peggle', 'Beast Peggle', 'gameplay', 'Aim and launch balls to clear the orange objective pegs on a themed board.', [
    at('Minigames', '/minigames/beast-peggle', 'Start a level and aim the launcher to choose a shot.'),
  ], [at('Beast Peggle', '/minigames/beast-peggle', 'Use green-peg charges to choose a power-up after the shot settles; choose its timing before launching again.')], [
    'Reinforced brown bricks block and bounce ordinary shots. Only Cannon can break them.',
    'The moving bucket and Savior can save balls. Five consecutive level wins add one orange objective to the next board.',
  ], ['peggle']),
  entry('trophy-machine', 'Trophies & Trophy Machine', 'trophies', 'Collectible awards from the Shop’s Trophy Machine. Duplicates add copies to your collection and can be traded.', [
      at('Shop · Trophy Machine', '/shop', 'Each machine displays its coin price and its own prize list before you roll.'),
      at('Daily spotlight', '/shop', 'A featured trophy changes daily and is not featured again during that week. The spotlight has a 33% chance when it belongs to the pool used for a roll; new-trophy rolls only use trophies you do not own yet. Turn it off for equal odds across the machine’s active trophies; its only active trophy always has a 100% chance.'),
    inbox,
  ], [
    at('Collection · Trophies', '/collection', 'Open the Trophies tab to see your collection and choose up to five favorites.'),
    at('Profile', '/profile', 'Show your five selected favorite trophies on your profile.'),
  ], [
    'The spotlight odds setting is saved to your account. Admin trophy gifts arrive in your Inbox.',
    'Each roll independently chooses a trophy form: 90% Standard, 5% Invaluable with glossy rainbow sparkles, or 5% Monochrome with black-and-white art and fading white stars. Separately, 70% of rolls guarantee a trophy you have never collected while the selected machine has unowned prizes. The form odds are unchanged by spotlight settings.',
    'The Trophy List previews all three forms and shows your owned copy counts; unowned trophies and forms are marked in red. Standard, Invaluable and Monochrome copies are counted and traded separately. Your first copy of a form is New; later copies of that form are Duplicates.',
  ], ['trophy', 'trophies', 'trophy collection', 'trophy machine', 'spotlight']),
   entry('connect-four', 'Connect Four', 'gameplay', 'Drop pieces into a grid and connect four in a row horizontally, vertically, or diagonally. Play solo or in a player room.', [
     at('Minigames', '/minigames', 'Choose a bot difficulty for solo play, or create a private 1v1 room or join a public match. Offline solo results sync when you reconnect.'),
   ], [at('Minigame leaderboards', '/minigames', 'Check the weekly board and monthly league progress from the Connect Four card on the Minigames hub.')],
  ['Rewards match Checkers (XP / coins), shown as win / draw / loss: Easy 50/25, 25/12, 25/5; Normal 100/50, 50/25, 25/5; Hard 800/400, 400/200, 50/10.']),
  entry('word-rush', 'Word Rush', 'gameplay', 'A timed solo word puzzle on a 6×6 letter board. Find unique dictionary words by connecting neighboring tiles before the round ends.', [
    at('Minigames', '/minigames/word-rush', 'Start a 120-second round on the 6×6 board.'),
  ], [at('Word Rush', '/minigames/word-rush', 'Drag across neighboring letters or tap them in order, then submit each word. Horizontal, vertical, and diagonal neighbors are allowed.')], [
    'Words need at least three letters. A tile can be used only once in a word, and a word only counts once per round.',
    'Coins include a length-based amount, +1 per accepted word, and +5 for every five accepted words.',
    'Finding every possible word on a board automatically deals a fresh board. Clear at least one board and finish the round to receive one +500-coin bonus for that round, not one bonus per cleared board.',
    'Submitted words are checked by the game service before coins are added. Personal records are saved on the current device.',
  ], ['word puzzle']),
  entry('youknow', 'YouKnow', 'gameplay', 'A multiplayer card game where you match the discard by color or value and use action cards to change the round.', [
    at('Minigames', '/minigames#minigame-youknow', 'Choose free-for-all or team play, then join a public queue or create a room.'),
  ], [at('YouKnow', '/minigames#minigame-youknow', 'Play a matching color or value, or use a wild. Call YouKnow before playing your last card or draw two cards.')], [
    'Human players must explicitly ready up before a room starts. In 2v2, the game uses your team’s shared hand snapshot and teammate placement.',
    'New rooms offer 1×, 2×, 5×, and 10× personal stakes; losses are capped at the coins available. Coin Shield protection is optional and defaults off.',
    'Check the weekly YouKnow leaderboard for winning-coin standings and eligible top-100 Inbox prizes.',
  ], ['you know']),
  entry('blackjack', 'Blackjack', 'gameplay', 'A wagered card game against the dealer: draw cards or stand, and try to finish closer to 21 without going over.', [
    at('Minigames', '/minigames#minigame-blackjack', 'Set a bet from 1 to 5,000 coins in the lobby, then ready up when your choice is set.'),
  ], [at('Blackjack', '/minigames#minigame-blackjack', 'Hit to draw another card or stand to keep your total. Read the table’s displayed payout and loss rules before confirming.')], [
    'Coin Shield protection is an optional per-game choice beside Ready and defaults off. Unreadying in a waiting room clears that opt-in.',
    'The current room displays the bet, potential return, and settlement rules before the hand begins.',
  ], ['twenty one']),
  entry('chess', 'Chess', 'gameplay', 'Play standard chess against an Easy, Normal, or Hard bot, or challenge another player in a private or public match.', [
    at('Minigames', '/minigames#minigame-chess', 'Choose a bot difficulty or open the player-match card.'),
  ], [at('Chess', '/minigames#minigame-chess', 'Move pieces by standard chess rules and checkmate the opposing king. Drag-and-drop and click/tap-to-move controls are available.')], [
    'Each bot difficulty keeps its own lifetime win record. Reward amounts depend on difficulty and result; review the displayed rewards before starting.',
    'In player matches, three minutes without a move counts as resignation; a warning appears at 30 seconds. You can invite your previous opponent to a rematch.',
    'Valid endings such as stalemate and threefold repetition can draw. Resigning does not award match rewards.',
  ], ['chess game']),
  entry('checkers', 'Checkers', 'gameplay', 'Play American Checkers against an Easy, Normal, or Hard bot, or challenge another player in a private or public match.', [
    at('Minigames', '/minigames#minigame-checkers', 'Choose a bot difficulty or open the player-match card.'),
  ], [at('Checkers', '/minigames#minigame-checkers', 'Move on dark squares. Captures are mandatory and a capture sequence must be completed; men move and capture forward, while kings move one square diagonally in either direction.')], [
    'Reaching the far row crowns a man and ends that turn. Each bot difficulty keeps its own win record.',
    'Rewards depend on difficulty and result; check the displayed table before starting. Resigning does not award match rewards.',
    'In player matches, three minutes without a move counts as resignation, with a warning at 30 seconds. You can invite your previous opponent to a rematch.',
  ], ['draughts', 'american checkers']),
  entry('animal-art-quiz', 'Animal Art Quiz', 'gameplay', 'A timed identification game using eligible animal card artwork.', [
    at('Minigames', '/minigames/animal-quiz', 'Start the quiz from the Minigames hub.'),
  ], [at('Animal Art Quiz', '/minigames/animal-quiz', 'Identify the animal in the displayed card art before the 15-second answer timer ends.')], [
    'Seven correct answers in a row restore a heart; three misses end the run.',
    'Custom cards and card variants are excluded from quiz questions. Review the result screen for the round’s rewards.',
  ], ['animal quiz', 'card art quiz']),
  entry('bible-trivia', 'Bible Trivia', 'gameplay', 'A timed question game using the selected Bible trivia set.', [
    at('Minigames', '/minigames/bible-trivia', 'Choose a question set and begin a run.'),
  ], [at('Bible Trivia', '/minigames/bible-trivia', 'Choose an answer within 30 seconds, read the answer reveal, and press Next when ready.')], [
    'Seven correct answers in a row restore a heart; three misses end the run.',
    'A successful set completion carries the score, answer streak, and remaining hearts into the next set. A loss ends the chain.',
    'Bible Trivia question text is separate from the Bible Hub translation selector.',
  ], ['bible trivia game']),
  entry('care-den', 'Care Den', 'gameplay', 'Care for pets, explore, breed eligible duplicates, and claim pet-level rewards. The separate Playpen adds pet activities, and the Decathlon hosts sports events.', [
    at('Minigames', '/minigames/care', 'Open the Care Den and choose one of your available pets.'),
  ], [at('Care Den', '/minigames/care', 'Choose an activity and review its resource and reward preview before using it. Claim eligible pet level-ups when you are ready.')], [
    'Care Den activities can earn Pet XP and Account XP, but Pet XP belongs to an individual pet and does not change card Power.',
    'Food, hunger, and other resource costs are shown before an action. Eligible duplicate pets can be used for breeding.',
    'Care Den and the active Playpen are separate activity experiences; check the current screen for each mode’s controls and rewards.',
  ], ['care', 'pet care'], { src: careDenPlaypenArt, alt: 'The Care Den Playpen showing a pet and its available activities.' }),
   entry('trophy-wars', 'Trophy Wars', 'gameplay', 'A turn-based trophy battle. Move a team across a randomly selected Forest Realm map, attack rival trophies, and break through to the opposing base.', [
      at('Minigames', '/minigames/trophy-wars', 'Choose six trophies for solo play, or three for each player in co-op. Solo teams need a Tank; a co-op team must have at least one Tank, with no more than one per player. Each attack or defense gets one temporary 5% spinner adjustment; it resets after the action and does not stack.'),
   ], [at('Trophy Wars', '/minigames/trophy-wars', 'Deploy trophies from your base onto open landing spots, then move and attack to reach the enemy base or eliminate the opposing team.')], [
     'Maps are selected at random from the Forest Realm. Your username is announced when your turn begins.',
     'Each turn lasts 60 seconds. In solo play, take up to two moves and one attack; attacking does not use a move. In co-op, each teammate can move once during the team turn.',
     'Only one trophy may occupy a landing spot. Trophies block one another; Leapers can jump past an enemy while moving and cannot be knocked out by being surrounded. Rangers can attack from two spaces away without the target spinning back.',
      'Classes set movement, hit points, and spinner chances. Hit damages the target; Miss causes no damage; Protect prevents the target from taking a hit; Counter makes the attacker take the hit. For that action only, each attack shifts 5% from Miss to Hit, and each defense shifts 5% from Hit to Protect. The adjustments reset after the action and never stack. The spinner stops after 10 seconds and holds the result for three seconds before the fight animation. Exploders automatically deal one hit to both adjacent trophies.',
     'Win by landing three hits on the enemy base or knocking out every enemy trophy. Each trophy can collect one power-up.',
     'A trophy earns 10 XP after a loss or 30 after a win, plus 5 XP per personal knockout and 10 per personal base hit. Every 100 XP raises its level. At each 10-level milestone, you can spend 5,000 coins and one trophy copy to evolve it into a new public trophy; you receive a copy and its level and XP carry over.',
     'Winning 20 matches with a trophy unlocks its Gold form. Invaluable, Monochrome, and Gold forms start battles with a 10% hit bonus. Moves animate across the board, and a three-second banner announces whose turn it is. Finished matches count toward the weekly Trophy Wars standings.',
     'Forfeiting earns no coins, Account XP, trophy XP, gems, or leaderboard credit unless you have at least two knockouts or one base hit; meeting either condition counts as a normal loss.',
   ], ['trophy war', 'trophy wars', 'trophies']),
  entry('gladiator-pit', 'Gladiator Pit', 'gameplay', 'An hourly animal contest where you wager coins on one of two fighters.', [
       at('Minigames', '/minigames/gladiator-pit', 'Choose one of the two animals and place a wager from 1 to 5,000 coins. Coin Shields are not available for new Pit bets.'),
   ], [at('Minigames', '/minigames', 'Winning bets pay according to the displayed odds and grant 250 Account XP.')],
    ['The two animals and their odds change for each hourly contest. A losing bet costs the wager plus its potential profit; read the displayed risk before confirming. Wins automatically return the reserve and pay profit and XP when the fight settles. Inbox results are informational.']),
];
