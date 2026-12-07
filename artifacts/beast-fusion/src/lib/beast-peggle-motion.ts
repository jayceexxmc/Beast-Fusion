export type PeggleMotionPoint = { x: number; y: number };
export type PathSlowRange = { start: number; end: number };

export const BEAST_PEGGLE_BOARD_WIDTH = 1000;
export const BEAST_PEGGLE_BOARD_HEIGHT = 1500;
export const BEAST_PEGGLE_LAUNCH_ORIGIN = { x: 500, y: 112 } as const;
export const BEAST_PEGGLE_AIM_GUIDE_LENGTH = 270;

export function getBeastPeggleAimAngle(point: PeggleMotionPoint): number {
  const dx = point.x - BEAST_PEGGLE_LAUNCH_ORIGIN.x;
  const dy = Math.max(1, point.y - BEAST_PEGGLE_LAUNCH_ORIGIN.y);
  return Math.max(-1.2, Math.min(1.2, Math.atan2(dx, dy)));
}

export function getBeastPeggleAimPoint(
  angle: number,
  distance = BEAST_PEGGLE_AIM_GUIDE_LENGTH,
): PeggleMotionPoint {
  return {
    x: BEAST_PEGGLE_LAUNCH_ORIGIN.x + Math.sin(angle) * distance,
    y: BEAST_PEGGLE_LAUNCH_ORIGIN.y + Math.cos(angle) * distance,
  };
}

export function getBeastPeggleAimArrowPath(
  angle: number,
  distance = BEAST_PEGGLE_AIM_GUIDE_LENGTH,
  arrowLength = 20,
  halfWidth = 12,
): string {
  const tip = getBeastPeggleAimPoint(angle, distance);
  const directionX = Math.sin(angle);
  const directionY = Math.cos(angle);
  const perpendicularX = Math.cos(angle);
  const perpendicularY = -Math.sin(angle);
  const baseX = tip.x - directionX * arrowLength;
  const baseY = tip.y - directionY * arrowLength;
  return [
    `M${baseX + perpendicularX * halfWidth} ${baseY + perpendicularY * halfWidth}`,
    `L${tip.x} ${tip.y}`,
    `L${baseX - perpendicularX * halfWidth} ${baseY - perpendicularY * halfWidth}`,
  ].join(' ');
}

// Keep shots at one steady pace. Only the final orange hit temporarily slows.
export const BEAST_PEGGLE_SHOT_SPEED = 950;
export const BEAST_PEGGLE_FINAL_HIT_SLOW_SPEED = 360;
export const BEAST_PEGGLE_FINAL_HIT_SLOW_DISTANCE = 240;
export const BEAST_PEGGLE_HIT_REVEAL_BUFFER_MS = 24;
export const BEAST_PEGGLE_TOP_TRACKING_Y = 64;
export const BEAST_PEGGLE_BOTTOM_VISIBLE_Y = 1479;

export function getVisibleShotPosition(position: PeggleMotionPoint) {
  const trackingTop = position.y < BEAST_PEGGLE_TOP_TRACKING_Y;
  return {
    x: position.x,
    y: trackingTop
      ? BEAST_PEGGLE_TOP_TRACKING_Y
      : Math.min(BEAST_PEGGLE_BOTTOM_VISIBLE_Y, position.y),
    trackingTop,
  };
}

export function pathLength(points: PeggleMotionPoint[]): number {
  let length = 0;
  for (let index = 1; index < points.length; index += 1) {
    length += Math.hypot(points[index]!.x - points[index - 1]!.x, points[index]!.y - points[index - 1]!.y);
  }
  return length;
}

function boundedSlowRange(range: PathSlowRange | undefined, totalDistance: number): PathSlowRange | undefined {
  if (!range) return undefined;
  const start = Math.max(0, Math.min(totalDistance, range.start));
  const end = Math.max(start, Math.min(totalDistance, range.end));
  return end > start ? { start, end } : undefined;
}

export function getPathTravelTimeMs(distance: number, slowRange?: PathSlowRange): number {
  const pointDistance = Math.max(0, distance);
  const range = boundedSlowRange(slowRange, pointDistance);
  if (!range) return pointDistance / BEAST_PEGGLE_SHOT_SPEED * 1000;
  const before = range.start;
  const slowed = range.end - range.start;
  const after = pointDistance - range.end;
  return (before + after) / BEAST_PEGGLE_SHOT_SPEED * 1000
    + slowed / BEAST_PEGGLE_FINAL_HIT_SLOW_SPEED * 1000;
}

export function getPegHitRevealDelayMs(distance: number, slowRange?: PathSlowRange): number {
  return getPathTravelTimeMs(distance, slowRange) + BEAST_PEGGLE_HIT_REVEAL_BUFFER_MS;
}

export function getPathDistanceAtTimeMs(elapsedMs: number, slowRange?: PathSlowRange): number {
  const elapsed = Math.max(0, elapsedMs);
  if (!slowRange || slowRange.end <= slowRange.start) {
    return elapsed / 1000 * BEAST_PEGGLE_SHOT_SPEED;
  }
  const { start, end } = slowRange;
  const fastBeforeMs = start / BEAST_PEGGLE_SHOT_SPEED * 1000;
  const slowMs = (end - start) / BEAST_PEGGLE_FINAL_HIT_SLOW_SPEED * 1000;
  const fastAfterMs = elapsed - fastBeforeMs - slowMs;
  if (elapsed <= fastBeforeMs) return elapsed / 1000 * BEAST_PEGGLE_SHOT_SPEED;
  if (elapsed <= fastBeforeMs + slowMs) {
    return start + (elapsed - fastBeforeMs) / 1000 * BEAST_PEGGLE_FINAL_HIT_SLOW_SPEED;
  }
  return end + fastAfterMs / 1000 * BEAST_PEGGLE_SHOT_SPEED;
}

export function getPathDurationMs(points: PeggleMotionPoint[], slowRange?: PathSlowRange): number {
  return getPathTravelTimeMs(pathLength(points), slowRange);
}

export function getPathPositionAtDistance(points: PeggleMotionPoint[], requestedDistance: number): PeggleMotionPoint {
  if (!points.length) return { x: 0, y: 0 };
  let remaining = Math.max(0, requestedDistance);
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]!;
    const to = points[index]!;
    const segmentLength = Math.hypot(to.x - from.x, to.y - from.y);
    if (remaining <= segmentLength || index === points.length - 1) {
      const fraction = segmentLength > 0 ? Math.min(1, remaining / segmentLength) : 0;
      return {
        x: from.x + (to.x - from.x) * fraction,
        y: from.y + (to.y - from.y) * fraction,
      };
    }
    remaining -= segmentLength;
  }
  return points[points.length - 1]!;
}

export function locatePointOnPaths(
  paths: PeggleMotionPoint[][],
  target: PeggleMotionPoint,
): { pathIndex: number; distance: number } | null {
  let best: { pathIndex: number; distance: number; miss: number } | null = null;
  for (let pathIndex = 0; pathIndex < paths.length; pathIndex += 1) {
    const points = paths[pathIndex]!;
    let travelled = 0;
    for (let index = 1; index < points.length; index += 1) {
      const from = points[index - 1]!;
      const to = points[index]!;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const segmentLength = Math.hypot(dx, dy);
      const lengthSquared = dx * dx + dy * dy;
      const projection = lengthSquared > 0
        ? Math.max(0, Math.min(1, ((target.x - from.x) * dx + (target.y - from.y) * dy) / lengthSquared))
        : 0;
      const closestX = from.x + dx * projection;
      const closestY = from.y + dy * projection;
      const miss = Math.hypot(target.x - closestX, target.y - closestY);
      if (!best || miss < best.miss) {
        best = { pathIndex, distance: travelled + segmentLength * projection, miss };
      }
      travelled += segmentLength;
    }
  }
  return best ? { pathIndex: best.pathIndex, distance: best.distance } : null;
}

export function locateHitOnPaths(
  paths: PeggleMotionPoint[][],
  hit: PeggleMotionPoint & { path_index?: number; path_distance?: number },
): { pathIndex: number; distance: number } | null {
  const pathIndex = hit.path_index;
  const distance = hit.path_distance;
  if (
    Number.isInteger(pathIndex)
    && pathIndex! >= 0
    && pathIndex! < paths.length
    && Number.isFinite(distance)
    && distance! >= 0
  ) {
    return { pathIndex: pathIndex!, distance: distance! };
  }
  return locatePointOnPaths(paths, hit);
}
