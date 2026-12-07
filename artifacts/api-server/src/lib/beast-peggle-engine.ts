export type BeastPegglePegKind = "blue" | "orange" | "green" | "purple" | "card" | "rainbow";
export type BeastPegglePegShape = "round" | "brick";
export type BeastPegglePowerUp = "marker" | "cannon" | "acidifier" | "shotgun" | "savior";

export type BeastPegglePeg = {
  id: number;
  x: number;
  y: number;
  kind: BeastPegglePegKind;
  shape: BeastPegglePegShape;
  /** Clockwise degrees for the long axis of a brick peg. */
  rotation?: number;
  /** Brown reinforced bricks remain until a Cannon shot hits them. */
  unbreakable?: boolean;
  /** Optional long-brick width in board units. */
  width?: number;
  cleared: boolean;
};

export type BeastPegglePoint = { x: number; y: number };
type PegPlacement = Pick<BeastPegglePeg, "x" | "y" | "shape"> & { rotation?: number };

export type BeastPeggleHit = {
  peg_id: number;
  kind: BeastPegglePegKind;
  x: number;
  y: number;
  points: number;
  path_index: number;
  path_distance: number;
};

export type BeastPeggleShot = {
  path: BeastPegglePoint[];
  paths: BeastPegglePoint[][];
  hits: BeastPeggleHit[];
  cleared_peg_ids: number[];
  wall_bounces: number;
  score_delta: number;
  balls_remaining: number;
  orange_remaining: number;
  bucket_caught: boolean;
  extra_ball_awarded: boolean;
  powerup_used: BeastPegglePowerUp | null;
  powerup_charges: number;
  powerup_skip_shots: number;
  powerup_choice_pending: boolean;
  savior_saves_remaining: number;
  saved_by_powerup: boolean;
  preview_ready: boolean;
  bucket_phase: number;
  status: "active" | "won" | "lost";
  card_hit: boolean;
};

const BOARD_WIDTH = 1000;
const BOARD_HEIGHT = 1500;
const BALL_RADIUS = 16;
const PEG_RADIUS = 24;
const BRICK_PEG_WIDTH = 52;
const BRICK_PEG_HEIGHT = 30;
const CONNECTED_BRICK_SEED_PREFIXES = ["connected-bricks-v1:", "connected-bricks-v2:", "connected-bricks-v3:"] as const;
const REINFORCED_BRICK_SEED_PREFIXES = ["connected-bricks-v2:", "connected-bricks-v3:"] as const;
const REINFORCED_BRICK_WIDTH = 112;
const REINFORCED_BRICK_HEIGHT = 30;
const CONNECTED_BRICK_MAX_PATH_LENGTH = 1_700;
const CARD_RADIUS = 24;
const BALL_CAP = 20;
const STARTING_BALLS = 10;
export const BEAST_PEGGLE_MAX_PEGS = 88;
export const BEAST_PEGGLE_MAX_ORANGE_OBJECTIVES = 76;
export const BEAST_PEGGLE_BUCKET_PHASE_RADIANS_PER_SECOND = 0.017 * 60;
const FULL_TURN = Math.PI * 2;
const AIM_ORIGIN = { x: BOARD_WIDTH / 2, y: 112 };
const SHOT_DISPLAY_SPEED = 950;
const FINAL_HIT_DISPLAY_SPEED = 360;
const FINAL_HIT_SLOW_DISTANCE = 240;
export const BEAST_PEGGLE_BUCKET_CATCH_RADIUS = 130;
export const BEAST_PEGGLE_RAINBOW_BRICK_CHANCE = 0.05;
const PEG_COLUMNS = [115, 243, 371, 500, 629, 757, 885];
const PEG_ROWS = [280, 405, 530, 655, 780, 905, 1030, 1155];
const SIDE_RAILS = [
  { left: 20, top: 170, right: 38, bottom: 1340 },
  { left: 962, top: 170, right: 980, bottom: 1340 },
] as const;
const BRICK_CLUSTERS = [
  { row: 1, startColumn: 1, length: 3 },
  { row: 4, startColumn: 3, length: 2 },
  { row: 6, startColumn: 2, length: 3 },
] as const;
const LEGACY_PATTERN_COUNT = 5;
const NEW_PATTERN_FAMILY_COUNT = 20;
const VARIANTS_PER_PATTERN_FAMILY = 10;
const PATTERN_SAMPLE_COUNT = 180;
export const BEAST_PEGGLE_PATTERN_COUNT = LEGACY_PATTERN_COUNT
  + NEW_PATTERN_FAMILY_COUNT * VARIANTS_PER_PATTERN_FAMILY;

export function advanceBeastPeggleBucketPhase(phase: number, updatedAt: string | number, now = Date.now()): number {
  const anchor = typeof updatedAt === "number" ? updatedAt : Date.parse(updatedAt);
  const elapsedSeconds = Number.isFinite(anchor) ? Math.max(0, now - anchor) / 1000 : 0;
  return ((phase + elapsedSeconds * BEAST_PEGGLE_BUCKET_PHASE_RADIANS_PER_SECOND) % FULL_TURN + FULL_TURN) % FULL_TURN;
}

export function shouldCreateBeastPeggleRainbowBrick(seed: string): boolean {
  if (!seed.startsWith("connected-bricks-v3:")) return false;
  return randomFor(`beast-peggle-rainbow-chance:${seed}`)() < BEAST_PEGGLE_RAINBOW_BRICK_CHANCE;
}

function seedHash(seed: string): number {
  let value = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    value ^= seed.charCodeAt(index);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

function randomFor(seed: string): () => number {
  let value = seedHash(seed);
  return () => {
    value += 0x6d2b79f5;
    let result = value;
    result = Math.imul(result ^ (result >>> 15), result | 1);
    result ^= result + Math.imul(result ^ (result >>> 7), result | 61);
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
}

function signPower(value: number, exponent: number): number {
  return Math.sign(value) * Math.pow(Math.abs(value), exponent);
}

function samplePatternCurve(patternIndex: number, phase: number): BeastPegglePoint[] {
  const patternOffset = patternIndex - LEGACY_PATTERN_COUNT;
  const family = patternOffset % NEW_PATTERN_FAMILY_COUNT;
  const variant = Math.floor(patternOffset / NEW_PATTERN_FAMILY_COUNT);
  const variantPhase = phase + (variant / VARIANTS_PER_PATTERN_FAMILY) * FULL_TURN;
  const detail = 2 + (variant % 5);

  return Array.from({ length: PATTERN_SAMPLE_COUNT }, (_, index) => {
    const progress = index / PATTERN_SAMPLE_COUNT;
    const angle = progress * FULL_TURN + variantPhase;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let x: number;
    let y: number;

    switch (family) {
      case 0: // Orbital ellipse with a gentle wobble.
        x = 0.7 * cos;
        y = (0.58 + 0.06 * Math.sin(3 * angle + variantPhase)) * sin;
        break;
      case 1: { // Multi-turn spiral.
        const radius = 0.07 + 0.68 * progress;
        const spiralAngle = progress * FULL_TURN * (2 + variant % 3) + variantPhase;
        x = radius * Math.cos(spiralAngle);
        y = radius * 0.92 * Math.sin(spiralAngle);
        break;
      }
      case 2: // Tall serpentine wave.
        x = 0.68 * Math.sin(progress * Math.PI * detail + variantPhase);
        y = 0.78 * (2 * progress - 1);
        break;
      case 3: { // Starburst orbit.
        const radius = 0.48 + 0.16 * Math.cos((4 + variant % 5) * angle);
        x = radius * cos;
        y = radius * 0.92 * sin;
        break;
      }
      case 4: { // Rounded-square to diamond superellipse.
        const exponent = 0.58 + variant * 0.14;
        x = 0.7 * signPower(cos, exponent);
        y = 0.66 * signPower(sin, exponent);
        break;
      }
      case 5: { // Flower with a variable petal count.
        const radius = 0.45 + 0.18 * Math.cos((3 + variant % 6) * angle);
        x = radius * cos;
        y = radius * 0.92 * sin;
        break;
      }
      case 6: { // Lemniscate / infinity loop.
        const denominator = 1 + sin * sin;
        x = 0.74 * cos / denominator;
        y = 0.82 * sin * cos / denominator;
        break;
      }
      case 7: // Heart-shaped loop.
        x = 0.045 * 16 * sin * sin * sin;
        y = -0.042 * (13 * cos - 5 * Math.cos(2 * angle) - 2 * Math.cos(3 * angle) - Math.cos(4 * angle)) + 0.12;
        break;
      case 8: { // Lissajous loops.
        const horizontalFrequency = 2 + variant % 5;
        const verticalFrequency = horizontalFrequency + 1 + (variant % 2);
        x = 0.68 * Math.sin(horizontalFrequency * angle);
        y = 0.68 * Math.sin(verticalFrequency * angle + phase * 0.35);
        break;
      }
      case 9: { // Open crescent arc.
        const arcAngle = (progress - 0.5) * Math.PI * (1.45 + (variant % 4) * 0.12) + variantPhase * 0.12;
        x = -0.16 + 0.64 * Math.cos(arcAngle);
        y = 0.72 * Math.sin(arcAngle);
        break;
      }
      case 10: { // Rose curve.
        const radius = 0.18 + 0.48 * Math.abs(Math.cos((3 + variant % 5) * angle / 2));
        x = radius * cos;
        y = radius * 0.94 * sin;
        break;
      }
      case 11: // Woven horizontal loops.
        x = 0.68 * Math.sin(angle);
        y = 0.56 * Math.sin((2 + variant % 4) * angle + phase * 0.4);
        break;
      case 12: { // Rippled orbit.
        const radius = 0.48 + 0.09 * Math.sin(2 * angle) + 0.07 * Math.cos((3 + variant % 4) * angle);
        x = radius * cos;
        y = radius * 0.9 * sin;
        break;
      }
      case 13: { // Clover petals.
        const radius = 0.14 + 0.51 * Math.abs(Math.cos((3 + variant % 6) * angle / 2));
        x = radius * cos;
        y = radius * 0.9 * sin;
        break;
      }
      case 14: { // Scalloped double orbit.
        const radius = 0.49 + 0.12 * Math.cos(2 * angle) + 0.06 * Math.sin((3 + variant % 4) * angle);
        x = radius * cos;
        y = radius * 0.88 * sin;
        break;
      }
      case 15: { // Butterfly-inspired loop.
        const radius = Math.exp(Math.cos(angle)) - 2 * Math.cos(4 * angle) + Math.pow(Math.sin(angle / 12), 5);
        x = 0.14 * radius * cos;
        y = 0.14 * radius * sin;
        break;
      }
      case 16: { // Three- to seven-lobed radial ribbon.
        const radius = 0.42 + 0.17 * Math.sin((3 + variant % 5) * angle + phase * 0.25);
        x = radius * cos;
        y = radius * 0.9 * sin;
        break;
      }
      case 17: // Crown-like orbit with changing valleys.
        x = 0.69 * sin;
        y = 0.62 * cos * (0.42 + 0.58 * Math.abs(Math.cos((2 + variant % 4) * angle)));
        break;
      case 18: // Open switchback.
        x = 0.74 * (2 * progress - 1);
        y = 0.56 * (2 * progress - 1) ** 2 - 0.32 + 0.18 * Math.sin(detail * Math.PI * progress + variantPhase);
        break;
      default: // Pinched hourglass loop.
        x = 0.72 * sin * (0.58 + 0.42 * Math.cos(2 * angle));
        y = 0.7 * sin * cos * (1 + 0.3 * Math.sin(4 * angle + variantPhase));
        break;
    }

    return { x, y };
  });
}

function createConnectedBrickTrack(
  curve: BeastPegglePoint[],
  motif: number,
  boardRotation: number,
): PegPlacement[] {
  const family = (motif - LEGACY_PATTERN_COUNT) % NEW_PATTERN_FAMILY_COUNT;
  const openFamilies = new Set([1, 2, 9, 18]);
  const isOpen = openFamilies.has(family);
  const cos = Math.cos(boardRotation);
  const sin = Math.sin(boardRotation);
  const baseRoute = curve.map((point) => ({
    x: BOARD_WIDTH / 2 + (point.x * cos + point.y * sin) * BOARD_WIDTH * 0.43,
    y: BOARD_HEIGHT * 0.51 + (-point.x * sin + point.y * cos) * BOARD_HEIGHT * 0.43,
  }));
  const route = isOpen ? baseRoute : [...baseRoute, baseRoute[0]!];
  let routeLength = 0;
  for (let index = 1; index < route.length; index += 1) {
    routeLength += Math.hypot(route[index]!.x - route[index - 1]!.x, route[index]!.y - route[index - 1]!.y);
  }
  if (routeLength <= 0) return [];

  const maxOffsetX = Math.max(...baseRoute.map((point) => Math.abs(point.x - BOARD_WIDTH / 2)));
  const maxOffsetY = Math.max(...baseRoute.map((point) => Math.abs(point.y - BOARD_HEIGHT * 0.51)));
  const fitX = maxOffsetX > 0 ? (BOARD_WIDTH / 2 - 80) / maxOffsetX : 1;
  const fitY = maxOffsetY > 0 ? (BOARD_HEIGHT * 0.51 - 240) / maxOffsetY : 1;
  const scale = Math.max(0.08, Math.min(0.76, fitX, fitY, CONNECTED_BRICK_MAX_PATH_LENGTH / routeLength));
  const scaledRoute = route.map((point) => ({
    x: BOARD_WIDTH / 2 + (point.x - BOARD_WIDTH / 2) * scale,
    y: BOARD_HEIGHT * 0.51 + (point.y - BOARD_HEIGHT * 0.51) * scale,
  }));
  const scaledLength = routeLength * scale;
  const count = Math.max(12, Math.round(scaledLength / (BRICK_PEG_WIDTH + 1)));
  const spacing = scaledLength / count;
  const placements: PegPlacement[] = [];
  let segmentIndex = 0;
  let segmentStart = 0;
  for (let index = 0; index < count; index += 1) {
    const targetDistance = (index + 0.5) * spacing;
    while (segmentIndex < scaledRoute.length - 2) {
      const a = scaledRoute[segmentIndex]!;
      const b = scaledRoute[segmentIndex + 1]!;
      const segmentLength = Math.hypot(b.x - a.x, b.y - a.y);
      if (segmentStart + segmentLength >= targetDistance) break;
      segmentStart += segmentLength;
      segmentIndex += 1;
    }
    const a = scaledRoute[segmentIndex]!;
    const b = scaledRoute[segmentIndex + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segmentLength = Math.max(1e-9, Math.hypot(dx, dy));
    const amount = Math.max(0, Math.min(1, (targetDistance - segmentStart) / segmentLength));
    placements.push({
      x: a.x + dx * amount,
      y: a.y + dy * amount,
      shape: "brick",
      rotation: Math.atan2(dy, dx) * (180 / Math.PI),
    });
  }
  return placements;
}

export function createBeastPeggleBoard(
  seed: string,
  hasCard: boolean,
  objectiveCount = 12,
  requestedPatternIndex?: number,
): BeastPegglePeg[] {
  const random = randomFor(seed);
  const connectedLayout = CONNECTED_BRICK_SEED_PREFIXES.some((prefix) => seed.startsWith(prefix));
  const reinforcedLayout = REINFORCED_BRICK_SEED_PREFIXES.some((prefix) => seed.startsWith(prefix));
  const spots: Array<{ x: number; y: number }> = [];
  for (let row = 0; row < PEG_ROWS.length; row += 1) {
    for (let column = 0; column < PEG_COLUMNS.length; column += 1) {
      const stagger = row % 2 === 0 ? 0 : 18;
      spots.push({
        x: Math.max(55, Math.min(945, PEG_COLUMNS[column] + stagger + (random() - 0.5) * 32)),
        y: PEG_ROWS[row] + (random() - 0.5) * 24,
      });
    }
  }
  const brickPegIds = new Set<number>();
  for (const cluster of BRICK_CLUSTERS) {
    const members = Array.from({ length: cluster.length }, (_, offset) => {
      const column = cluster.startColumn + offset;
      const index = cluster.row * PEG_COLUMNS.length + column;
      brickPegIds.add(index + 1);
      return spots[index];
    });
    const centerX = members.reduce((sum, spot) => sum + spot.x, 0) / members.length;
    const centerY = members.reduce((sum, spot) => sum + spot.y, 0) / members.length;
    members.forEach((spot, index) => {
      spot.x = centerX + (index - (members.length - 1) / 2) * 45;
      spot.y = centerY;
    });
  }

  // Keep the original five motifs and add 200 deterministic curve variants.
  // New levels use the curve catalog as connected brick rails; older saved levels
  // keep their original 56-peg layout because their seeds do not carry this version.
  const randomPatternIndex = connectedLayout
    ? LEGACY_PATTERN_COUNT + Math.floor(random() * (BEAST_PEGGLE_PATTERN_COUNT - LEGACY_PATTERN_COUNT))
    : Math.floor(random() * BEAST_PEGGLE_PATTERN_COUNT);
  const motif = requestedPatternIndex == null
    ? randomPatternIndex
    : ((Math.floor(requestedPatternIndex) % BEAST_PEGGLE_PATTERN_COUNT) + BEAST_PEGGLE_PATTERN_COUNT)
      % BEAST_PEGGLE_PATTERN_COUNT;
  const phase = random() * Math.PI * 2;
  const rotation = random() * Math.PI * 2;
  const curve = motif >= LEGACY_PATTERN_COUNT ? samplePatternCurve(motif, phase) : null;
  const connectedTrack = connectedLayout && curve
    ? createConnectedBrickTrack(curve, motif, rotation)
    : [];
  const baseCandidates: PegPlacement[] = spots
    .map((spot, index) => ({
      ...spot,
      shape: brickPegIds.has(index + 1) ? "brick" as const : "round" as const,
    }))
    .filter((spot) => !connectedTrack.some((brick) => Math.hypot(spot.x - brick.x, spot.y - brick.y) < 46));
  const reinforcedBrickIndices = new Set<number>();
  if (reinforcedLayout) {
    const possibleIndices = baseCandidates
      .map((spot, index) => ({ spot, index }))
      .filter(({ spot }) => spot.shape === "round"
        && spot.y >= 405
        && spot.y <= 1155
        && connectedTrack.every((brick) => Math.hypot(spot.x - brick.x, spot.y - brick.y) >= 100))
      .map(({ index }) => index);
    for (let index = possibleIndices.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(random() * (index + 1));
      [possibleIndices[index], possibleIndices[swapIndex]] = [possibleIndices[swapIndex]!, possibleIndices[index]!];
    }
    for (const index of possibleIndices) {
      const spot = baseCandidates[index]!;
      if ([...reinforcedBrickIndices].some((selectedIndex) =>
        Math.hypot(spot.x - baseCandidates[selectedIndex]!.x, spot.y - baseCandidates[selectedIndex]!.y) < 180,
      )) continue;
      reinforcedBrickIndices.add(index);
      if (reinforcedBrickIndices.size === 3) break;
    }
    if (reinforcedBrickIndices.size < 3) {
      for (const index of possibleIndices) {
        if (reinforcedBrickIndices.has(index)) continue;
        const spot = baseCandidates[index]!;
        if ([...reinforcedBrickIndices].some((selectedIndex) =>
          Math.hypot(spot.x - baseCandidates[selectedIndex]!.x, spot.y - baseCandidates[selectedIndex]!.y) < 120,
        )) continue;
        reinforcedBrickIndices.add(index);
        if (reinforcedBrickIndices.size === 3) break;
      }
    }
    if (reinforcedBrickIndices.size < 3) {
      for (const index of possibleIndices) {
        reinforcedBrickIndices.add(index);
        if (reinforcedBrickIndices.size === 3) break;
      }
    }

    const requiredCandidates = Math.min(
      BEAST_PEGGLE_MAX_PEGS,
      Math.max(0, Math.floor(objectiveCount)) + 8 + Number(hasCard) + reinforcedBrickIndices.size,
    );
    let attempts = 0;
    while (baseCandidates.length + connectedTrack.length < requiredCandidates
      && baseCandidates.length + connectedTrack.length < BEAST_PEGGLE_MAX_PEGS
      && attempts < 20_000) {
      attempts += 1;
      const spot = { x: 80 + random() * 840, y: 240 + random() * 1040 };
      const tooClose = baseCandidates.some((other, index) =>
        Math.hypot(spot.x - other.x, spot.y - other.y) < (reinforcedBrickIndices.has(index) ? 94 : 68),
      ) || connectedTrack.some((other) => Math.hypot(spot.x - other.x, spot.y - other.y) < 68);
      if (!tooClose) baseCandidates.push({ ...spot, shape: "round" });
    }
  }
  const candidates: PegPlacement[] = [
    ...baseCandidates,
    ...connectedTrack,
  ];
  const ranked = baseCandidates.map((spot, index) => ({ spot, index }))
    .filter(({ index }) => !reinforcedBrickIndices.has(index))
    .map(({ spot, index }) => {
    const rawX = (spot.x - BOARD_WIDTH / 2) / (BOARD_WIDTH * 0.43);
    const rawY = (spot.y - BOARD_HEIGHT * 0.51) / (BOARD_HEIGHT * 0.43);
    const x = rawX * Math.cos(rotation) - rawY * Math.sin(rotation);
    const y = rawX * Math.sin(rotation) + rawY * Math.cos(rotation);
    const radius = Math.sqrt(x * x + y * y);
    const theta = Math.atan2(y, x);
    let contourDistance: number;
    if (motif < LEGACY_PATTERN_COUNT) {
      switch (motif) {
        case 0:
          contourDistance = Math.abs(radius - (0.53 + 0.12 * Math.sin(theta * 3 + phase)));
          break;
        case 1: {
          const turn = ((theta / FULL_TURN + phase / FULL_TURN) % 1 + 1) % 1;
          contourDistance = Math.abs(radius - (0.08 + turn * 0.82));
          break;
        }
        case 2:
          contourDistance = Math.abs(x - 0.46 * Math.sin(y * 2.7 + phase) - 0.16 * Math.sin(y * 5.2 + phase));
          break;
        case 3:
          contourDistance = Math.abs(radius - (0.48 + 0.18 * Math.cos(theta * 5 + phase)));
          break;
        default:
          contourDistance = Math.abs(Math.abs(x) + Math.abs(y) * 0.72 - (0.55 + 0.12 * Math.sin(theta * 2 + phase)));
          break;
      }
    } else {
      const distanceToCurve = curve!.reduce(
        (nearest, point) => Math.min(nearest, Math.hypot(x - point.x, y - point.y)),
        Number.POSITIVE_INFINITY,
      );
      const scallopFrequency = 2 + motif % 11;
      const curveScallop = 0.045 * Math.sin(theta * scallopFrequency + phase * (1 + motif % 4))
        + 0.022 * Math.cos(radius * (8 + motif % 7) * FULL_TURN + phase);
      contourDistance = Math.max(0, distanceToCurve + curveScallop);
    }
    return { index, score: contourDistance + random() * (motif < LEGACY_PATTERN_COUNT ? 0.13 : 0.018) };
  });
  const order = ranked.sort((a, b) => a.score - b.score).map(({ index }) => index);
  const trackStart = baseCandidates.length;
  const reservedOtherPegs = reinforcedLayout ? 8 : 9;
  const availableCandidates = candidates.length - reinforcedBrickIndices.size;
  const orangeCount = Math.max(1, Math.min(Math.floor(objectiveCount), availableCandidates - reservedOtherPegs - Number(hasCard)));
  const desiredTrackOrangeCount = connectedTrack.length
    ? Math.min(orangeCount, Math.floor(connectedTrack.length / 3), Math.max(1, Math.ceil(orangeCount * 0.25)))
    : 0;
  const trackOrangeNeededForBaseCapacity = Math.max(0, orangeCount + 8 + Number(hasCard) - ranked.length);
  const trackOrangeCount = Math.min(
    connectedTrack.length,
    orangeCount,
    Math.max(desiredTrackOrangeCount, trackOrangeNeededForBaseCapacity),
  );
  const trackOrange = new Set<number>();
  const trackOffset = connectedTrack.length
    ? Math.floor((phase / FULL_TURN) * connectedTrack.length)
    : 0;
  for (let index = 0; index < trackOrangeCount; index += 1) {
    const spreadIndex = Math.floor(((index + 0.5) * connectedTrack.length) / trackOrangeCount);
    trackOrange.add(trackStart + ((spreadIndex + trackOffset) % connectedTrack.length));
  }
  const baseOrangeCount = orangeCount - trackOrange.size;
  const greenStart = baseOrangeCount;
  const purpleStart = greenStart + 3;
  const cardIndex = purpleStart + 5;
  const orange = new Set([...order.slice(0, baseOrangeCount), ...trackOrange]);
  const green = new Set(order.slice(greenStart, purpleStart));
  const purple = new Set(order.slice(purpleStart, cardIndex));
  const cardSpot = hasCard ? order[cardIndex] : -1;

  const pegs: BeastPegglePeg[] = candidates.map((spot, index) => {
    const unbreakable = reinforcedBrickIndices.has(index);
    return {
      id: index + 1,
      x: spot.x,
      y: spot.y,
      kind: unbreakable
        ? "blue"
        : index === cardSpot
          ? "card"
          : orange.has(index)
            ? "orange"
            : green.has(index)
              ? "green"
              : purple.has(index)
                ? "purple"
                : "blue",
      shape: unbreakable ? "brick" : spot.shape,
      ...(unbreakable ? { unbreakable: true, width: REINFORCED_BRICK_WIDTH } : {}),
      ...(spot.rotation === undefined ? {} : { rotation: spot.rotation }),
      cleared: false,
    };
  });
  if (shouldCreateBeastPeggleRainbowBrick(seed)) {
    const available = pegs
      .map((peg, index) => ({ peg, index }))
      .filter(({ peg }) => peg.kind === "blue" && !peg.unbreakable && peg.rotation === undefined);
    if (available.length) {
      const pick = randomFor(`beast-peggle-rainbow-position:${seed}`)();
      const chosen = available[Math.floor(pick * available.length)]!;
      pegs[chosen.index] = { ...chosen.peg, kind: "rainbow", shape: "brick" };
    }
  }
  return pegs;
}

function pegValue(kind: BeastPegglePegKind): number {
  switch (kind) {
    case "orange": return 15;
    case "green": return 20;
    case "purple": return 50;
    case "blue": return 10;
    case "card": return 0;
    case "rainbow": return 10;
  }
}

export function resolveBeastPeggleBounce(
  vx: number,
  vy: number,
  nx: number,
  ny: number,
  canSkimCurvedPeg: boolean,
): BeastPegglePoint {
  const normalVelocity = vx * nx + vy * ny;
  if (normalVelocity >= 0) return { x: vx, y: vy };

  const speed = Math.hypot(vx, vy);
  const skimming = canSkimCurvedPeg && speed > 0 && Math.abs(normalVelocity) / speed < 0.42;
  const tangentRetention = skimming ? 0.985 : 0.94;
  const normalRestitution = skimming ? 0.14 : 0.94;
  const tangentX = vx - normalVelocity * nx;
  const tangentY = vy - normalVelocity * ny;

  return {
    x: tangentX * tangentRetention - normalVelocity * normalRestitution * nx,
    y: tangentY * tangentRetention - normalVelocity * normalRestitution * ny,
  };
}

function ballRectangleContact(
  x: number,
  y: number,
  rect: { left: number; top: number; right: number; bottom: number },
  radius: number,
): { x: number; y: number; nx: number; ny: number } | null {
  let closestX = Math.max(rect.left, Math.min(rect.right, x));
  let closestY = Math.max(rect.top, Math.min(rect.bottom, y));
  const contactX = x - closestX;
  const contactY = y - closestY;
  const distanceSquared = contactX * contactX + contactY * contactY;
  if (distanceSquared >= radius * radius) return null;

  let nx: number;
  let ny: number;
  if (distanceSquared === 0) {
    const faces = [
      { distance: x - rect.left, nx: -1, ny: 0, px: rect.left, py: y },
      { distance: rect.right - x, nx: 1, ny: 0, px: rect.right, py: y },
      { distance: y - rect.top, nx: 0, ny: -1, px: x, py: rect.top },
      { distance: rect.bottom - y, nx: 0, ny: 1, px: x, py: rect.bottom },
    ].sort((a, b) => a.distance - b.distance);
    const face = faces[0]!;
    nx = face.nx;
    ny = face.ny;
    closestX = face.px;
    closestY = face.py;
  } else {
    const distance = Math.sqrt(distanceSquared);
    nx = contactX / distance;
    ny = contactY / distance;
  }

  return {
    x: closestX + nx * (radius + 1),
    y: closestY + ny * (radius + 1),
    nx,
    ny,
  };
}

function visualTravelSeconds(distance: number, slowRange?: { start: number; end: number }): number {
  const total = Math.max(0, distance);
  if (!slowRange || slowRange.end <= slowRange.start) return total / SHOT_DISPLAY_SPEED;
  const start = Math.max(0, Math.min(total, slowRange.start));
  const end = Math.max(start, Math.min(total, slowRange.end));
  if (end <= start) return total / SHOT_DISPLAY_SPEED;
  const slowedDistance = end - start;
  return (total - slowedDistance) / SHOT_DISPLAY_SPEED + slowedDistance / FINAL_HIT_DISPLAY_SPEED;
}

type BallTrace = {
  path: BeastPegglePoint[];
  hits: BeastPeggleHit[];
  cleared_peg_ids: number[];
  wall_bounces: number;
  drop_x: number;
  path_distance: number;
  elapsed: number;
};

function traceBall(input: {
  pegs: BeastPegglePeg[];
  angle: number;
  pathIndex: number;
  alreadyCleared: Set<number>;
  cannon: boolean;
}): BallTrace {
  const angle = Math.max(-1.2, Math.min(1.2, input.angle));
  let x = AIM_ORIGIN.x;
  let y = AIM_ORIGIN.y;
  let vx = Math.sin(angle) * 12;
  let vy = Math.cos(angle) * 12;
  const path: BeastPegglePoint[] = [{ x, y }];
  const hits: BeastPeggleHit[] = [];
  const cleared = new Set<number>();
  const collided = new Set<number>();
  let pathDistance = 0;
  let wallBounces = 0;
  let elapsed = 0;
  let consecutivePegHits = 0;
  const recordPosition = () => {
    const previous = path[path.length - 1]!;
    const distance = Math.hypot(x - previous.x, y - previous.y);
    if (distance <= 0) return;
    pathDistance += distance;
    path.push({ x, y });
  };
  const activePegs = input.pegs.filter((peg) => !peg.cleared && !input.alreadyCleared.has(peg.id));

  // Every peg can collide only once, and gravity always pulls the ball toward
  // the bucket. Finish on the actual floor instead of truncating long bounces.
  for (let frame = 0; ; frame += 1) {
    elapsed = frame;
    let wallBounced = false;
    vy += 0.19;
    x += vx;
    y += vy;

    if (x < BALL_RADIUS) {
      x = BALL_RADIUS;
      vx = Math.abs(vx) * 0.96;
      wallBounces += 1;
      wallBounced = true;
    } else if (x > BOARD_WIDTH - BALL_RADIUS) {
      x = BOARD_WIDTH - BALL_RADIUS;
      vx = -Math.abs(vx) * 0.96;
      wallBounces += 1;
      wallBounced = true;
    }

    for (const rail of SIDE_RAILS) {
      const contact = ballRectangleContact(x, y, rail, BALL_RADIUS);
      if (!contact || vx * contact.nx + vy * contact.ny >= 0) continue;
      const bounce = resolveBeastPeggleBounce(vx, vy, contact.nx, contact.ny, false);
      vx = bounce.x;
      vy = bounce.y;
      x = contact.x;
      y = contact.y;
      wallBounces += 1;
      wallBounced = true;
      break;
    }
    if (wallBounced) recordPosition();

    let hitThisFrame = false;
    for (const peg of activePegs) {
      if (collided.has(peg.id)) continue;
      const dx = x - peg.x;
      const dy = y - peg.y;
      let nx: number;
      let ny: number;
      let resolvedX: number;
      let resolvedY: number;
      if (peg.shape === "brick") {
        const radians = ((peg.rotation ?? 0) * Math.PI) / 180;
        const cos = Math.cos(radians);
        const sin = Math.sin(radians);
        const localX = dx * cos + dy * sin;
        const localY = -dx * sin + dy * cos;
        const brickWidth = peg.width ?? BRICK_PEG_WIDTH;
        const brickHeight = peg.unbreakable ? REINFORCED_BRICK_HEIGHT : BRICK_PEG_HEIGHT;
        const left = -brickWidth / 2;
        const right = brickWidth / 2;
        const top = -brickHeight / 2;
        const bottom = brickHeight / 2;
        let closestX = Math.max(left, Math.min(right, localX));
        let closestY = Math.max(top, Math.min(bottom, localY));
        const contactX = localX - closestX;
        const contactY = localY - closestY;
        const distanceSquared = contactX * contactX + contactY * contactY;
        if (distanceSquared >= BALL_RADIUS * BALL_RADIUS) continue;

        if (distanceSquared === 0) {
          const faces = [
            { distance: localX - left, nx: -1, ny: 0, px: left, py: localY },
            { distance: right - localX, nx: 1, ny: 0, px: right, py: localY },
            { distance: localY - top, nx: 0, ny: -1, px: localX, py: top },
            { distance: bottom - localY, nx: 0, ny: 1, px: localX, py: bottom },
          ].sort((a, b) => a.distance - b.distance);
          const face = faces[0];
          nx = face.nx;
          ny = face.ny;
          closestX = face.px;
          closestY = face.py;
        } else {
          const distance = Math.sqrt(distanceSquared);
          nx = contactX / distance;
          ny = contactY / distance;
        }
        const worldNx = nx * cos - ny * sin;
        const worldNy = nx * sin + ny * cos;
        const resolvedLocalX = closestX + nx * (BALL_RADIUS + 1);
        const resolvedLocalY = closestY + ny * (BALL_RADIUS + 1);
        resolvedX = peg.x + resolvedLocalX * cos - resolvedLocalY * sin;
        resolvedY = peg.y + resolvedLocalX * sin + resolvedLocalY * cos;
        nx = worldNx;
        ny = worldNy;
      } else {
        const radius = (peg.kind === "card" ? CARD_RADIUS : PEG_RADIUS) + BALL_RADIUS;
        const distanceSquared = dx * dx + dy * dy;
        if (distanceSquared >= radius * radius) continue;
        if (distanceSquared === 0) {
          const speed = Math.hypot(vx, vy);
          nx = speed > 0 ? -vx / speed : 0;
          ny = speed > 0 ? -vy / speed : -1;
        } else {
          const distance = Math.sqrt(distanceSquared);
          nx = dx / distance;
          ny = dy / distance;
        }
        resolvedX = peg.x + nx * (radius + 1);
        resolvedY = peg.y + ny * (radius + 1);
      }

      // Overlapping peg hitboxes must not register while the ball is already
      // moving away from them after another collision.
      if (vx * nx + vy * ny >= 0) continue;

      const breaksPeg = !peg.unbreakable || input.cannon;
      // Reinforced bricks stay in the collision set for every later bounce.
      // Only consumable pegs should be suppressed after their first hit.
      if (breaksPeg) {
        collided.add(peg.id);
        cleared.add(peg.id);
      }
      if (!input.cannon) {
        const bounce = resolveBeastPeggleBounce(
          vx,
          vy,
          nx,
          ny,
          peg.shape === "round" && peg.kind !== "card",
        );
        vx = bounce.x;
        vy = bounce.y;
        // A perfectly vertical shot can otherwise get trapped in an endless
        // low-energy bounce loop on a flat reinforced brick. Add a small,
        // deterministic sideways deflection so the ball keeps bouncing, then
        // naturally rolls clear of the obstacle.
        if (peg.unbreakable && Math.abs(vx) < 0.8) {
          const direction = (peg.id + input.pathIndex) % 2 === 0 ? -1 : 1;
          vx += direction * 0.28;
        }
        x = resolvedX;
        y = resolvedY;
      }
      recordPosition();
      if (breaksPeg) {
        hits.push({
          peg_id: peg.id,
          kind: peg.kind,
          x: peg.x,
          y: peg.y,
          points: peg.unbreakable || peg.kind === "card" ? 0 : pegValue(peg.kind) * (++consecutivePegHits),
          path_index: input.pathIndex,
          path_distance: pathDistance,
        });
      }
      hitThisFrame = true;
      if (!input.cannon) break;
    }

    if (!hitThisFrame) recordPosition();
    if (y >= BOARD_HEIGHT - 30) {
      break;
    }
  }

  recordPosition();
  return {
    path,
    hits,
    cleared_peg_ids: [...cleared],
    wall_bounces: wallBounces,
    drop_x: x,
    path_distance: pathDistance,
    elapsed,
  };
}

export function simulateBeastPeggleShot(input: {
  pegs: BeastPegglePeg[];
  angle: number;
  ballsRemaining: number;
  bucketPhase: number;
  previewReady: boolean;
  powerup?: BeastPegglePowerUp | null;
  powerupCharges?: number;
  powerupSkipShots?: number;
  saviorSavesRemaining?: number;
  acidifierSeed?: string;
}): BeastPeggleShot {
  const powerup = input.powerup ?? null;
  const chargesBeforeShot = Math.max(0, Math.min(3, Math.floor(input.powerupCharges ?? 0)));
  const skipShotsBeforeShot = Math.max(0, Math.min(1, Math.floor(input.powerupSkipShots ?? 0)));
  const activePowerup = chargesBeforeShot > 0 && skipShotsBeforeShot === 0 ? powerup : null;
  const powerupUsed = activePowerup;
  const paths: BeastPegglePoint[][] = [];
  const hits: BeastPeggleHit[] = [];
  const cleared = new Set<number>();
  const traces: BallTrace[] = [];
  let wallBounces = 0;
  let elapsed = 0;
  const shotAngles = activePowerup === "shotgun"
    ? [-0.28, 0, 0.28].map((offset) => input.angle + offset)
    : [input.angle];

  for (const [pathIndex, angle] of shotAngles.entries()) {
    const trace = traceBall({
      pegs: input.pegs,
      angle,
      pathIndex,
      alreadyCleared: cleared,
      cannon: activePowerup === "cannon",
    });
    traces.push(trace);
    paths.push(trace.path);
    trace.hits.forEach((hit) => {
      cleared.add(hit.peg_id);
      hits.push(hit);
    });
    wallBounces += trace.wall_bounces;
    elapsed = Math.max(elapsed, trace.elapsed);
  }

  if (activePowerup === "acidifier") {
    const seed = input.acidifierSeed
      ?? `${input.angle.toFixed(6)}:${input.bucketPhase.toFixed(6)}:${input.pegs.length}`;
    for (const [hitIndex, hit] of hits.slice().entries()) {
      if (hit.kind === "card") continue;
      const nearby = input.pegs.filter((peg) =>
        peg.kind !== "card"
        && !peg.unbreakable
        && !peg.cleared
        && !cleared.has(peg.id)
        && Math.hypot(peg.x - hit.x, peg.y - hit.y) <= 150,
      );
      if (!nearby.length) continue;
      const random = randomFor(`${seed}:${hit.path_index}:${hit.peg_id}:${hitIndex}`);
      const clearCount = 3 + Math.floor(random() * 4);
      for (let index = 0; index < Math.min(clearCount, nearby.length); index += 1) {
        const pickedIndex = index + Math.floor(random() * (nearby.length - index));
        [nearby[index], nearby[pickedIndex]] = [nearby[pickedIndex]!, nearby[index]!];
        const peg = nearby[index]!;
        cleared.add(peg.id);
        hits.push({
          peg_id: peg.id,
          kind: peg.kind,
          x: peg.x,
          y: peg.y,
          points: pegValue(peg.kind),
          path_index: hit.path_index,
          path_distance: hit.path_distance,
        });
      }
    }
  }

  const finalOrangeHit = [...hits].reverse().find((hit) => hit.kind === "orange");
  const bucketCatchByPath = traces.map((trace, pathIndex) => {
    const slowRange = finalOrangeHit?.path_index === pathIndex
      ? {
          start: Math.max(0, finalOrangeHit.path_distance - FINAL_HIT_SLOW_DISTANCE),
          end: finalOrangeHit.path_distance,
        }
      : undefined;
    const arrivalPhase = input.bucketPhase
      + visualTravelSeconds(trace.path_distance, slowRange) * BEAST_PEGGLE_BUCKET_PHASE_RADIANS_PER_SECOND;
    const bucketX = BOARD_WIDTH / 2 + Math.sin(arrivalPhase) * 345;
    return Math.abs(trace.drop_x - bucketX) <= BEAST_PEGGLE_BUCKET_CATCH_RADIUS;
  });
  const bucketCaught = bucketCatchByPath.some(Boolean);
  const bucketBonusEarned = bucketCatchByPath.some(
    (caught, pathIndex) => caught && (traces[pathIndex]?.hits.length ?? 0) > 0,
  );

  const scoreDeltaFromHits = hits.reduce((sum, hit) => sum + hit.points, 0);
  let scoreDelta = scoreDeltaFromHits;
  const blueOrOrangeHits = hits.filter((hit) => hit.kind !== "card" && hit.points > 0).length;
  scoreDelta += wallBounces * 25;
  if (blueOrOrangeHits >= 4 && wallBounces === 0) scoreDelta += 50;
  if (blueOrOrangeHits >= 3 && wallBounces > 0) scoreDelta += 100;
  if (bucketBonusEarned) scoreDelta += 50;

  const chargesAfterUse = Math.max(0, chargesBeforeShot - (activePowerup ? 1 : 0));
  const nextPowerupCharges = Math.min(3, chargesAfterUse + hits.filter((hit) => hit.kind === "green").length);
  const savedChargesBeforeShot = Math.max(0, Math.min(6, Math.floor(input.saviorSavesRemaining ?? 0)));
  let nextSaviorSaves = savedChargesBeforeShot + (activePowerup === "savior" ? 2 : 0);
  const savedByPowerup = nextSaviorSaves > 0;
  if (savedByPowerup) nextSaviorSaves -= 1;
  const actualBallSaved = savedByPowerup;

  const remainingOrange = input.pegs.filter(
    (peg) => peg.kind === "orange" && !peg.cleared && !cleared.has(peg.id),
  ).length;
  let ballsRemaining = Math.max(0, input.ballsRemaining - (actualBallSaved ? 0 : 1));
  const extraBallAwarded = (bucketCaught || scoreDelta >= 250) && ballsRemaining < BALL_CAP;
  if (extraBallAwarded) ballsRemaining += 1;

  const status = remainingOrange === 0 ? "won" : ballsRemaining === 0 ? "lost" : "active";
  if (status === "won") scoreDelta += ballsRemaining * 25;

  const powerupChoicePending = status === "active" && nextPowerupCharges > chargesAfterUse;
  const nextPowerupSkipShots = status === "active" ? Math.max(0, skipShotsBeforeShot - 1) : 0;
  const nextPhase = (input.bucketPhase + elapsed * 0.017) % (Math.PI * 2);
  const powerupCharges = nextPowerupCharges;
  return {
    path: paths[0] ?? [],
    paths,
    hits,
    cleared_peg_ids: [...cleared].sort((a, b) => a - b),
    wall_bounces: wallBounces,
    score_delta: scoreDelta,
    balls_remaining: ballsRemaining,
    orange_remaining: remainingOrange,
    bucket_caught: bucketCaught,
    extra_ball_awarded: extraBallAwarded,
    powerup_used: powerupUsed,
    powerup_charges: powerupCharges,
    powerup_skip_shots: nextPowerupSkipShots,
    powerup_choice_pending: powerupChoicePending,
    savior_saves_remaining: nextSaviorSaves,
    saved_by_powerup: savedByPowerup,
    preview_ready: powerup === "marker"
      && nextPowerupCharges > 0
      && nextPowerupSkipShots === 0
      && !powerupChoicePending,
    bucket_phase: nextPhase,
    status,
    card_hit: hits.some((hit) => hit.kind === "card"),
  };
}

export const BEAST_PEGGLE_STARTING_BALLS = STARTING_BALLS;
export const BEAST_PEGGLE_BALL_CAP = BALL_CAP;
export const BEAST_PEGGLE_BOARD_SIZE = { width: BOARD_WIDTH, height: BOARD_HEIGHT };
