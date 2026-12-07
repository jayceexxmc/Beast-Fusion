import './_group.css';
import { TrophyWarsBoard } from './trophy-wars-board';
import { TROPHY_WARS_EDGES, TROPHY_WARS_NODES, type TrophyWarsBoardState, type TrophyWarsPiece } from './trophy-wars-engine';

const pieces: TrophyWarsPiece[] = [
  { id: 'north-1', side: 'north', owner_user_id: 'opponent', trophy_id: 't1', trophy_name: 'Silver Fox', image_url: '', form: 'monochrome', class: 'ranger', node_id: 'r2c0', hp: 1, max_hp: 1, damage_bonus: 0, movement_bonus: 0, hit_bonus: 0, counter_bonus: 0, knockouts: 1 },
  { id: 'north-2', side: 'north', owner_user_id: 'opponent', trophy_id: 't2', trophy_name: 'Amber Lynx', image_url: '', form: 'invaluable', class: 'offenser', node_id: 'r2c2', hp: 1, max_hp: 1, damage_bonus: 0, movement_bonus: 0, hit_bonus: 0, counter_bonus: 0, knockouts: 0 },
  { id: 'north-3', side: 'north', owner_user_id: 'opponent', trophy_id: 't3', trophy_name: 'Pine Owl', image_url: '', form: 'standard', class: 'all_rounder', node_id: null, hp: 1, max_hp: 1, damage_bonus: 0, movement_bonus: 0, hit_bonus: 0, counter_bonus: 0, knockouts: 0 },
  { id: 'south-1', side: 'south', owner_user_id: 'player', trophy_id: 't4', trophy_name: 'Moss Bear', image_url: '', form: 'standard', class: 'defender', node_id: 'r4c1', hp: 2, max_hp: 2, damage_bonus: 0, movement_bonus: 0, hit_bonus: 0, counter_bonus: 0, knockouts: 1 },
  { id: 'south-2', side: 'south', owner_user_id: 'player', trophy_id: 't5', trophy_name: 'Storm Heron', image_url: '', form: 'monochrome', class: 'leaper', node_id: 'r5c0', hp: 1, max_hp: 1, damage_bonus: 0, movement_bonus: 0, hit_bonus: 0, counter_bonus: 0, knockouts: 0 },
  { id: 'south-3', side: 'south', owner_user_id: 'player', trophy_id: 't6', trophy_name: 'Fern Stag', image_url: '', form: 'invaluable', class: 'all_rounder', node_id: 'r5c2', hp: 1, max_hp: 1, damage_bonus: 0, movement_bonus: 0, hit_bonus: 0, counter_bonus: 0, knockouts: 0 },
];

const state: TrophyWarsBoardState = {
  map_id: 'ridgeback', map_name: 'Ridgeback Pines',
  nodes: TROPHY_WARS_NODES, edges: TROPHY_WARS_EDGES,
  base_nodes: { north: ['r0c0', 'r0c1', 'r0c2'], south: ['r6c0', 'r6c1', 'r6c2'] },
  pieces,
  powerups: [
    { id: 'power-hit', node_id: 'r3c0', type: 'extra_hit', collected_by: null },
    { id: 'power-guard', node_id: 'r3c2', type: 'counter_chance', collected_by: null },
    { id: 'power-used', node_id: 'r1c1', type: 'hit_chance', collected_by: 'north-1' },
  ],
  forest_bear: { id: 'forest_bear', trophy_id: 'bear', trophy_name: 'Grizzly Bear', image_url: '', node_id: 'r3c1', hp: 1, max_hp: 1, active: true },
  base_hp: { north: 3, south: 3 }, active_side: 'south', turn_number: 5, moves_used: 0,
  attacks_used: 0, attack_used: false, turn_expires_at: null, winner: null, co_op_status: 'solo',
  last_event: { kind: 'move', piece_id: 'south-1', from: 'r5c1', to: 'r4c1' },
};

export function Current() {
  return <main className="trophy-wars-review">
    <header className="trophy-wars-review-head"><h1>Trophy Wars</h1><span>Round 5 · Forest Realm</span></header>
    <div className="trophy-wars-review-event" role="status">
      {"Your side: Moss Bear moved.\nOpponent: Amber Lynx deployed."}
    </div>
    <section className="tw-page">
      <div className="tw-match-shell">
        <TrophyWarsBoard
          state={state}
          matchId="visual-review"
          mySide="south"
          playerName="Explorer"
          selectedPieceId={null}
          supportPieceId={null}
          validMoveNodeIds={['r3c1', 'r4c0', 'r4c2']}
          validAttackPieceIds={[]}
          validBearAttack={false}
          onSelectPiece={() => undefined}
          onSelectBear={() => undefined}
          onSelectNode={() => undefined}
          onDropPiece={() => undefined}
        />
      </div>
    </section>
  </main>;
}
