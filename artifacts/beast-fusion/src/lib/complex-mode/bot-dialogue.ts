export type ComplexBotDialogueKind =
  | 'opening'
  | 'power_lost'
  | 'power_reduced_player'
  | 'card_destroyed'
  | 'lane_lead'
  | 'lane_lost'
  | 'generic'
  | 'bot_lost'
  | 'bot_won'
  | 'draw';

export type ComplexBotDialogue = {
  kind: ComplexBotDialogueKind;
  text: string;
  boss?: boolean;
};

type DialogueCard = {
  instanceId: string;
  ownerId: string;
  abilityId: string;
  lane?: string | null;
  abilityActive?: boolean;
  revealed?: boolean;
  destroyed?: boolean;
};

type DialogueStep = {
  kind: 'stage' | 'play' | 'move' | 'turn_end';
  actor_is_self: boolean | null;
  board: readonly DialogueCard[];
  lanes: readonly { id: string; factor: string }[];
  lane_totals: Readonly<Record<string, Readonly<Record<string, number>>>>;
  power_changes: readonly {
    instanceId: string;
    amount: number;
    sources?: readonly { sourceId: string; amount: number }[];
  }[];
  destroyed_self_card?: boolean;
};

const OPENING_LINES = [
  'Good luck!',
  'May the best player win!',
  'Have fun out there!',
  'Ready when you are!',
  'Let’s have a great match!',
  'I’ve been looking forward to this match!',
  'Your deck looks ready for an adventure.',
  'Let’s see what our cards can do!',
  'A fresh match and a fresh challenge!',
  'I hope the lanes keep us guessing!',
];

const POWER_LOST_LINES = [
  'Grrr!',
  'Wow!',
  'Ouch!',
  'I’ll pay you back!',
  'Not bad.',
  'That’s a lot of damage!',
  'I’ll bounce back!',
  'That’s it?',
  'Could’ve been worse.',
  'Have mercy on me!',
  'You found a weakness in my lineup!',
  'A sharp move—my cards felt that one!',
  'I’ll need a clever answer to that!',
  'My plan just got more interesting!',
  'You turned the tide with that play!',
  'That was a mighty surprise!',
  'I can still make a comeback!',
  'My cards are tougher than they look!',
];

const POWER_REDUCED_PLAYER_LINES = [
  'Take this!',
  'How do you like that?',
  'Oh yeah!',
  'Nice!',
  'Good for me, not for you!',
  'Life has its ups and downs!',
  'There goes your advantage!',
  'That should change the score!',
  'My turn to make a splash!',
  'The tables are turning!',
  'I planned that little surprise!',
  'A boost for my side!',
  'Let’s see you answer this!',
  'The pressure is on!',
];

const CARD_DESTROYED_LINES = [
  'Adios!',
  'To the shadow realm you go!',
  'Hasta la vista, baby!',
  'Farewell!',
  'Arrivederci!',
  '*Chomp!*',
  'Sorry!',
  'That card is out of this round!',
  'Back to the deck with you!',
  'One less card on the board!',
  'A dramatic exit!',
  'The lane just got quieter!',
  'You fought bravely, little card!',
  'That was a powerful send-off!',
];

const LANE_LEAD_LINES = [
  'I’m getting heated up!',
  'It’s my lane now!',
  'Hope I keep this lane!',
  'Yes, yes, yes!',
  'The score is leaning my way!',
  'I’ve got the upper hand here!',
  'That lane is looking promising!',
  'My strategy is coming together!',
  'A strong start for my side!',
  'This lead feels good!',
  'One step closer to victory!',
  'The lane is mine—for now!',
];

const LANE_LOST_LINES = [
  'Darn, I lost it!',
  'I shall return!',
  'Down but not out!',
  'So close!',
  'Nice play!',
  'Not too shabby!',
  'That lane was mine!',
  'You outplayed me there!',
  'A clever lane change!',
  'I’ll focus on the next one!',
  'That was a close call!',
  'Your plan worked perfectly!',
  'I’ll try a new approach!',
  'The next lane is still open!',
  'You earned that lead!',
];

const BOT_LOST_LINES = [
  'Well played! You earned that one.',
  'Congratulations—that was a great match!',
  'I demand a rematch!',
  'I knew I should’ve used my other deck!',
  'Darn, you got me this time.',
  'Rematch? I have a new plan!',
  'That was close. Congratulations!',
  'You got the best of me—for now!',
  'You read the board brilliantly!',
  'I’ll remember that strategy!',
  'A champion’s performance—well played!',
  'You kept me guessing until the end!',
  'I’ll be practicing for next time!',
  'Your deck came through when it mattered!',
  'I learned a lot from that match!',
  'You’ve earned a rematch whenever you’re ready!',
];

const BOT_WON_LINES = [
  'Good game! You came close.',
  'Nice try—that was a fun match!',
  'You made me work for that one!',
  'That was a close battle. Well played!',
  'Want to run it back sometime?',
  'I had to work for every lane!',
  'You gave my deck a real challenge!',
  'That was a fun test of strategy!',
  'Your next match will be even stronger!',
  'I’ll save a new trick for next time!',
  'You made that victory interesting!',
];

const DRAW_LINES = [
  'A tie! We’ll have to settle this in a rematch.',
  'What a close match!',
  'Neither of us backed down!',
  'A perfect balance of plans!',
  'We’ll need another round to decide!',
  'That was a contest worthy of a rematch!',
];

export const COMPLEX_BOT_GENERIC_LINES = [
  'I’m having fun!',
  'I wonder who will win!',
  'This match is getting interesting.',
  'That was a clever move.',
  'What a twist!',
  'The board is full of surprises.',
  'Let’s see what happens next.',
  'I’m keeping an eye on every lane.',
  'This is a close one.',
  'I didn’t see that coming!',
  'A bold move!',
  'The tide could turn any moment.',
  'What a lively match.',
  'Every card counts.',
  'This is anyone’s game.',
  'I like where this is going.',
  'Well played!',
  'The next turn should be interesting.',
  'My deck has a few surprises.',
  'I hope you’re ready for this.',
  'A little suspense never hurts.',
  'Let the cards decide.',
  'I’m thinking… very hard.',
  'That made things interesting.',
  'The lanes are shifting!',
  'I have a hunch about this turn.',
  'Let’s keep the good plays coming.',
  'This is a fun challenge!',
  'The game is still wide open.',
  'That was a neat play.',
  'I need to rethink my plan.',
  'There’s still time to turn this around.',
  'I’ll have to watch that lane.',
  'Things are heating up!',
  'This match has personality.',
  'I love a close battle.',
  'A surprising turn of events!',
  'The cards are keeping me guessing.',
  'What a matchup!',
  'I’m curious how this ends.',
  'You brought a clever deck.',
  'I see what you’re trying to do.',
  'This is going to be a good one.',
  'I’m enjoying this battle.',
  'One turn can change everything.',
  'The board looks different already.',
  'Time for a fresh plan.',
  'Nice little surprise there.',
  'That was close!',
  'Let’s make this a match to remember!',
  'I’m trying a new strategy this turn.',
  'Every lane has a story to tell.',
  'That card changed the whole picture.',
  'I’m saving my best surprise.',
  'The board is starting to take shape.',
  'What a clever combination!',
  'I like how unpredictable this is.',
  'A strong turn from both sides.',
  'This is a puzzle with three answers.',
  'I wonder which lane matters most.',
  'There’s more than one way to win.',
  'I’m watching those Power totals.',
  'That move opened up new options.',
  'The next reveal could change everything.',
  'I appreciate a thoughtful play.',
  'My cards are keeping me on my toes.',
  'Let’s see how the next reveal goes.',
  'A little patience might pay off.',
  'That’s a neat way to use the lane.',
  'The match is unfolding nicely.',
  'I can see a few possible plans.',
  'You picked an interesting moment for that.',
  'The board has a surprise around every corner.',
  'I’ll have to adjust my game plan.',
  'This turn has a lot of possibilities.',
  'Your card choices are keeping me curious.',
  'I’m learning this board as we go.',
  'The reveal order makes this exciting.',
  'That was a smooth move.',
  'There’s a lot to consider here.',
  'I’m glad we’re playing this one out.',
  'A good match is all about timing.',
  'I wonder what your next card will be.',
  'The lane factors make every turn different.',
  'I’ve got a plan, more or less!',
  'That play gave me something to think about.',
  'Let’s keep the surprises friendly.',
  'A close match is the best kind.',
  'I’m rooting for a dramatic finish.',
  'We both brought some interesting cards.',
  'This board is full of possibilities.',
  'I might need to rethink that lane.',
  'Nice timing on that card.',
  'The game keeps finding new twists.',
  'I’m enjoying the strategy so far.',
  'That was a thoughtful choice.',
  'Let’s see where the next turn takes us.',
  'I’ve still got a few ideas to try.',
  'Good cards, good timing, great match!',
  'I’m curious which plan will come out on top.',
] as const;

const BOSS_LINES: Record<ComplexBotDialogueKind, readonly string[]> = {
  opening: [
    'You have reached the final trial, challenger. Let the match begin!',
    'Stand ready—the arena remembers every move.',
    'A worthy challenger at last. Show me your strongest strategy!',
    'The crown is mine to guard. Are you ready for the test?',
    'Welcome to the grand arena. Let’s see what your deck can do!',
  ],
  power_lost: [
    'A crack in my armor—nothing more!',
    'You struck true, challenger. I remain unshaken!',
    'The storm bends, but it does not break!',
    'A fierce blow! The trial is far from over.',
    'My strength wavers, yet the arena still stands!',
  ],
  power_reduced_player: [
    'Feel the force of the arena!',
    'The tide turns at my command!',
    'Your formation falters; my challenge rises!',
    'Witness the weight of the trial!',
    'The crown answers with a counter!',
  ],
  card_destroyed: [
    'One champion falls; the trial continues!',
    'The arena claims its place on the board!',
    'A dramatic exit from the grand stage!',
    'That card returns to the wilds!',
    'The gate closes on that challenger!',
  ],
  lane_lead: [
    'This lane answers to the crown!',
    'The field bows to my strategy!',
    'One lane secured; the trial continues!',
    'The arena shifts in my favor!',
    'My banner flies over this lane!',
  ],
  lane_lost: [
    'A worthy strike, challenger!',
    'You’ve taken the ground—I’ll test another lane!',
    'The crown wavers, but the trial continues!',
    'A clever move. The next lane awaits!',
    'You earned that advantage. I’m not finished yet!',
  ],
  generic: [
    'The final trial is underway!',
    'Every lane tests a different kind of courage.',
    'The arena is watching this turn closely.',
    'A worthy contest deserves a worthy strategy.',
    'The crown does not make this easy!',
    'Your choices are shaping the trial.',
    'The next reveal will speak for itself.',
    'Three lanes, one title—let’s see who earns it!',
    'The arena is full of surprises.',
    'A challenger who plans ahead. Interesting!',
    'The test grows more exciting each turn.',
    'I will defend this title with every card!',
    'The board is our battleground of ideas.',
    'A bold play deserves a bold response!',
    'The final round is never predictable.',
    'I can feel the momentum shifting.',
    'The arena rewards a thoughtful move.',
    'Let the cards decide the next chapter!',
    'Your strategy has my attention, challenger.',
    'This trial is worthy of the grand hall!',
  ],
  bot_lost: [
    'The trial is yours, challenger. You have my respect!',
    'The crown passes—for now. Well played!',
    'You conquered the arena. I shall prepare for our rematch!',
    'Your strategy has earned the title!',
    'The gates open to you. Congratulations!',
  ],
  bot_won: [
    'The arena stands. You fought with courage!',
    'The crown remains, but your challenge was worthy.',
    'This trial is complete. Another awaits when you return!',
    'A bold effort, challenger. Keep sharpening your deck!',
    'You tested the champion well. Until next time!',
  ],
  draw: [
    'Neither champion has yielded. The trial remains unfinished!',
    'A tie worthy of the grand arena!',
    'The crown awaits a decisive rematch!',
  ],
};

function pick<T>(items: readonly T[], random: () => number): T {
  const index = Math.min(items.length - 1, Math.max(0, Math.floor(random() * items.length)));
  return items[index];
}

function makeDialogue(
  kind: ComplexBotDialogueKind,
  lines: readonly string[],
  random: () => number,
  boss: boolean,
): ComplexBotDialogue {
  return boss
    ? { kind, text: pick(lines, random), boss: true }
    : { kind, text: pick(lines, random) };
}

export function complexBotOutcomeDialogue(
  outcome: 'bot_lost' | 'bot_won' | 'draw',
  random: () => number = Math.random,
  boss = false,
): ComplexBotDialogue {
  const lines = outcome === 'bot_lost' ? BOT_LOST_LINES : outcome === 'bot_won' ? BOT_WON_LINES : DRAW_LINES;
  return makeDialogue(outcome, boss ? BOSS_LINES[outcome] : lines, random, boss);
}

export function complexBotOpeningDialogue(
  random: () => number = Math.random,
  boss = false,
): ComplexBotDialogue {
  return makeDialogue('opening', boss ? BOSS_LINES.opening : OPENING_LINES, random, boss);
}

function laneWinner(
  lane: { id: string; factor: string },
  totals: Readonly<Record<string, Readonly<Record<string, number>>>>,
  selfId: string,
  botId: string,
  board?: readonly DialogueCard[],
): string | null {
  const self = totals[selfId]?.[lane.id];
  const bot = totals[botId]?.[lane.id];
  if (lane.factor === 'lowest_wins' && board) {
    const selfCount = board.filter((card) => !card.destroyed && card.lane === lane.id && card.ownerId === selfId).length;
    const botCount = board.filter((card) => !card.destroyed && card.lane === lane.id && card.ownerId === botId).length;
    if (selfCount === 0 && botCount === 0) return null;
    if (selfCount === 0) return botId;
    if (botCount === 0) return selfId;
  }
  if (self === undefined || bot === undefined || self === bot) return null;
  const botWins = lane.factor === 'lowest_wins' ? bot < self : bot > self;
  return botWins ? botId : selfId;
}

export function complexBotDialogueForStep(
  step: DialogueStep,
  options: {
    selfId: string;
    botId: string;
    previousLaneTotals: Readonly<Record<string, Readonly<Record<string, number>>>>;
    previousBoard?: readonly DialogueCard[];
    random?: () => number;
    genericChance?: number;
    boss?: boolean;
  },
): ComplexBotDialogue | null {
  if (step.kind === 'stage') return null;
  const random = options.random ?? Math.random;
  const boss = options.boss === true;
  const board = step.board;
  const cardById = new Map(board.map((card) => [card.instanceId, card]));

  if (step.actor_is_self === false && step.destroyed_self_card) {
    return makeDialogue('card_destroyed', boss ? BOSS_LINES.card_destroyed : CARD_DESTROYED_LINES, random, boss);
  }

  const botPowerLost = step.power_changes.some((change) =>
    change.amount < 0 && cardById.get(change.instanceId)?.ownerId === options.botId,
  );
  if (botPowerLost) return makeDialogue('power_lost', boss ? BOSS_LINES.power_lost : POWER_LOST_LINES, random, boss);

  const botAbilityIds = new Set(board
    .filter((card) => card.ownerId === options.botId && card.abilityActive !== false && card.revealed !== false)
    .map((card) => card.abilityId));
  const botReducedPlayerPower = step.power_changes.some((change) => {
    if (change.amount >= 0 || cardById.get(change.instanceId)?.ownerId !== options.selfId) return false;
    if (step.actor_is_self === false) return true;
    return step.actor_is_self === null
      && (change.sources ?? []).some((source) => botAbilityIds.has(source.sourceId));
  });
  if (botReducedPlayerPower) {
    return makeDialogue(
      'power_reduced_player',
      boss ? BOSS_LINES.power_reduced_player : POWER_REDUCED_PLAYER_LINES,
      random,
      boss,
    );
  }

  if (step.kind === 'turn_end') {
    let botTookLane = false;
    let playerTookLane = false;
    for (const lane of step.lanes) {
      const before = laneWinner(lane, options.previousLaneTotals, options.selfId, options.botId, options.previousBoard);
      const after = laneWinner(lane, step.lane_totals, options.selfId, options.botId, board);
      if (after === options.botId && before !== options.botId) botTookLane = true;
      if (after === options.selfId && before !== options.selfId) playerTookLane = true;
    }
    if (botTookLane && playerTookLane) {
      return makeDialogue('generic', boss ? BOSS_LINES.generic : COMPLEX_BOT_GENERIC_LINES, random, boss);
    }
    if (botTookLane) return makeDialogue('lane_lead', boss ? BOSS_LINES.lane_lead : LANE_LEAD_LINES, random, boss);
    if (playerTookLane) return makeDialogue('lane_lost', boss ? BOSS_LINES.lane_lost : LANE_LOST_LINES, random, boss);
    if (random() < (options.genericChance ?? 0.18)) {
      return makeDialogue('generic', boss ? BOSS_LINES.generic : COMPLEX_BOT_GENERIC_LINES, random, boss);
    }
  }

  return null;
}
