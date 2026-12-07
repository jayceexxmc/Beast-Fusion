export type TrophyWarsSide = 'north' | 'south';
export type TrophyWarsForm = 'standard' | 'invaluable' | 'monochrome' | 'gold';
export type TrophyWarsClass =
  | 'defender'
  | 'leaper'
  | 'all_rounder'
  | 'exploder'
  | 'ranger'
  | 'offenser';

export type TrophyWarsPowerUpType =
  | 'extra_hit'
  | 'extra_movement'
  | 'hit_chance'
  | 'counter_chance'
  | 'base_health'
  | 'trophy_health';

export type TrophyWarsOutcome = 'hit' | 'miss' | 'protect' | 'counter';
export type TrophyWarsAttackOutcome = TrophyWarsOutcome | 'explosion';

export type TrophyWarsLastEvent = {
  kind: string;
  attacker_id?: string | null;
  target_id?: string | null;
  attacker_outcome?: string | null;
  target_outcome?: string | null;
  attacker_knocked_out?: boolean;
  target_knocked_out?: boolean;
  [key: string]: unknown;
};

export type TrophyWarsBotAttackEvent = {
  event_id: string;
  kind: 'trophy_attack' | 'base_attack' | 'trophy_attacks_forest_bear';
  attacker_id: string;
  target_id?: string | null;
  base_side?: TrophyWarsSide | null;
  attacker_outcome: TrophyWarsAttackOutcome;
  target_outcome?: TrophyWarsAttackOutcome | null;
  attacker_damage?: number;
  target_damage?: number;
  damage?: number;
  target_knocked_out?: boolean;
  attacker_knocked_out?: boolean;
  attacker_odds?: Record<TrophyWarsOutcome, number>;
};

export const TROPHY_WARS_FOREST_BEAR_ODDS: Record<TrophyWarsOutcome, number> = {
  hit: 40,
  miss: 60,
  protect: 0,
  counter: 0,
};

export type TrophyWarsNode = {
  id: string;
  row: number;
  column: number;
  x: number;
  y: number;
};

export type TrophyWarsEdge = [string, string];

export type TrophyWarsPiece = {
  id: string;
  side: TrophyWarsSide;
  owner_user_id?: string | null;
  trophy_id: string;
  trophy_name: string;
  image_url: string;
  image_path?: string | null;
  form: TrophyWarsForm;
  class: TrophyWarsClass;
  node_id: string | null;
  hp: number;
  max_hp: number;
  damage_bonus: number;
  movement_bonus: number;
  hit_bonus: number;
  counter_bonus: number;
  attack_bonus_stacks?: number;
  defense_bonus_stacks?: number;
  knockouts: number;
};

export type TrophyWarsForestBear = {
  id: 'forest_bear';
  trophy_id: string | null;
  trophy_name: string;
  image_path?: string | null;
  image_url?: string;
  node_id: string | null;
  hp: number;
  max_hp: number;
  active: boolean;
};

export type TrophyWarsForestBearEvent = {
  id: string;
  kind: 'forest_bear_spawn' | 'forest_bear_move' | 'forest_bear_attack';
  target_id?: string;
  outcome?: 'hit' | 'miss';
  damage?: number;
  target_knocked_out?: boolean;
};

export type TrophyWarsPowerUp = {
  id: string;
  node_id: string;
  type: TrophyWarsPowerUpType;
  collected_by: string | null;
};

export function trophyWarsAvailablePowerUpsByNode(
  powerups: TrophyWarsPowerUp[],
): Map<string, TrophyWarsPowerUp[]> {
  const available = new Map<string, TrophyWarsPowerUp[]>();
  for (const powerup of powerups) {
    if (powerup.collected_by) continue;
    const nodePowerups = available.get(powerup.node_id) ?? [];
    nodePowerups.push(powerup);
    available.set(powerup.node_id, nodePowerups);
  }
  return available;
}

export type TrophyWarsBoardState = {
  map_id?: string;
  map_name?: string;
  forest_bear?: TrophyWarsForestBear | null;
  forest_bear_spawn_turn?: number;
  forest_bear_events?: TrophyWarsForestBearEvent[];
  bot_attack_events?: TrophyWarsBotAttackEvent[];
  base_nodes?: Record<TrophyWarsSide, string[]>;
  nodes: TrophyWarsNode[];
  edges: TrophyWarsEdge[];
  pieces: TrophyWarsPiece[];
  powerups: TrophyWarsPowerUp[];
  base_hp: Record<TrophyWarsSide, number>;
  active_side: TrophyWarsSide;
  turn_number: number;
  moves_used: number;
  attacks_used?: number;
  attack_used: boolean;
  turn_expires_at: string | null;
  winner: TrophyWarsSide | null;
  co_op_status?: 'solo' | 'waiting' | 'playing' | 'bot';
  co_op_host_user_id?: string;
  co_op_user_id?: string | null;
  co_op_bot_user_id?: string | null;
  co_op_left_user_id?: string | null;
  co_op_moves?: Record<string, number>;
  player_stats?: Record<string, { knockouts: number; base_hits: number }>;
  last_event?: TrophyWarsLastEvent | null;
};

export type TrophyWarsBoardViewProps = {
  state: TrophyWarsBoardState;
  inspectionPiece?: TrophyWarsPiece | null;
  canAttackInspection?: boolean;
  onCloseInspection?: () => void;
  onAttackInspection?: () => void;
  mySide: TrophyWarsSide;
  playerName: string;
  selectedPieceId: string | null;
  supportPieceId?: string | null;
  validMoveNodeIds: string[];
  validAttackPieceIds: string[];
  validBearAttack: boolean;
  skipBattleAnimations?: boolean;
  onSelectPiece: (pieceId: string) => void;
  onSelectBear: () => void;
  onSelectNode: (nodeId: string) => void;
  onDropPiece?: (pieceId: string, nodeId: string) => void;
};

export const TROPHY_WARS_CLASS_RULES: Record<TrophyWarsClass, {
  label: string;
  maxPerTeam: number;
  movement: number;
  hits: number;
  spinner: Record<TrophyWarsOutcome, number>;
}> = {
  defender: {
    label: 'Tank',
    maxPerTeam: 1,
    movement: 1,
    hits: 2,
    spinner: { hit: 20, miss: 50, protect: 20, counter: 10 },
  },
  leaper: {
    label: 'Leaper',
    maxPerTeam: 2,
    movement: 2,
    hits: 1,
    spinner: { hit: 25, miss: 40, protect: 25, counter: 10 },
  },
  all_rounder: {
    label: 'All Rounder',
    maxPerTeam: 3,
    movement: 1,
    hits: 1,
    spinner: { hit: 30, miss: 30, protect: 20, counter: 20 },
  },
  exploder: {
    label: 'Exploder',
    maxPerTeam: 1,
    movement: 1,
    hits: 1,
    spinner: { hit: 0, miss: 100, protect: 0, counter: 0 },
  },
  ranger: {
    label: 'Ranger',
    maxPerTeam: 1,
    movement: 1,
    hits: 1,
    spinner: { hit: 40, miss: 40, protect: 10, counter: 10 },
  },
  offenser: {
    label: 'Offenser',
    maxPerTeam: 2,
    movement: 1,
    hits: 1,
    spinner: { hit: 50, miss: 35, protect: 0, counter: 15 },
  },
};

// The supplied Ridgeback Pines map has a 3-by-7 path grid.
const columnX = [21.3, 50, 78.5];
const rowY = [21.5, 31.3, 40.6, 50, 59.6, 69.2, 78.8];

export const TROPHY_WARS_NODES: TrophyWarsNode[] = rowY.flatMap((y, row) =>
  columnX.map((x, column) => ({
    id: `r${row}c${column}`,
    row,
    column,
    x,
    y,
  })),
);

export const TROPHY_WARS_EDGES: TrophyWarsEdge[] = (() => {
  const edges: TrophyWarsEdge[] = [];
  const add = (a: string, b: string) => edges.push([a, b]);
  for (let row = 0; row < rowY.length; row++) {
    for (let column = 0; column < columnX.length; column++) {
      if (column < columnX.length - 1) add(`r${row}c${column}`, `r${row}c${column + 1}`);
      if (row < rowY.length - 1) {
        add(`r${row}c${column}`, `r${row + 1}c${column}`);
        if (column > 0) add(`r${row}c${column}`, `r${row + 1}c${column - 1}`);
        if (column < columnX.length - 1) add(`r${row}c${column}`, `r${row + 1}c${column + 1}`);
      }
    }
  }
  return edges;
})();

export function trophyWarsNeighbors(nodeId: string, edges = TROPHY_WARS_EDGES): string[] {
  return edges.flatMap(([a, b]) => a === nodeId ? [b] : b === nodeId ? [a] : []);
}

function canLeapOver(piece: TrophyWarsPiece, blocker: TrophyWarsPiece | undefined) {
  return !!blocker && piece.class === 'leaper' && blocker.side !== piece.side;
}

export function trophyWarsLegalMoves(
  piece: TrophyWarsPiece,
  pieces: TrophyWarsPiece[],
  edges = TROPHY_WARS_EDGES,
  nodes: TrophyWarsNode[] = TROPHY_WARS_NODES,
  baseNodes?: Record<TrophyWarsSide, string[]>,
): string[] {
  if (!piece.node_id) {
    const occupied = new Set(pieces.filter((entry) => entry.node_id && entry.hp > 0).map((entry) => entry.node_id));
    const rows = nodes.map((node) => node.row);
    const deploymentRow = piece.side === 'south' ? Math.max(...rows) : Math.min(...rows);
    const homeNodeIds = baseNodes?.[piece.side] ?? nodes
      .filter((node) => node.row === deploymentRow)
      .map((node) => node.id);
    return homeNodeIds.filter((id) => nodes.some((node) => node.id === id) && !occupied.has(id));
  }
  const maxSteps = TROPHY_WARS_CLASS_RULES[piece.class].movement + piece.movement_bonus;
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const occupied = new Map(pieces.filter((p) => p.node_id && p.hp > 0).map((p) => [p.node_id!, p]));
  const distances = new Map<string, number>([[piece.node_id, 0]]);
  const queue: Array<{ nodeId: string; steps: number; leapt: boolean }> = [
    { nodeId: piece.node_id, steps: 0, leapt: false },
  ];
  const found = new Set<string>();

  while (queue.length) {
    const current = queue.shift()!;
    if (current.steps >= maxSteps) continue;
    for (const next of trophyWarsNeighbors(current.nodeId, edges)) {
      const blocker = occupied.get(next);
      const mayPass = canLeapOver(piece, blocker) && !current.leapt;
      if (blocker && !mayPass) continue;
      const steps = current.steps + 1;
      if (!blocker) {
        found.add(next);
        const knownDistance = distances.get(next);
        if (knownDistance == null || steps < knownDistance) {
          distances.set(next, steps);
          queue.push({ nodeId: next, steps, leapt: current.leapt });
        }
      } else {
        // Leapers can cross one occupied enemy node, but cannot end on it.
        queue.push({ nodeId: next, steps, leapt: true });
      }
    }
  }
  found.delete(piece.node_id);
  return [...found].sort((a, b) => {
    const na = nodeById.get(a);
    const nb = nodeById.get(b);
    return (na?.row ?? 0) - (nb?.row ?? 0) || (na?.column ?? 0) - (nb?.column ?? 0);
  });
}

export function trophyWarsNodeDistance(
  from: string,
  to: string,
  edges = TROPHY_WARS_EDGES,
  maxDistance = 3,
): number | null {
  if (from === to) return 0;
  const visited = new Set([from]);
  const queue: Array<{ nodeId: string; distance: number }> = [{ nodeId: from, distance: 0 }];
  while (queue.length) {
    const current = queue.shift()!;
    if (current.distance >= maxDistance) continue;
    for (const next of trophyWarsNeighbors(current.nodeId, edges)) {
      if (next === to) return current.distance + 1;
      if (!visited.has(next)) {
        visited.add(next);
        queue.push({ nodeId: next, distance: current.distance + 1 });
      }
    }
  }
  return null;
}

export function trophyWarsAttacksUsed(
  state: Pick<TrophyWarsBoardState, 'attacks_used' | 'attack_used'>,
): number {
  const attacksUsed = Number.isInteger(state.attacks_used)
    ? state.attacks_used!
    : state.attack_used ? 1 : 0;
  return Math.max(0, Math.min(2, attacksUsed));
}

export function trophyWarsSurroundedPieceIds(
  pieces: TrophyWarsPiece[],
  edges = TROPHY_WARS_EDGES,
  nodes: TrophyWarsNode[] = TROPHY_WARS_NODES,
): string[] {
  const adjacent = new Set(edges.map(([from, to]) => `${from}\u0000${to}`));
  const isAdjacent = (a: string, b: string) => adjacent.has(`${a}\u0000${b}`) || adjacent.has(`${b}\u0000${a}`);
  const rowByNode = new Map(nodes.map((node) => [node.id, node.row]));

  return pieces.filter((piece) => {
    if (piece.hp <= 0 || piece.node_id === null || piece.class === 'leaper') return false;
    const victimRow = rowByNode.get(piece.node_id);
    if (victimRow === undefined) return false;
    const adjacentEnemies = pieces.filter((enemy) => enemy.hp > 0 && enemy.side !== piece.side
      && enemy.node_id !== null && isAdjacent(piece.node_id!, enemy.node_id!));
    return adjacentEnemies.some((enemy) => rowByNode.get(enemy.node_id!)! < victimRow)
      && adjacentEnemies.some((enemy) => rowByNode.get(enemy.node_id!)! > victimRow);
  })
    .map((piece) => piece.id);
}

export function trophyWarsAttackTargets(
  attacker: TrophyWarsPiece,
  pieces: TrophyWarsPiece[],
  edges = TROPHY_WARS_EDGES,
): TrophyWarsPiece[] {
  if (!attacker.node_id) return [];
  const maxDistance = attacker.class === 'ranger' ? 2 : 1;
  return pieces.filter((target) =>
    target.side !== attacker.side
    && target.node_id != null
    && trophyWarsNodeDistance(attacker.node_id!, target.node_id, edges, maxDistance) != null,
  );
}

export function trophyWarsSpinnerChances(
  piece: TrophyWarsPiece,
  momentum?: 'attack' | 'defense',
): Record<TrophyWarsOutcome, number> {
  const base = TROPHY_WARS_CLASS_RULES[piece.class].spinner;
  const startsWithBonus = piece.form === 'invaluable' || piece.form === 'monochrome' || piece.form === 'gold' ? 10 : 0;
  const hitBonus = Math.min(20, Math.max(0, piece.hit_bonus, startsWithBonus));
  const counterBonus = Math.max(0, piece.counter_bonus);
  let hit = base.hit;
  let miss = base.miss;
  let protect = base.protect;
  let counter = base.counter;

  const hitBonusMove = Math.min(miss, hitBonus);
  hit += hitBonusMove;
  miss -= hitBonusMove;

  const counterBonusMove = Math.min(miss, counterBonus);
  counter += counterBonusMove;
  miss -= counterBonusMove;

  const attackMove = momentum === 'attack' ? Math.min(miss, 5) : 0;
  hit += attackMove;
  miss -= attackMove;

  const defenseMove = momentum === 'defense' ? Math.min(hit, 5) : 0;
  hit -= defenseMove;
  protect += defenseMove;

  return { hit, miss, protect, counter };
}
