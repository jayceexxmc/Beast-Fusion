export const WEEKLY_MINIGAMES = {
  blackjack: { name: 'Blackjack', metric: 'Coins won', verb: 'Win coins in Blackjack', playPath: '/minigames', rule: 'Positive coins paid out for completed Blackjack wins are added together. Wagers and losses do not count.' },
  chess: { name: 'Chess', metric: 'Wins', verb: 'Win a Chess game', playPath: '/minigames/chess', rule: 'Wins count once. Draws, resignations and unfinished games do not count.' },
  checkers: { name: 'Checkers', metric: 'Wins', verb: 'Win a Checkers game', playPath: '/minigames/checkers', rule: 'Wins count once. Draws, resignations and unfinished games do not count.' },
  beastdoku: { name: 'Beastdoku', metric: 'Puzzles cleared', verb: 'Solve a Beastdoku puzzle', playPath: '/minigames/beastdoku', rule: 'Solved puzzles count once. Replaced or unfinished puzzles do not count.' },
  animalquiz: { name: 'Animal Art Quiz', metric: 'Best streak', verb: 'Build a correct-answer streak', playPath: '/minigames/animal-quiz', rule: 'The highest correct-answer streak from one run this Eastern week ranks the board. Three wrong answers end a run; paused runs do not score until resumed.' },
  bibletrivia: { name: 'Bible Trivia', metric: 'Best streak', verb: 'Build a correct-answer streak', playPath: '/minigames/bible-trivia', rule: 'The highest correct-answer streak from one run this Eastern week ranks the board. Three misses end a run; offline results are added when you reconnect.' },
  connect_four: { name: 'Connect Four', metric: 'Wins', verb: 'Win a Connect Four match', playPath: '/minigames', rule: 'Wins count once. Losses, draws, and unfinished matches do not count.' },
} as const;

export type WeeklyMinigame = keyof typeof WEEKLY_MINIGAMES;
export type WeeklyBoardKey = WeeklyMinigame | `${WeeklyMinigame}_${string}`;
type BoardOption = { value: string; label: string };

export type WeeklyBoardInfo = {
  key: WeeklyBoardKey;
  baseGame: WeeklyMinigame;
  name: string;
  metric: string;
  verb: string;
  playPath: string;
  rule: string;
  selection: string | null;
  archivedCombined: boolean;
};

const DIFFICULTIES: Partial<Record<WeeklyMinigame, BoardOption[]>> = {
  chess: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }, { value: 'online', label: 'Multiplayer' }],
  checkers: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }, { value: 'online', label: 'Multiplayer' }],
  beastdoku: [{ value: 'easiest', label: 'Easy' }, { value: 'easy', label: 'Normal' }, { value: 'normal', label: 'Hard' }],
  connect_four: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }, { value: 'online', label: 'Multiplayer' }],
};

export function weeklyBoardOptions(game: WeeklyMinigame): BoardOption[] {
  const difficulties = DIFFICULTIES[game];
  return difficulties ? [...difficulties, { value: 'combined', label: 'Combined history' }] : [];
}

export function weeklyBoardKey(game: WeeklyMinigame, selection?: string | null): WeeklyBoardKey {
  if (!selection) return game;
  if (selection === 'combined') return game;
  if ((game === 'connect_four' || game === 'chess' || game === 'checkers') && selection === 'online') return `${game}_online` as WeeklyBoardKey;
  return `${game}_${selection}` as WeeklyBoardKey;
}

export function weeklyBoardInfo(boardKey: string): WeeklyBoardInfo | null {
  const game = (Object.keys(WEEKLY_MINIGAMES) as WeeklyMinigame[])
    .sort((a, b) => b.length - a.length)
    .find(candidate => boardKey === candidate || boardKey.startsWith(`${candidate}_`));
  if (!game) return null;
  const base = WEEKLY_MINIGAMES[game];
  const options = weeklyBoardOptions(game);
  if (boardKey === game) {
    const archivedCombined = options.length > 0;
    return {
      key: game,
      baseGame: game,
      ...base,
      name: archivedCombined ? `${base.name} · Combined history` : base.name,
      rule: archivedCombined
        ? 'This board keeps results from weeks before difficulty boards were separated. New results count on their individual boards.'
        : base.rule,
      selection: archivedCombined ? 'combined' : null,
      archivedCombined,
    };
  }
  const option = options.find(candidate => weeklyBoardKey(game, candidate.value) === boardKey);
  if (!option) return null;
  const name = `${base.name} · ${option.label}`;
  let rule: string = base.rule;
  if ((game === 'chess' || game === 'checkers') && option.value === 'online') {
    rule = 'Completed player-versus-player wins count here. Solo wins count on the separate Easy, Normal, and Hard boards.';
  } else if (game === 'chess' || game === 'checkers') {
    rule = `Only ${option.label} wins count on this board. Draws, resignations and unfinished games do not count.`;
  } else if (game === 'beastdoku') {
    rule = `Only solved ${option.label} puzzles count on this board. Replaced or unfinished puzzles do not count.`;
  } else if (game === 'connect_four' && option.value === 'online') {
    rule = 'Completed multiplayer wins count here. Solo wins count on the separate Easy, Normal, or Hard boards.';
  } else if (game === 'connect_four') {
    rule = `Only completed solo wins against the ${option.label} bot count here. Multiplayer wins count on their separate board.`;
  }
  return { key: boardKey as WeeklyBoardKey, baseGame: game, ...base, ...(option.value === 'online' ? { playPath: '/minigames' } : {}), name, rule, selection: option.value, archivedCombined: false };
}

export function weeklyBoardHref(game: WeeklyMinigame, selection?: string | null, week?: string): string {
  const options = weeklyBoardOptions(game);
  const value = selection ?? options[0]?.value;
  const params = new URLSearchParams();
  if (value) params.set('difficulty', value);
  if (week) params.set('week', week);
  const query = params.toString();
  return `/minigames/leaderboard/${game}${query ? `?${query}` : ''}`;
}

export const isWeeklyMinigame = (game: string): game is WeeklyBoardKey => weeklyBoardInfo(game) !== null;
