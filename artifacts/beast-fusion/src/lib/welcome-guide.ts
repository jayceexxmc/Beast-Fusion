import { requireDb } from './beast-db';
import raidGameplayVideo from '@/assets/how-to-play/raid-gameplay.mp4';
import packOpeningVideo from '@assets/Screen_Recording_20261122_215637_Chrome_1795402677505.mp4';
import fusionLabGameplayVideo from '@/assets/how-to-play/fusion-lab-gameplay.mp4';
import fusionDiscoveriesScreenshot from '@/assets/how-to-play/fusion-lineage-player.webp';
import arenaGameplayVideo from '@/assets/how-to-play/arena-gameplay.mp4';
import packShopScreenshot from '@/assets/packs-shop-preview.webp';
import complexModeScreenshot from '@/assets/battle-complex-preview.webp';
import youKnowScreenshot from '@/assets/how-to-play/minigames-youknow.webp';
import bestiaryScreenshot from '@/assets/how-to-play/bestiary-cards.webp';
import careDenPlaypenScreenshot from '@/assets/care-den-training-preview.webp';
import careDenDecathlonScreenshot from '@/assets/care-den-decathlon-preview.webp';
import progressionScreenshot from '@/assets/how-to-play/profile-level-player.webp';
import bibleScreenshot from '@/assets/how-to-play/bible-reading.webp';
import raidRosterScreenshot from '@/assets/how-to-play/raid-roster.webp';
import trophyMachineScreenshot from '@assets/8123-removebg-preview_1792435165179.png';
import trophyRewardScreenshot from '@assets/Screenshot_20261122_215427_Chrome_1795402489978.jpg';

export const WELCOME_TITLE = 'Welcome to Beast Fusion';
export const WELCOME_SECTIONS = [
  { title: 'Collect, earn and grow', body: 'Play games to earn coins, spend them on cards, and build your collection. Collect cosmetics to give your favorite cards their own style. On Home, check shared weekly community goals and the Weekly Raffle. Expand or condense each section separately; this browser remembers your choices.', screenshots: [
    { src: packShopScreenshot, alt: 'The Shop showing the Wild Pack with its pack art and card odds.', caption: 'Choose a card pack from the Shop.' },
  ], video: { src: packOpeningVideo, alt: 'A player opens a card pack and watches the cards reveal.', caption: 'Watch a pack opening and its cards being revealed.' } },
  { title: 'Create your own fusions', body: 'Use a Fusion Cell and 1,000 coins per ingredient in the Fusion Lab. Combine ingredients into unique creatures, upload custom artwork, and play with your fusion!', video: { src: fusionLabGameplayVideo, alt: 'A complete Fusion Lab session, from selecting ingredients through the new card appearing in the collection.', caption: 'Watch a complete Fusion, from choosing ingredients to receiving the finished card.' }, screenshots: [{ src: fusionDiscoveriesScreenshot, alt: 'Unique fusion creature cards in the Bestiary with their registered lineages.', caption: 'Browse unique fusion cards and the creature lineages that shaped them.' }] },
  { title: 'Battle Arena: Simple and Complex Mode', body: 'Choose the quick, turn-by-turn Simple Mode or the strategic, three-lane Complex Mode. Simple Mode uses a 12-card deck; Complex Mode uses a separate 16-card deck with abilities, lane rules, and its own streak and weekly standings. Build and save each mode’s deck separately.', modes: [
    'Simple Mode — Play quick rounds, meet changing objectives, and use your 12-card deck.',
    'Complex Mode — Play cards into three lanes, use their fixed abilities, and plan around each lane’s rules.',
  ], screenshots: [
    { src: complexModeScreenshot, alt: 'A Complex Mode match with three lanes, hidden cards, lane factors, and cards in hand.', caption: 'Complex Mode combines lane factors with card abilities.' },
  ], video: { src: arenaGameplayVideo, alt: 'Battle Arena gameplay showing a player choosing cards and a turn result.', caption: 'Watch a Battle Arena turn play out.' } },
  { title: 'Minigame modes', body: 'Choose from quick card games, board games, quizzes, and strategy challenges:', modes: [
    'YouKnow — Match the color or value, use action cards, and call YouKnow before playing your last card. Choose free-for-all or 2v2.',
    'Blackjack — Hit or stand to finish closer to 21 than the dealer without going over.',
    'Connect Four — Drop pieces into a column and connect four in a row. Play solo or in a player room.',
    'Chess — Checkmate the opposing king. Play a bot or challenge another player.',
    'Checkers — Use American rules: mandatory captures, complete multi-jumps, and crown kings.',
    'Gladiator Pit — Choose one of two hourly fighters and place a wager of up to 5,000 coins. The wager and potential profit are at risk; Coin Shields are not used.',
    'Trophy Wars — Choose six trophies solo or three each with a friend or bot teammate. Deploy from your base and win with three base hits or by clearing the enemy team. Turns last 60 seconds; attacks use a class-based spinner that stops after 10 seconds and displays its result for three seconds.',
     'Beastdoku — Fill each row, column, and box without repeating a number. Choose Easy, Normal, or Hard; each difficulty keeps its own saved puzzle.',
     'Beast Peggle — Aim and launch balls to clear orange pegs. Catch a ball in the moving bucket or use Savior to save it; reinforced brown bricks only break with Cannon.',
    'Animal Art Quiz — Identify each animal from its card art before the 15-second timer ends.',
    'Bible Trivia — Answer each Scripture question within 30 seconds. Review the answer, then press Next to continue.',
  ], screenshots: [{ src: youKnowScreenshot, orientation: 'landscape', alt: 'A YouKnow table in landscape view showing the draw pile, active turn timer and player hand.', caption: 'A YouKnow match in progress.' }] },
  { title: 'Raids: join, create, or go solo', body: 'Join a public Room Raid, create a public or private raid room with friends, or take your Care Den pets into a Solo Raid Den on your own. Fight bosses and catalog animals to earn exclusive raid prizes, Coins, Account XP, and Pet XP to level up the pets you send. Room Raids and Solo Raid Dens add 4 strikes per second while their screen is visible; the Weekly Global Boss follows its separate hourly attack cycle. Team up with other players, invite friends, or steadily grind through a den alone.', screenshots: [], video: { src: raidGameplayVideo, alt: 'Raid gameplay showing a pet team damaging a raid enemy and a public room.', caption: 'Raid gameplay example. The strike control shown has since been updated.' } },
  { title: 'Collect trophies', body: 'Choose a Trophy Machine in the Shop; each machine has its own prize list, coin price, and artwork. Each roll independently awards a form: Standard (90%), Invaluable (5%) with glossy rainbow sparkles, or Monochrome (5%) with black-and-white art and fading white stars. Separately, 70% of rolls guarantee a trophy you have never collected while that machine has unowned prizes. The Trophy List previews all three forms and shows how many copies you own; unowned forms are marked in red. Duplicate copies of each form can be traded separately. A daily spotlight trophy is boosted to 33% when it is in the pool used for a roll and is not repeated during the same week. New-trophy rolls only use trophies you do not own. Turn the spotlight off for equal odds across that machine’s active trophies; if it has only one active trophy, that trophy has a 100% chance. Spotlight settings do not change form odds. View your trophies in Collection → Trophies and choose up to five favorites to display on your profile. Admin trophy gifts arrive in your Inbox.', screenshots: [
    { src: trophyMachineScreenshot, alt: 'The Trophy Machine with its current coin price and collectible animal trophies.', caption: 'Roll for a random trophy; duplicates are tradeable.' },
    { src: trophyRewardScreenshot, alt: 'A Wizard Chinchilla trophy reward added to the player’s collection.', caption: 'A newly won trophy appears in the reward screen and is added to your collection.' },
  ] },
  { title: 'Explore the Bestiary', body: 'The Bestiary is where you can look through the cards currently available in the game and find your next collecting goal.', screenshots: [{ src: bestiaryScreenshot, alt: 'Bestiary cards with their artwork, rarity, elements and ownership details.', caption: 'Browse card art, rarity, elements, and collection status.' }] },
  { title: 'Raise pets in the Care Den', body: 'Care for pets, explore, breed eligible duplicates, and claim pet-level rewards in the Care Den. The separate Playpen adds pet activities, and the Decathlon hosts sports events. Activities can earn resources and experience; Pet XP levels that specific pet. Pets can also join raids to fight alongside players around the world.', screenshots: [{ src: careDenPlaypenScreenshot, alt: 'The Playpen showing a pet, its care meters, and activity buttons.', caption: 'The separate Playpen offers care and activity controls for your pet.' }, { src: careDenDecathlonScreenshot, alt: 'The Decathlon island map with sports events and an active race.', caption: 'The Decathlon hosts pet sports events and active races.' }] },
  { title: 'Keep growing', body: 'Account levels and pet levels have no maximum. Grind as much as you like, at your own pace!', screenshots: [{ src: progressionScreenshot, alt: 'A player profile showing account level, lifetime XP and level progress.', caption: 'Track your account level and XP as you keep progressing.' }] },
  { title: 'Rest and read in the Bible Hub', body: 'Spend time reading devotionals or the Word of God. You can still earn reading rewards while you take time to read and reflect.', screenshots: [{ src: bibleScreenshot, alt: 'The Bible Hub displaying a chapter and verses for reading.', caption: 'Read a Bible chapter in the Bible Hub.' }] },
  { title: 'Stay connected', body: 'New players automatically start as friends with Joel Crespo so he can follow their public game progress. You can remove the friendship at any time. Send private Inbox messages to your current friends from Friends or your Inbox.', screenshots: [{ src: raidRosterScreenshot, alt: 'A public raid roster listing participating players and their current pets.', caption: 'See who is taking part in a global raid.' }] },
] as const;
export const WELCOME_SIGNOFF = 'Enjoy the game! From the Crespo Family';
export const WELCOME_BODY = WELCOME_SECTIONS.map(s => `${s.title}\n${s.body}${'modes' in s ? `\n${s.modes.map(mode => `• ${mode}`).join('\n')}` : ''}`).join('\n\n') + `\n\n${WELCOME_SIGNOFF}`;

export async function loadWelcomeGuide(): Promise<{ dismissed: boolean }> {
  const { data, error } = await requireDb().rpc('bf_welcome_state_get');
  if (error) throw new Error(error.message);
  if (!data || typeof data.dismissed !== 'boolean') throw new Error('The welcome guide state could not be loaded.');
  return data;
}
export async function dismissWelcomeGuide(): Promise<void> {
  const { data, error } = await requireDb().rpc('bf_welcome_dismiss');
  if (error) throw new Error(error.message);
  if (data?.ok !== true) throw new Error('Could not save your welcome preference. Please retry.');
}
