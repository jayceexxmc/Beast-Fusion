export type YouKnowHandScrollAxis = 'x' | 'y';
export type YouKnowHandGestureMode = 'pending' | 'scroll' | 'play';

export function youKnowHandScrollDelta(
  axis: YouKnowHandScrollAxis,
  deltaX: number,
  deltaY: number,
  scale: number,
): number {
  if (axis === 'x') return deltaX;
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return deltaY / safeScale;
}

export function chooseYouKnowHandGesture(input: {
  moved: number;
  canPlay: boolean;
  projectedTowardDiscard: number;
  alignmentWithDiscard: number;
  canScroll: boolean;
  scrollDelta: number;
}): YouKnowHandGestureMode {
  if (input.moved < 8) return 'pending';
  if (input.canScroll && Math.abs(input.scrollDelta) >= 8) return 'scroll';
  if (input.canPlay && input.projectedTowardDiscard >= 14 && input.alignmentWithDiscard >= 0.45) {
    return 'play';
  }
  return 'pending';
}
