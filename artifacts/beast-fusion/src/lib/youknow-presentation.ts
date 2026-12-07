import type { MiniPlayer, MiniResult } from './minigames-db';

export const YOUKNOW_SLIDE_MS = 350;
export const YOUKNOW_BOT_SLIDE_MS = 1100;
// Keep staggered draw cards from piling up during the review window.
export const YOUKNOW_DRAW_STAGGER_MS = 30;

/** Bots have no real wallet. Their scored result is the server's uncapped payout. */
export function youKnowDisplayCoins(result: Pick<MiniResult, 'coins' | 'scored_coins'>, bot: boolean) {
  return bot ? result.scored_coins ?? result.coins : result.coins;
}

export type TablePoint = { x: number; y: number };
type Bounds = { left: number; top: number; right: number; width: number; height: number };
export type ScreenRect = { left: number; top: number; right: number; bottom: number };

/** Accept a card dropped on the pile or released after traveling halfway toward it. */
export function reachedYouKnowDiscard(start: TablePoint, current: TablePoint, target: ScreenRect) {
  const targetCenter = { x: (target.left + target.right) / 2, y: (target.top + target.bottom) / 2 };
  const towardX = targetCenter.x - start.x;
  const towardY = targetCenter.y - start.y;
  const distance = Math.hypot(towardX, towardY);
  const movedX = current.x - start.x;
  const movedY = current.y - start.y;
  if (distance < 1 || Math.hypot(movedX, movedY) < 18) return false;

  const padding = 12;
  const droppedOnPile = current.x >= target.left - padding && current.x <= target.right + padding
    && current.y >= target.top - padding && current.y <= target.bottom + padding;
  if (droppedOnPile) return true;

  const progress = (movedX * towardX + movedY * towardY) / distance;
  const offCourse = Math.abs(movedX * towardY - movedY * towardX) / distance;
  return progress >= distance * 0.5 && offCourse <= Math.max(64, distance * 0.4);
}

/** Convert measured viewport positions into the table's own coordinate space. */
export function youKnowTablePoint(point: TablePoint, board: Bounds, size: { width: number; height: number }, rotated: boolean): TablePoint {
  if (rotated) return {
    x: (point.y - board.top) * size.width / Math.max(1, board.height),
    y: (board.right - point.x) * size.height / Math.max(1, board.width),
  };
  return {
    x: (point.x - board.left) * size.width / Math.max(1, board.width),
    y: (point.y - board.top) * size.height / Math.max(1, board.height),
  };
}

/** Keep every newly observed public play, not only the newest opponent's card. */
export function newYouKnowPlays(players: MiniPlayer[], seen: Map<number, number>) {
  const plays: { seat: number; play: NonNullable<MiniPlayer['last_played']> }[] = [];
  for (const player of players) {
    const step = player.last_played?.step ?? -1;
    if (player.last_played && step > (seen.get(player.seat) ?? -1)) plays.push({ seat: player.seat, play: player.last_played });
    seen.set(player.seat, step);
  }
  return plays.sort((a, b) => a.play.step - b.play.step);
}
