import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceBeastPeggleBucketPhase,
  BEAST_PEGGLE_BUCKET_CATCH_RADIUS,
  BEAST_PEGGLE_BUCKET_PHASE_RADIANS_PER_SECOND,
  BEAST_PEGGLE_MAX_PEGS,
  BEAST_PEGGLE_MAX_ORANGE_OBJECTIVES,
  BEAST_PEGGLE_PATTERN_COUNT,
  BEAST_PEGGLE_RAINBOW_BRICK_CHANCE,
  createBeastPeggleBoard,
  resolveBeastPeggleBounce,
  shouldCreateBeastPeggleRainbowBrick,
  simulateBeastPeggleShot,
} from "./beast-peggle-engine";

test("the save bucket phase advances continuously from its server timestamp", () => {
  assert.ok(Math.abs(
    advanceBeastPeggleBucketPhase(0, 1_000, 2_000) - BEAST_PEGGLE_BUCKET_PHASE_RADIANS_PER_SECOND,
  ) < 1e-10);
  assert.equal(advanceBeastPeggleBucketPhase(1, 2_000, 1_000), 1);
  assert.ok(advanceBeastPeggleBucketPhase(6, 0, 1_000) < Math.PI * 2);
});

test("Beast Peggle board generation is stable and contains the required targets", () => {
  const first = createBeastPeggleBoard("same-level-seed", true);
  const second = createBeastPeggleBoard("same-level-seed", true);
  assert.deepEqual(first, second);
  assert.equal(first.length, 56);
  assert.equal(first.filter((peg) => peg.kind === "orange").length, 12);
  assert.equal(first.filter((peg) => peg.kind === "green").length, 3);
  assert.equal(first.filter((peg) => peg.kind === "purple").length, 5);
  assert.equal(first.filter((peg) => peg.kind === "card").length, 1);
  const videoStyleBoard = createBeastPeggleBoard("same-level-seed", true, 25);
  assert.equal(videoStyleBoard.filter((peg) => peg.kind === "orange").length, 25);
  assert.equal(videoStyleBoard.filter((peg) => peg.kind === "green").length, 3);
  assert.equal(videoStyleBoard.filter((peg) => peg.kind === "purple").length, 5);
  assert.equal(videoStyleBoard.filter((peg) => peg.kind === "card").length, 1);
  const bricks = first.filter((peg) => peg.shape === "brick");
  assert.equal(bricks.length, 8);
  for (const clusterIds of [[9, 10, 11], [32, 33], [45, 46, 47]]) {
    const cluster = clusterIds.map((id) => first.find((peg) => peg.id === id)!);
    assert.ok(cluster.every((peg) => peg.shape === "brick" && peg.y === cluster[0].y));
    assert.ok(cluster.slice(1).every((peg, index) => peg.x - cluster[index].x === 45));
  }
  assert.equal(createBeastPeggleBoard("same-level-seed", false).some((peg) => peg.kind === "card"), false);
});

test("only version-three boards roll a deterministic five-percent rainbow brick chance", () => {
  const sampleSize = 10_000;
  const rainbowBoards = Array.from({ length: sampleSize }, (_, index) =>
    shouldCreateBeastPeggleRainbowBrick(`connected-bricks-v3:chance-${index}`),
  ).filter(Boolean).length;
  const observedChance = rainbowBoards / sampleSize;
  assert.ok(
    Math.abs(observedChance - BEAST_PEGGLE_RAINBOW_BRICK_CHANCE) < 0.01,
    `expected about 5% rainbow rolls, observed ${(observedChance * 100).toFixed(2)}%`,
  );
  assert.equal(shouldCreateBeastPeggleRainbowBrick("connected-bricks-v2:legacy"), false);

  const seed = Array.from({ length: 100 }, (_, index) => `connected-bricks-v3:visible-${index}`)
    .find(shouldCreateBeastPeggleRainbowBrick);
  assert.ok(seed, "the deterministic sample should contain a rainbow board");
  const board = createBeastPeggleBoard(seed, false);
  const rainbow = board.filter((peg) => peg.kind === "rainbow");
  assert.equal(rainbow.length, 1);
  assert.equal(rainbow[0]?.shape, "brick");
  assert.equal(rainbow[0]?.unbreakable, undefined);
  assert.deepEqual(board, createBeastPeggleBoard(seed, false));
  assert.equal(createBeastPeggleBoard("connected-bricks-v2:legacy", false)
    .some((peg) => peg.kind === "rainbow"), false);
});

test("different level seeds create distinct artistic target patterns within the board", () => {
  const seeds = ["orbit-level", "spiral-level", "wave-level", "star-level", "diamond-level"];
  const boards = seeds.map((seed) => createBeastPeggleBoard(seed, false));
  const orangePatterns = boards.map((board) => board
    .filter((peg) => peg.kind === "orange")
    .map((peg) => peg.id)
    .join(","));

  assert.ok(new Set(orangePatterns).size >= 4);
  for (const board of boards) {
    assert.equal(board.filter((peg) => peg.kind === "orange").length, 12);
    assert.equal(board.filter((peg) => peg.kind === "green").length, 3);
    assert.equal(board.filter((peg) => peg.kind === "purple").length, 5);
    assert.ok(board.every((peg) => peg.x >= 55 && peg.x <= 945 && peg.y >= 268 && peg.y <= 1167));
  }
});

test("retains 200 additional shape patterns built from curves, loops, and silhouettes", () => {
  const signatures = new Set<string>();
  for (let patternIndex = 0; patternIndex < BEAST_PEGGLE_PATTERN_COUNT; patternIndex += 1) {
    const board = createBeastPeggleBoard("pattern-catalog-stable", false, 12, patternIndex);
    assert.equal(board.filter((peg) => peg.kind === "orange").length, 12);
    assert.equal(board.filter((peg) => peg.kind === "green").length, 3);
    assert.equal(board.filter((peg) => peg.kind === "purple").length, 5);
    signatures.add(board.map((peg) => peg.kind).join(","));
  }
  assert.equal(BEAST_PEGGLE_PATTERN_COUNT, 205);
  assert.equal(signatures.size, BEAST_PEGGLE_PATTERN_COUNT);
});

test("new levels form connected, rotated brick rails from the curve catalog", () => {
  for (let patternIndex = 5; patternIndex < BEAST_PEGGLE_PATTERN_COUNT; patternIndex += 1) {
    const board = createBeastPeggleBoard(
      "connected-bricks-v1:pattern-catalog",
      true,
      25,
      patternIndex,
    );
    const rail = board.filter((peg) => peg.rotation !== undefined);
    assert.ok(rail.length >= 12, `pattern ${patternIndex} should include a connected rail`);
    assert.ok(rail.every((peg) => peg.shape === "brick"));
    assert.equal(board.filter((peg) => peg.kind === "orange").length, 25);
    assert.equal(board.filter((peg) => peg.kind === "green").length, 3);
    assert.equal(board.filter((peg) => peg.kind === "purple").length, 5);
    assert.equal(board.filter((peg) => peg.kind === "card").length, 1);
    assert.ok(board.length <= BEAST_PEGGLE_MAX_PEGS);
    assert.ok(board.every((peg) => peg.id <= BEAST_PEGGLE_MAX_PEGS));
    assert.ok(board.every((peg) => peg.x >= 55 && peg.x <= 945 && peg.y >= 230 && peg.y <= 1300));
    for (let index = 1; index < rail.length; index += 1) {
      assert.ok(
        Math.hypot(rail[index]!.x - rail[index - 1]!.x, rail[index]!.y - rail[index - 1]!.y) <= 56,
        `pattern ${patternIndex} has a gap in its brick rail`,
      );
    }
  }
});

test("new board seeds keep three randomly placed reinforced bricks and scale up to the target cap", () => {
  const seed = "connected-bricks-v2:target-progression-test";
  const first = createBeastPeggleBoard(seed, true, 25);
  const repeated = createBeastPeggleBoard(seed, true, 25);
  assert.deepEqual(first, repeated);
  const reinforced = first.filter((peg) => peg.unbreakable);
  assert.equal(reinforced.length, 3);
  assert.ok(reinforced.every((peg) => peg.shape === "brick" && peg.kind === "blue" && peg.width === 112));
  assert.equal(first.filter((peg) => peg.kind === "orange").length, 25);
  assert.equal(createBeastPeggleBoard(seed, true, 26).filter((peg) => peg.kind === "orange").length, 26);
  const capped = createBeastPeggleBoard(seed, true, BEAST_PEGGLE_MAX_ORANGE_OBJECTIVES);
  assert.equal(capped.filter((peg) => peg.kind === "orange").length, BEAST_PEGGLE_MAX_ORANGE_OBJECTIVES);
  assert.ok(capped.length <= BEAST_PEGGLE_MAX_PEGS);
  assert.equal(createBeastPeggleBoard("connected-bricks-v1:older-saved-board", false, 25)
    .some((peg) => peg.unbreakable), false);
  for (let index = 0; index < 30; index += 1) {
    const boardSeed = `connected-bricks-v2:coverage-${index}`;
    for (const target of [25, 26, BEAST_PEGGLE_MAX_ORANGE_OBJECTIVES]) {
      const board = createBeastPeggleBoard(boardSeed, index % 2 === 0, target);
      assert.equal(board.filter((peg) => peg.kind === "orange").length, target);
      assert.equal(board.filter((peg) => peg.unbreakable).length, 3);
      assert.ok(board.length <= BEAST_PEGGLE_MAX_PEGS);
    }
  }
});

test("shot simulation is deterministic and only clears pegs hit by the ball", () => {
  const board = createBeastPeggleBoard("shot-seed", false);
  const shot = simulateBeastPeggleShot({
    pegs: board,
    angle: 0,
    ballsRemaining: 10,
    bucketPhase: 0,
    previewReady: false,
  });
  const replay = simulateBeastPeggleShot({
    pegs: board,
    angle: 0,
    ballsRemaining: 10,
    bucketPhase: 0,
    previewReady: false,
  });
  assert.deepEqual(shot, replay);
  assert.ok(shot.path.length > 1);
  assert.ok(shot.score_delta >= 0);
  assert.ok(shot.balls_remaining >= 9);
  assert.equal(new Set(shot.cleared_peg_ids).size, shot.cleared_peg_ids.length);
  assert.equal(shot.orange_remaining, 12 - shot.hits.filter((hit) => hit.kind === "orange").length);
  assert.ok(shot.hits.every((hit) => hit.path_index === 0 && hit.path_distance >= 0));
  for (const hit of shot.hits) {
    const path = shot.paths[hit.path_index]!;
    let travelled = 0;
    const prefixDistances = [0];
    for (let index = 1; index < path.length; index += 1) {
      travelled += Math.hypot(path[index]!.x - path[index - 1]!.x, path[index]!.y - path[index - 1]!.y);
      prefixDistances.push(travelled);
    }
    assert.ok(
      prefixDistances.some((distance) => Math.abs(distance - hit.path_distance) < 1e-6),
      `peg ${hit.peg_id} reveal distance must be an actual recorded ball position`,
    );
  }
});

test("shots start at the visible muzzle and follow the chosen left or right angle", () => {
  const simulate = (angle: number) => simulateBeastPeggleShot({
    pegs: [],
    angle,
    ballsRemaining: 10,
    bucketPhase: 0,
    previewReady: false,
  });
  const right = simulate(0.55);
  const left = simulate(-0.55);

  assert.deepEqual(right.path[0], { x: 500, y: 112 });
  assert.deepEqual(left.path[0], { x: 500, y: 112 });
  assert.ok(right.path[1]!.x > right.path[0]!.x);
  assert.ok(left.path[1]!.x < left.path[0]!.x);
});

test("the ball rebounds from visible rails rather than empty space beside them", () => {
  const shot = simulateBeastPeggleShot({
    pegs: [],
    angle: 1.2,
    ballsRemaining: 10,
    bucketPhase: 0,
    previewReady: false,
  });

  assert.ok(shot.path.some((point) => Math.abs(point.x - 945) < 1e-6), "the right rail contact matches its visible inner face");
  assert.ok(shot.path.every((point) => point.x >= 16 && point.x <= 984), "the ball stays inside the visible board frame");
  assert.ok(
    shot.path.every((point) => point.y < 170 || point.y > 1340 || (point.x >= 55 && point.x <= 945)),
    "the ball does not pass through the visible side rails",
  );
});

test("a bucket catch saves the ball but awards points only after that ball hits a peg", () => {
  const shotFor = (pegs: ReturnType<typeof peg>[], angle: number, bucketPhase: number) => simulateBeastPeggleShot({
    pegs,
    angle,
    ballsRemaining: 10,
    bucketPhase,
    previewReady: false,
  });
  const pathDistance = (points: { x: number; y: number }[]) => points.slice(1).reduce(
    (total, point, index) => total + Math.hypot(point.x - points[index]!.x, point.y - points[index]!.y),
    0,
  );
  const launchPhaseForCatch = (shot: ReturnType<typeof shotFor>) => {
    const endpoint = shot.path.at(-1)!;
    const targetPhase = Math.asin((endpoint.x - 500) / 345);
    const arrivalSeconds = pathDistance(shot.path) / 950;
    const phase = targetPhase - arrivalSeconds * BEAST_PEGGLE_BUCKET_PHASE_RADIANS_PER_SECOND;
    return ((phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  };
  const launchPhaseForMissDistance = (
    shot: ReturnType<typeof shotFor>,
    missDistance: number,
  ) => {
    const endpoint = shot.path.at(-1)!;
    const arrivalSeconds = pathDistance(shot.path) / 950;
    const bucketX = endpoint.x - missDistance;
    const targetPhase = Math.asin((bucketX - 500) / 345);
    const phase = targetPhase - arrivalSeconds * BEAST_PEGGLE_BUCKET_PHASE_RADIANS_PER_SECOND;
    return ((phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  };
  const untouchedOrange = [peg(9, 100, 1000, "orange")];
  const emptyBase = shotFor(untouchedOrange, 0.2, 0);
  const emptyCatch = shotFor(untouchedOrange, 0.2, launchPhaseForCatch(emptyBase));
  assert.equal(emptyCatch.bucket_caught, true);
  assert.equal(emptyCatch.score_delta, 0);
  assert.equal(emptyCatch.extra_ball_awarded, true, "the bucket still saves the ball without granting points");

  assert.equal(BEAST_PEGGLE_BUCKET_CATCH_RADIUS, 130);
  for (const angle of [0.2, 1.1]) {
    const fastPath = shotFor(untouchedOrange, angle, 0);
    const insideEdge = shotFor(untouchedOrange, angle, launchPhaseForMissDistance(fastPath, 129));
    const outsideEdge = shotFor(untouchedOrange, angle, launchPhaseForMissDistance(fastPath, 131));
    assert.equal(insideEdge.bucket_caught, true, `angle ${angle} should catch near the bucket edge`);
    assert.equal(outsideEdge.bucket_caught, false, `angle ${angle} should miss beyond the hidden catch radius`);
  }

  const board = [peg(1, 500, 150, "blue"), peg(2, 100, 1000, "orange")];
  const pegBase = shotFor(board, 0.2, 0);
  assert.ok(pegBase.hits.some((hit) => hit.peg_id === 1));
  const catchPhase = launchPhaseForCatch(pegBase);
  const pegCatch = shotFor(board, 0.2, catchPhase);
  const pegMiss = shotFor(board, 0.2, catchPhase + Math.PI);
  assert.equal(pegCatch.bucket_caught, true);
  assert.equal(pegMiss.bucket_caught, false);
  assert.equal(pegCatch.score_delta - pegMiss.score_delta, 50);
});

test("long ricochet shots continue until the ball reaches the bucket", () => {
  const board = createBeastPeggleBoard("long-bounce-1", false, 25, 1);
  const shot = simulateBeastPeggleShot({
    pegs: board,
    angle: 0,
    ballsRemaining: 10,
    bucketPhase: 0,
    previewReady: false,
  });

  assert.ok(shot.path.length > 240, "the regression board should produce an extended flight");
  assert.ok(
    shot.path.at(-1)!.y >= 1500 - 30,
    "the recorded ball path must reach the bottom instead of ending midair",
  );
});

test("every generated peg pattern finishes left, straight, and right shots at the bucket", () => {
  for (let patternIndex = 0; patternIndex < BEAST_PEGGLE_PATTERN_COUNT; patternIndex += 1) {
    const board = createBeastPeggleBoard(`trajectory-completion-${patternIndex}`, false, 25, patternIndex);
    for (const angle of [-1.1, 0, 1.1]) {
      const shot = simulateBeastPeggleShot({
        pegs: board,
        angle,
        ballsRemaining: 10,
        bucketPhase: 0,
        previewReady: false,
      });
      assert.ok(
        shot.path.at(-1)!.y >= 1500 - 30,
        `pattern ${patternIndex} at angle ${angle} must finish at the bottom`,
      );
    }
  }
});

test("shot simulation supports connected-board peg IDs above the legacy 56-peg limit", () => {
  const shot = simulateBeastPeggleShot({
    pegs: [peg(57, 500, 150, "orange")],
    angle: 0,
    ballsRemaining: 10,
    bucketPhase: 0,
    previewReady: false,
  });

  assert.deepEqual(shot.cleared_peg_ids, [57]);
  assert.deepEqual(shot.hits.map((hit) => hit.peg_id), [57]);
});

test("a 25-target board resolves shots with the remaining objective count", () => {
  const board = createBeastPeggleBoard("twenty-five-target-seed", false, 25);
  const shot = simulateBeastPeggleShot({
    pegs: board,
    angle: 0,
    ballsRemaining: 10,
    bucketPhase: 0,
    previewReady: false,
  });
  assert.equal(
    shot.orange_remaining,
    25 - shot.hits.filter((hit) => hit.kind === "orange").length,
  );
});

test("brick pegs collide across their rectangular faces", () => {
  const board = [peg(1, 532, 150, "orange", "brick")];
  const shot = simulateBeastPeggleShot({
    pegs: board,
    angle: 0,
    ballsRemaining: 10,
    bucketPhase: 0,
    previewReady: false,
  });
  assert.ok(shot.hits.some((hit) => hit.peg_id === 1));
});

test("rotated brick pegs collide at their visible angle", () => {
  const board = [peg(1, 500, 190, "orange", "brick", 45)];
  const shot = simulateBeastPeggleShot({
    pegs: board,
    angle: 0,
    ballsRemaining: 10,
    bucketPhase: 0,
    previewReady: false,
  });
  assert.ok(shot.hits.some((hit) => hit.peg_id === 1));
});

test("shallow round-peg hits skim the curved edge while direct hits still bounce", () => {
  const skim = resolveBeastPeggleBounce(0.2, 0.98, -1, 0, true);
  const direct = resolveBeastPeggleBounce(1, 0, -1, 0, true);
  const brick = resolveBeastPeggleBounce(0.2, 0.98, -1, 0, false);

  assert.ok(skim.x < 0 && Math.abs(skim.x) < 0.04);
  assert.ok(skim.y > 0.95);
  assert.equal(direct.x, -0.94);
  assert.ok(Math.abs(brick.x + 0.188) < 1e-12);
});

test("a green hit opens a power-up choice after the shot settles", () => {
  const board = [peg(1, 500, 150, "green"), peg(2, 60, 80, "orange")];
  const shot = simulateBeastPeggleShot({
    pegs: board,
    angle: 0,
    ballsRemaining: 10,
    bucketPhase: 0,
    previewReady: false,
    powerup: "marker",
  });
  assert.equal(shot.preview_ready, false);
  assert.equal(shot.powerup_charges, 1);
  assert.equal(shot.powerup_choice_pending, true);
  assert.equal(shot.status, "active");
  assert.ok(shot.hits.some((hit) => hit.kind === "green"));
});

test("a saved power-up skips one shot, then activates on the following shot", () => {
  const pegs = [peg(1, 80, 1200, "orange")];
  const saved = simulateBeastPeggleShot({
    pegs,
    angle: 0,
    ballsRemaining: 10,
    bucketPhase: 0,
    previewReady: false,
    powerup: "shotgun",
    powerupCharges: 1,
    powerupSkipShots: 1,
  });

  assert.equal(saved.powerup_used, null);
  assert.equal(saved.powerup_charges, 1);
  assert.equal(saved.powerup_skip_shots, 0);
  assert.equal(saved.powerup_choice_pending, false);
  assert.equal(saved.paths.length, 1);

  const activated = simulateBeastPeggleShot({
    pegs,
    angle: 0,
    ballsRemaining: saved.balls_remaining,
    bucketPhase: saved.bucket_phase,
    previewReady: saved.preview_ready,
    powerup: "shotgun",
    powerupCharges: saved.powerup_charges,
    powerupSkipShots: saved.powerup_skip_shots,
  });

  assert.equal(activated.powerup_used, "shotgun");
  assert.equal(activated.powerup_charges, 0);
  assert.equal(activated.paths.length, 3);
});

const peg = (
  id: number,
  x: number,
  y: number,
  kind: "blue" | "orange" | "green" | "purple" | "card",
  shape: "round" | "brick" = "round",
  rotation?: number,
) => ({
  id, x, y, kind, shape, ...(rotation === undefined ? {} : { rotation }), cleared: false,
});

const shotInput = (pegs: ReturnType<typeof peg>[], powerup: "marker" | "cannon" | "acidifier" | "shotgun" | "savior", extra: Record<string, number> = {}) => ({
  pegs,
  angle: 0,
  ballsRemaining: 10,
  bucketPhase: 0,
  previewReady: false,
  powerup,
  ...extra,
});

test("Cannon breaks through consecutive pegs without bouncing", () => {
  const board = [peg(1, 500, 150, "blue"), peg(2, 500, 270, "orange"), peg(3, 40, 500, "orange")];
  const normal = simulateBeastPeggleShot({ ...shotInput(board, "marker"), powerupCharges: 0 });
  const cannon = simulateBeastPeggleShot({ ...shotInput(board, "cannon"), powerupCharges: 1 });
  assert.ok(normal.hits.some((hit) => hit.peg_id === 1));
  assert.ok(cannon.hits.some((hit) => hit.peg_id === 1));
  assert.ok(cannon.hits.some((hit) => hit.peg_id === 2));
  assert.ok(cannon.path.every((point, index) => index === 0 || point.y >= cannon.path[index - 1].y));
  assert.ok(normal.path.some((point, index) => index > 0 && point.y < normal.path[index - 1].y));
  assert.equal(cannon.powerup_used, "cannon");
});

test("reinforced brown bricks bounce ordinary shots and break only when Cannon hits them", () => {
  const reinforced = { ...peg(1, 500, 150, "blue", "brick"), unbreakable: true, width: 112 };
  const orange = peg(2, 500, 270, "orange");
  const ordinary = simulateBeastPeggleShot({
    ...shotInput([reinforced, orange], "marker"),
    powerupCharges: 0,
  });
  assert.equal(ordinary.hits.some((hit) => hit.peg_id === reinforced.id), false);
  assert.equal(ordinary.cleared_peg_ids.includes(reinforced.id), false);

  const cannon = simulateBeastPeggleShot({
    ...shotInput([reinforced, orange], "cannon"),
    powerupCharges: 1,
  });
  assert.equal(cannon.cleared_peg_ids.includes(reinforced.id), true);
  assert.equal(cannon.hits.find((hit) => hit.peg_id === reinforced.id)?.points, 0);
  assert.ok(cannon.hits.some((hit) => hit.peg_id === orange.id));
});

test("reinforced bricks remain solid on repeated contacts during the same shot", () => {
  const reinforced = { ...peg(1, 500, 150, "blue", "brick"), unbreakable: true, width: 112 };
  const shot = simulateBeastPeggleShot({
    ...shotInput([reinforced], "marker"),
    powerupCharges: 0,
  });
  let downwardToUpwardBounces = 0;
  for (let index = 2; index < shot.path.length; index += 1) {
    const previousDelta = shot.path[index - 1]!.y - shot.path[index - 2]!.y;
    const nextDelta = shot.path[index]!.y - shot.path[index - 1]!.y;
    if (previousDelta > 0 && nextDelta < 0) downwardToUpwardBounces += 1;
  }
  assert.ok(downwardToUpwardBounces >= 2, `expected repeated brick bounces, saw ${downwardToUpwardBounces}`);
  assert.equal(shot.cleared_peg_ids.includes(reinforced.id), false);
  assert.equal(shot.hits.some((hit) => hit.peg_id === reinforced.id), false);
});

test("each consecutive peg hit adds one step to the scoring multiplier", () => {
  const board = [
    peg(1, 500, 150, "blue"),
    peg(2, 500, 270, "orange"),
    peg(3, 500, 390, "purple"),
  ];
  const shot = simulateBeastPeggleShot({
    ...shotInput(board, "cannon"),
    powerupCharges: 1,
  });

  assert.deepEqual(
    shot.hits.map((hit) => [hit.peg_id, hit.points]),
    [[1, 10], [2, 30], [3, 150]],
    "direct hits score at 1×, 2×, then 3× their peg value",
  );
});

test("Acidifier clears adjacent pegs, including orange targets", () => {
  const board = [peg(1, 500, 150, "blue"), peg(2, 625, 150, "orange"), peg(3, 50, 600, "orange")];
  const shot = simulateBeastPeggleShot({ ...shotInput(board, "acidifier"), powerupCharges: 1 });
  assert.ok(shot.cleared_peg_ids.includes(1));
  assert.ok(shot.cleared_peg_ids.includes(2));
  assert.equal(shot.orange_remaining, 1);
  const trigger = shot.hits.find((hit) => hit.peg_id === 1)!;
  const splash = shot.hits.find((hit) => hit.peg_id === 2)!;
  assert.equal(splash.path_index, trigger.path_index);
  assert.equal(splash.path_distance, trigger.path_distance);
});

test("Acidifier cannot break reinforced brown bricks", () => {
  const blocker = { ...peg(2, 560, 150, "blue", "brick"), unbreakable: true, width: 112 };
  const board = [peg(1, 500, 150, "blue"), blocker, peg(3, 440, 150, "orange")];
  const shot = simulateBeastPeggleShot({ ...shotInput(board, "acidifier"), powerupCharges: 1 });
  assert.equal(shot.cleared_peg_ids.includes(blocker.id), false);
  assert.equal(shot.hits.some((hit) => hit.peg_id === blocker.id), false);
});

test("Acidifier clears a seeded random 3–6 nearby pegs per direct hit", () => {
  const board = [
    peg(1, 500, 150, "blue"),
    peg(2, 560, 150, "blue"),
    peg(3, 440, 150, "blue"),
    peg(4, 560, 200, "blue"),
    peg(5, 440, 200, "blue"),
    peg(6, 600, 200, "blue"),
    peg(7, 400, 200, "blue"),
    peg(8, 600, 100, "blue"),
    peg(9, 400, 100, "blue"),
    peg(10, 560, 150, "card"),
    peg(11, 50, 600, "orange"),
  ];
  const direct = simulateBeastPeggleShot({ ...shotInput(board, "marker"), powerupCharges: 0 });
  const input = { ...shotInput(board, "acidifier"), powerupCharges: 1, acidifierSeed: "same-request" };
  const shot = simulateBeastPeggleShot(input);
  const retry = simulateBeastPeggleShot(input);
  const directHits = new Set(direct.hits.map((hit) => hit.peg_id));
  const splashHits = shot.hits.filter((hit) => !directHits.has(hit.peg_id));

  assert.deepEqual(direct.hits.map((hit) => hit.peg_id), [1]);
  assert.ok(splashHits.length >= 3 && splashHits.length <= 6);
  assert.ok(splashHits.every((hit) => Math.hypot(hit.x - 500, hit.y - 150) <= 150));
  assert.ok(!shot.cleared_peg_ids.includes(10), "Acidifier does not consume nearby card rewards");
  assert.ok(!shot.cleared_peg_ids.includes(11), "Acidifier does not affect distant pegs");
  assert.deepEqual(shot, retry, "the same shot request produces the same random splash");
});

test("Shotgun produces three trajectories but consumes only one ball", () => {
  const board = [peg(1, 500, 150, "orange")];
  const shot = simulateBeastPeggleShot({ ...shotInput(board, "shotgun"), powerupCharges: 1 });
  assert.equal(shot.paths.length, 3);
  assert.ok(shot.balls_remaining === 9 || shot.balls_remaining === 10);
  assert.equal(shot.powerup_used, "shotgun");
  assert.ok(shot.hits.length > 0);
  assert.ok(shot.hits.every((hit) => {
    const path = shot.paths[hit.path_index];
    if (!path || hit.path_distance < 0) return false;
    const pathLength = path.slice(1).reduce(
      (distance, point, index) => distance + Math.hypot(point.x - path[index]!.x, point.y - path[index]!.y),
      0,
    );
    return hit.path_distance <= pathLength + 1e-6;
  }));
});

test("Savior preserves two shots regardless of bucket catches", () => {
  const board = [peg(1, 40, 500, "orange")];
  const first = simulateBeastPeggleShot({
    ...shotInput(board, "savior"),
    powerupCharges: 1,
    saviorSavesRemaining: 0,
    ballsRemaining: 1,
  });
  assert.equal(first.balls_remaining, 1);
  assert.equal(first.savior_saves_remaining, 1);
  assert.equal(first.saved_by_powerup, true);
  const second = simulateBeastPeggleShot({
    ...shotInput(board, "savior"),
    powerupCharges: 0,
    saviorSavesRemaining: first.savior_saves_remaining,
    ballsRemaining: 1,
  });
  assert.equal(second.balls_remaining, 1);
  assert.equal(second.savior_saves_remaining, 0);
  assert.equal(second.saved_by_powerup, true);
});
