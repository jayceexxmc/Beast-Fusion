import {
  CONNECT_FOUR_REWARDS,
  chooseConnectFourBotColumn,
  createConnectFour,
  dropConnectFourPiece,
  type ConnectFourDifficulty,
  type ConnectFourPosition,
} from '@workspace/game-engines/connect-four';

export type OfflineConnectFourOutcome = 'playing' | 'win' | 'draw' | 'loss';
export type OfflineConnectFourGame = {
  difficulty: ConnectFourDifficulty;
  position: ConnectFourPosition;
  outcome: OfflineConnectFourOutcome;
};

export const OFFLINE_CONNECT_FOUR_REWARDS = CONNECT_FOUR_REWARDS;

export function createOfflineConnectFourGame(
  difficulty: ConnectFourDifficulty,
  seed: number,
): OfflineConnectFourGame {
  return { difficulty, position: createConnectFour(1, 2, seed), outcome: 'playing' };
}

export function advanceOfflineConnectFour(
  game: OfflineConnectFourGame,
  column: number,
): OfflineConnectFourGame {
  if (game.outcome !== 'playing') throw new Error('This Connect Four game has ended.');

  const humanMove = dropConnectFourPiece(game.position, column, 1);
  if (humanMove.won) return { ...game, position: humanMove.position, outcome: 'win' };
  if (humanMove.draw) return { ...game, position: humanMove.position, outcome: 'draw' };

  const botColumn = chooseConnectFourBotColumn(humanMove.position, 2, game.difficulty);
  const botMove = dropConnectFourPiece(humanMove.position, botColumn, 2);
  return {
    ...game,
    position: botMove.position,
    outcome: botMove.won ? 'loss' : botMove.draw ? 'draw' : 'playing',
  };
}
