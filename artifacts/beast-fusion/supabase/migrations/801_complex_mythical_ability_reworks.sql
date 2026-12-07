begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

update public.bf_complex_ability_catalog as ability
set name = changes.name,
    description = changes.description
from (values
  ('allogenic', 'Burrow', 'When revealed, add one slot to either side of this lane, chosen by this card’s controller. Mythical Burrow adds two slots.'),
  ('alpha', 'Alpha', 'Other allied cards in this lane gain +3 Power while this card has the highest Power on your side. Mythical Alpha grants +4.'),
  ('ambush', 'Bamboozle', 'If revealed after an enemy card in this lane, deal 2–4 Power damage to that enemy. Mythical Bamboozle deals 2–5 to revealed enemies played earlier this turn in this or an adjacent lane.'),
  ('ambusher', 'Ambusher', 'Gain +3 Power if an enemy card was revealed earlier this turn. Mythical Ambushers gain +5 for each enemy card revealed this turn.'),
  ('autotomy', 'Autotomy', 'When this card would lose Power, redirect the negative amount to a token on the enemy side of this lane. Mythical Autotomy tokens cannot be healed, moved, removed from the board, or destroyed.'),
  ('batesian_mimicry', 'Batesian Mimicry', 'Remain unrevealed until game end; gain +1 Power for each turn unrevealed. Mythical cards gain +2 each turn.'),
  ('berserk', 'Berserk', 'Gain +2 Power whenever another allied card here is destroyed. Mythical Berserk gains +3 and has a 50% chance to destroy a random card in this lane.'),
  ('blast', 'Blast', 'Deal 2–5 Power damage to a random eligible enemy in this lane. Mythical Blast deals 3–6 and has a 55% chance to chain another hit; the chain stops after the first failed chance and can hit the same enemy again.'),
  ('brooder', 'Brooder', 'When revealed, choose a side of this lane to receive a 1-Power Egg if a slot is open. Mythical Brooders create up to two Eggs.'),
  ('carrion', 'Carrion', 'Gain +2 Power for every card destroyed throughout the game. Mythical Carrion gains +3 each time.'),
  ('catalyst', 'Catalyst', 'Activate once per card per battle. When destroyed, choose a lane and trigger your active allied abilities there again. Mythical Catalysts can instead be tapped while active to choose a lane.'),
  ('colony', 'Colony', 'When revealed, gain +1 Power for every allied card on the board. Mythical Colonies gain +2 per ally.'),
  ('crusher', 'Crusher', 'When revealed, destroy one random eligible enemy card in this lane with equal or less Current Power than this card. Mythical Crushers destroy the strongest eligible enemy on the field, regardless of its Power.'),
  ('decoy', 'Decoy', 'Enemy abilities in this lane target this card when it is eligible. Mythical Decoys cannot be nullified.'),
  ('devour', 'Devour', 'Destroy the weakest allied card in this lane and gain +4 Power. Mythical Devour gains half that card’s Power, rounded down.'),
  ('dive', 'Dive', 'At the end of each turn, move to a random available lane containing a Water card. Gain +2 Power whenever this card moves, or +3 if Mythical.'),
  ('eco_builder', 'Eco Builder', 'When revealed, change this lane factor to another factor. Mythical Eco Builders choose from a searchable alphabetical list of lane factors.'),
  ('escape_artist', 'Escape Artist', 'The first time this card would be destroyed, move it to a random open slot in another lane instead. Mythical Escape Artists do this every time.'),
  ('execution', 'Execution', 'The next card you play after this is destroyed, this gains Power equal to its rarity tier: +1 Common through +6 Mythical. Mythical Execution doubles the amount.'),
  ('farmer', 'Farmer', 'At the end of each turn, while in hand or on the field, randomly gain +2 Power or lose 1 Power. Mythical Farmers instead gain +1 or +3 Power.'),
  ('forager', 'Forager', 'Randomly gain +1 to +2 Power each turn, or +1 to +3 if Mythical. If destroyed, the card that destroyed this one absorbs its Power.'),
  ('geyser', 'Geyser', 'When revealed, move one random enemy card in this lane to another lane with an open slot. Mythical Geyser moves two enemies.'),
  ('grouper', 'Grouper', 'At the end of each turn, adjust this card by +2 Power for each other allied card in this lane. Mythical Groupers gain +3 per ally.'),
  ('healer', 'Healer', 'Remove all negative Power from an allied card, then grant it +2 bonus Power. Mythical Healers affect every eligible ally in this lane.'),
  ('herd', 'Herd', 'Beginning at the end of the turn after this card is played, create one copy in an open slot in this lane each turn. Mythical copies gain +2 Power per copy created.'),
  ('heavy', 'Heavy', 'Limit 1 per lane per player. Gain +5 Power, or +6 if Mythical, but this card cannot move between lanes.'),
  ('inflate', 'Inflate', 'Whenever any card ability would target this card, gain +3 Power instead, including allied abilities. Mythical Inflate gains +4.'),
  ('lickback', 'LickBack', 'When this card is destroyed or permanently loses Power, deal 2 Power damage to a random revealed enemy card in this lane. Mythical Lickback hits every enemy in the lane.'),
  ('massive', 'Massive', 'Gain +4 Power if played on Turn 5 or later. Mythical cards gain +8.'),
  ('opportunist', 'Opportunist', 'Whenever an enemy card is played in this lane, gain a random +1 or +2 Power. Mythical Opportunists gain +2 or +3.'),
  ('overclock', 'Overclock', 'Double this card’s Power for this turn, then destroy it at end of turn. Mythical Overclock has a 50% chance to survive.'),
  ('pack', 'Pack', 'Create one copy in an open slot on your side of this lane. Mythical Packs create two copies if possible. Regular copies disappear if Pack is nullified; Mythical copies remain.'),
  ('pack_leader', 'Pack Leader', 'Your lane total gains +5 for each occupied slot beyond your side’s original four. Mythical Pack Leaders also gain +5 for every lane where your side fills all four original slots.'),
  ('protector', 'Protector', 'Friendly cards in this lane cannot be destroyed while protection is active. Only Mythical Protectors have reveal priority.'),
  ('reinforcer', 'Reinforcer', 'When revealed, grant +1–2 Power to each allied card in an adjacent lane. Mythical Reinforcers grant +1–3.'),
  ('sentry', 'Sentry', 'Enemy cards cannot move into or out of this lane while Sentry is active. Mythical Sentry also prevents the enemy from playing more cards here than you have.'),
  ('shell', 'Shell', 'At the end of each turn when no lane factor or enemy ability targeted this card, gain 1–2 Power. Mythical cards gain 1–4.'),
  ('shove', 'Shove', 'When revealed, move all cards in this lane one lane to the right when possible. Gain +1 Power for each card that moves, or +2 if Mythical.'),
  ('soar', 'Soar', 'On your next turn, you may move one allied card from this lane to another lane. Mythical Soar can move cards every turn.'),
  ('sprayer', 'Sprayer', 'When revealed, reduce each enemy card in this lane by 1–2 Power. Mythical Sprayers reduce them by 1–4.'),
  ('supporter', 'Supporter', 'Allied cards sharing this lane, including this card, gain +1 to +3 Power. Mythical Supporters grant +2 to +4.'),
  ('territorial', 'Territorial', '50% chance to gain +1 Power whenever an enemy is played in this lane or an adjacent lane. Mythical cards have a 70% chance.'),
  ('traveler', 'Traveler', 'At end of turn, move to an available lane your side is not already winning. Never enter a Lowest Wins lane. Mythical Travelers gain +2 Power when they move.'),
  ('trample', 'Trample', 'When revealed, every enemy card in this lane loses 1 Power. Mythical Trample hits all revealed enemies on the field for 1–2 Power.'),
  ('vampiric', 'Vampiric', 'Whenever an enemy card in this lane loses Power, permanently gain half that loss, rounded up. Mythical Vampirics gain the full loss from enemies anywhere on the field.'),
  ('vore', 'Vore', 'When revealed, destroy all other cards in this lane and add their Current Power to this card. Mythical Vore has a 33% chance to spit one destroyed card back into the lane.'),
  ('zap', 'Zap', 'When revealed, a random enemy card in this lane loses 1–4 Power. Mythical Zap hits 1–3 revealed enemies anywhere for 2–4 Power each.')
) as changes(id, name, description)
where ability.id = changes.id;

create or replace function public.bf_complex_match_use_catalyst(
  p_user uuid,
  p_match uuid,
  p_version integer,
  p_source_instance_id text,
  p_lane text,
  p_state jsonb,
  p_events jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_source jsonb;
  v_updated_source jsonb;
begin
  if p_lane is null or p_lane not in ('left', 'middle', 'right')
    or p_source_instance_id is null
    or jsonb_typeof(p_state) is distinct from 'object'
    or jsonb_typeof(p_events) is distinct from 'array'
    or p_state->>'phase' is distinct from 'planning' then
    raise exception 'Invalid Mythical Catalyst activation.';
  end if;

  select * into v_match
  from public.bf_complex_matches
  where id = p_match
  for update;

  if not found
    or (v_match.host_user_id is distinct from p_user and v_match.guest_user_id is distinct from p_user) then
    raise exception 'Complex Mode match not found.';
  end if;
  if v_match.status <> 'planning' or v_match.version <> p_version then
    return false;
  end if;
  if v_match.state->>'turn' is distinct from p_state->>'turn'
    or jsonb_array_length(coalesce(v_match.state->'pendingCatalystChoices', '[]'::jsonb)) > 0 then
    raise exception 'The match changed before Catalyst could activate.';
  end if;

  select card.value into v_source
  from jsonb_array_elements(coalesce(v_match.state->'board', '[]'::jsonb)) as card(value)
  where card.value->>'instanceId' = p_source_instance_id
  limit 1;
  if v_source is null
    or v_source->>'ownerId' <> p_user::text
    or v_source->>'abilityId' <> 'catalyst'
    or v_source->>'rarity' <> 'mythical'
    or coalesce((v_source->>'destroyed')::boolean, false)
    or coalesce((v_source->>'staged')::boolean, false)
    or not coalesce((v_source->>'revealed')::boolean, false)
    or coalesce((v_source->>'abilityActive')::boolean, true) is false
    or coalesce((v_source->>'catalystUsed')::boolean, false) then
    raise exception 'This Mythical Catalyst is not ready to activate.';
  end if;

  if not exists (
    select 1
    from jsonb_array_elements(coalesce(v_match.state->'lanes', '[]'::jsonb)) as lane(value)
    where lane.value->>'id' = p_lane
      and lane.value->>'factor' not in ('hidden_lane', 'no_abilities')
  ) or not exists (
    select 1
    from jsonb_array_elements(coalesce(v_match.state->'board', '[]'::jsonb)) as ally(value)
    where ally.value->>'ownerId' = p_user::text
      and ally.value->>'lane' = p_lane
      and ally.value->>'abilityId' not in ('catalyst', 'none', 'hidden')
      and coalesce((ally.value->>'abilityActive')::boolean, true)
      and coalesce((ally.value->>'revealed')::boolean, false)
      and not coalesce((ally.value->>'destroyed')::boolean, false)
      and not coalesce((ally.value->>'staged')::boolean, false)
  ) then
    raise exception 'Choose a lane with an active allied ability.';
  end if;

  select card.value into v_updated_source
  from jsonb_array_elements(coalesce(p_state->'board', '[]'::jsonb)) as card(value)
  where card.value->>'instanceId' = p_source_instance_id
  limit 1;
  if v_updated_source is null or coalesce((v_updated_source->>'catalystUsed')::boolean, false) is false then
    raise exception 'Catalyst activation state is invalid.';
  end if;

  update public.bf_complex_matches
  set state = p_state,
      last_events = p_events,
      version = version + 1,
      updated_at = clock_timestamp()
  where id = p_match and version = p_version and status = 'planning';
  return found;
end
$$;

revoke all on function public.bf_complex_match_use_catalyst(uuid,uuid,integer,text,text,jsonb,jsonb)
  from public, anon, authenticated;
grant execute on function public.bf_complex_match_use_catalyst(uuid,uuid,integer,text,text,jsonb,jsonb)
  to service_role;

do $verify$
begin
  if not exists (select 1 from public.bf_complex_ability_catalog where id = 'allogenic' and name = 'Burrow')
    or not exists (select 1 from public.bf_complex_ability_catalog where id = 'ambush' and name = 'Bamboozle')
    or not exists (select 1 from public.bf_complex_ability_catalog where id = 'catalyst' and description like '%once per card per battle%')
    or not exists (select 1 from public.bf_complex_ability_catalog where id = 'eco_builder' and description like '%searchable alphabetical list%')
    or not exists (select 1 from public.bf_complex_ability_catalog where id = 'pack' and description like '%Mythical copies remain%') then
    raise exception 'Mythical ability catalog updates are incomplete.';
  end if;
end
$verify$;

commit;
