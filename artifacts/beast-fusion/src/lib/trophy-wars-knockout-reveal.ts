import type { TrophyWarsBoardState, TrophyWarsSide } from './trophy-wars-engine';

export type TrophyWarsKnockoutRevealActor = {
  id: string;
  nodeId: string;
  name: string;
  imageUrl?: string | null;
  side?: TrophyWarsSide;
};

export function trophyWarsKnockoutRevealActors(
  previous: TrophyWarsBoardState,
  current: TrophyWarsBoardState,
): TrophyWarsKnockoutRevealActor[] {
  const previousBotEventIds = new Set((previous.bot_attack_events ?? []).map((event) => event.event_id));
  const newBotEvents = (current.bot_attack_events ?? [])
    .filter((event) => !previousBotEventIds.has(event.event_id));
  const events = [
    ...(current.last_event ? [current.last_event] : []),
    ...newBotEvents,
  ];
  const knockedOutIds = new Set<string>();
  let forestBearKnockedOut = false;

  for (const event of events) {
    if (event.attacker_outcome === 'explosion' || event.target_outcome === 'explosion') continue;
    if (event.attacker_knocked_out && event.attacker_id) {
      if (event.attacker_id === 'forest_bear') forestBearKnockedOut = true;
      else knockedOutIds.add(event.attacker_id);
    }
    if (event.target_knocked_out && event.target_id) {
      if (event.target_id === 'forest_bear') forestBearKnockedOut = true;
      else knockedOutIds.add(event.target_id);
    }
  }

  const actors: TrophyWarsKnockoutRevealActor[] = [];
  for (const id of knockedOutIds) {
    const piece = previous.pieces.find((candidate) => candidate.id === id);
    if (!piece?.node_id || piece.hp <= 0) continue;
    actors.push({
      id,
      nodeId: piece.node_id,
      name: piece.trophy_name,
      imageUrl: piece.image_url,
      side: piece.side,
    });
  }

  const bear = previous.forest_bear;
  if (forestBearKnockedOut && bear?.active && bear.node_id && bear.hp > 0) {
    actors.push({
      id: 'forest_bear',
      nodeId: bear.node_id,
      name: bear.trophy_name || 'Grizzly Bear',
      imageUrl: bear.image_url,
    });
  }

  return actors;
}
