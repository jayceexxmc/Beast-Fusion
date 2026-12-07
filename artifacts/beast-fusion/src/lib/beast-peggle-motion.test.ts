import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BEAST_PEGGLE_LAUNCH_ORIGIN,
  BEAST_PEGGLE_FINAL_HIT_SLOW_DISTANCE,
  BEAST_PEGGLE_FINAL_HIT_SLOW_SPEED,
  BEAST_PEGGLE_HIT_REVEAL_BUFFER_MS,
  BEAST_PEGGLE_SHOT_SPEED,
  getBeastPeggleAimAngle,
  getBeastPeggleAimPoint,
  getPathDistanceAtTimeMs,
  getPathDurationMs,
  getPathPositionAtDistance,
  getPathTravelTimeMs,
  getPegHitRevealDelayMs,
  getVisibleShotPosition,
  locateHitOnPaths,
  locatePointOnPaths,
  pathLength,
} from './beast-peggle-motion';

test('aim guide, pointer angle, and launch muzzle share one direction', () => {
  const angle = 0.73;
  const aimPoint = getBeastPeggleAimPoint(angle);
  assert.deepEqual(BEAST_PEGGLE_LAUNCH_ORIGIN, { x: 500, y: 112 });
  assert.ok(Math.abs(getBeastPeggleAimAngle(aimPoint) - angle) < 1e-10);
  assert.ok(aimPoint.x > BEAST_PEGGLE_LAUNCH_ORIGIN.x);
  assert.ok(aimPoint.y > BEAST_PEGGLE_LAUNCH_ORIGIN.y);
});

test('ball pace is consistent across paths regardless of point count', () => {
  const straight = [{ x: 0, y: 0 }, { x: 0, y: 700 }];
  const sampled = [{ x: 0, y: 0 }, { x: 100, y: 200 }, { x: 0, y: 400 }, { x: 100, y: 600 }];
  assert.equal(getPathDurationMs(straight), 700 / BEAST_PEGGLE_SHOT_SPEED * 1000);
  assert.ok(Math.abs(getPathDurationMs(sampled) - pathLength(sampled) / BEAST_PEGGLE_SHOT_SPEED * 1000) < 1e-9);
  assert.equal(getPathDistanceAtTimeMs(1000), 950);
});

test('only the final target segment uses slow motion', () => {
  const start = 600;
  const end = start + BEAST_PEGGLE_FINAL_HIT_SLOW_DISTANCE;
  const slowedMs = (end - start) / BEAST_PEGGLE_FINAL_HIT_SLOW_SPEED * 1000;
  assert.equal(getPathTravelTimeMs(start), start / BEAST_PEGGLE_SHOT_SPEED * 1000);
  assert.equal(getPathDistanceAtTimeMs(start / BEAST_PEGGLE_SHOT_SPEED * 1000, { start, end }), start);
  assert.equal(
    getPathDistanceAtTimeMs(start / BEAST_PEGGLE_SHOT_SPEED * 1000 + slowedMs, { start, end }),
    end,
  );
});

test('peg reveals wait until the ball reaches its hit distance plus a render-frame buffer', () => {
  const distance = 420;
  assert.equal(
    getPegHitRevealDelayMs(distance),
    getPathTravelTimeMs(distance) + BEAST_PEGGLE_HIT_REVEAL_BUFFER_MS,
  );
  const slowRange = { start: 300, end: 540 };
  assert.equal(
    getPegHitRevealDelayMs(420, slowRange),
    getPathTravelTimeMs(420, slowRange) + BEAST_PEGGLE_HIT_REVEAL_BUFFER_MS,
  );
});

test('path helpers interpolate by arc length and locate peg impacts', () => {
  const path = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 4 }];
  assert.deepEqual(getPathPositionAtDistance(path, 5), { x: 3, y: 2 });
  assert.deepEqual(locatePointOnPaths([path], { x: 3, y: 2 }), { pathIndex: 0, distance: 5 });
});

test('peg hit timing prefers the server-reported path over a nearby overlapping path', () => {
  const paths = [
    [{ x: 0, y: 0 }, { x: 10, y: 0 }],
    [{ x: 0, y: 20 }, { x: 10, y: 20 }],
  ];
  const hit = { x: 5, y: 0, path_index: 1, path_distance: 7 };
  assert.deepEqual(locateHitOnPaths(paths, hit), { pathIndex: 1, distance: 7 });
  assert.deepEqual(locateHitOnPaths(paths, { x: 5, y: 0 }), { pathIndex: 0, distance: 5 });
});

test('keeps the projectile visible when a long bounce leaves the top or bottom edge', () => {
  assert.deepEqual(getVisibleShotPosition({ x: 420, y: -180 }), {
    x: 420,
    y: 64,
    trackingTop: true,
  });
  assert.deepEqual(getVisibleShotPosition({ x: 420, y: 400 }), {
    x: 420,
    y: 400,
    trackingTop: false,
  });
  assert.deepEqual(getVisibleShotPosition({ x: 420, y: 1494 }), {
    x: 420,
    y: 1479,
    trackingTop: false,
  });
});
