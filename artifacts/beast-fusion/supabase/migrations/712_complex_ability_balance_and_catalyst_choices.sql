begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

update public.bf_complex_ability_catalog set
  description='Limit 1 per deck. When revealed, gain the combined Base Power of all destroyed friendly cards.',
  deck_limit=1
where id='consumer';

update public.bf_complex_ability_catalog set
  description='When revealed, randomly change this lane factor to another factor, avoiding a second rarity-restricted lane.',
  deck_limit=null
where id='eco_builder';

update public.bf_complex_ability_catalog set
  description='Limit 2 per deck. When revealed, move a random eligible enemy card to a random open slot in another lane.',
  deck_limit=2
where id='geyser';

update public.bf_complex_ability_catalog set
  description='Limit 1 per lane. Copy a random eligible allied or enemy ability in this lane and trigger only that ability twice.',
  deck_limit=null,
  lane_limit=1
where id='mimicry';

update public.bf_complex_ability_catalog set
  description='This ability is Fakimal-only. On reveal, freeze a random enemy card in this lane until the match ends.',
  fakimal_only=true,
  deck_limit=null
where id='freeze';

update public.bf_complex_ability_catalog as ability
set description=changes.description
from (values
  ('alpha', 'Other allied cards in this lane gain +3 Power while this card has the highest Power on your side.'),
  ('blood_pact', 'Lose a random 1–3 Power to grant each other allied card in this lane +1–3 Power. Mythical Blood Pact cards grant +1–4.'),
  ('camouflage', 'The first enemy ability that would target this card each turn fails. Gain +2 Power when this succeeds, or +3 if Mythical.'),
  ('catalyst', 'When destroyed, choose a lane. Trigger the abilities of your active allied cards in that lane again.'),
  ('dive', 'At the end of each turn, move to a random available lane containing a Water card. Gain +2 Power whenever this card moves.'),
  ('inflate', 'Whenever any card ability would target this card, gain +3 Power instead, including allied abilities.'),
  ('intimidate', 'When revealed, the highest-Power enemy card in this lane loses 2–4 Power, or 2–6 if this card is Mythical.'),
  ('klepto', 'Steal a random 2–4 Power from an enemy card in this lane and add the amount stolen to this card. Mythical cards steal 2–6.'),
  ('leech', 'At the end of each turn, steal 1–2 Power from a random eligible enemy in this lane. Mythical cards steal 1–4.'),
  ('lone_hunter', 'If this is the only card in its lane and no enemy is there, gain +4–8 Power, or +6–12 if Mythical.'),
  ('magnetize', 'When revealed, pull one random allied card from another lane into an open slot here. That card gains +2 Power, or +3 if this card is Mythical.'),
  ('migratory', 'At the end of every turn, move to the lane where your side has the lowest total Power, if possible. Gain +1 Power when moving, or +3 if Mythical.'),
  ('overburden', 'Each enemy card in this lane loses 1 Power for each enemy slot filled here. Mythical cards apply −2 Power per filled slot.'),
  ('overgrowth', 'If your side is full at end of turn, grant all allied cards in this lane +1 Power. Mythical cards grant +2.'),
  ('pack_hunter', 'Gain +2 Power for each other allied Pack Hunter in this lane. Mythical Pack Hunters grant +3 Power each.'),
  ('play_dead', 'The first time this card would be destroyed, set its Power to 0 instead. At the end of each later turn, gain +3 Power, or +4 if Mythical.'),
  ('poisonous', 'When revealed, steal 1 Power from every other card in this lane. Mythical cards steal 2 Power from each.'),
  ('predator', 'Gain +2 Power for each lower-Power enemy in this lane when revealed, and whenever one is played or moved here. Mythical cards gain +3 each.'),
  ('pronking', 'Jump to a different lane once per turn. Gain +1 Power when it moves, or +2 if Mythical.'),
  ('pursuit', 'When an enemy moves out of this lane, gain +3 Power, or +4 if Mythical. On your next turn, you may move this card to that lane.'),
  ('reclaim', 'When destroyed, return this card to your hand with +2 Power. Mythical cards return with +4. This can happen repeatedly, including in Dead Zone.'),
  ('regenerate', 'The first time this card is destroyed, return it to your hand with its Base Power. Mythical cards return with twice their Base Power.'),
  ('resonant', 'At end of turn, gain +3 Power if you control at least one card in all three lanes. Mythical cards gain +5.'),
  ('scavenge', 'When an enemy card is destroyed anywhere, gain +1–2 Power. Mythical cards gain +1–3.'),
  ('shell', 'At the end of each turn when no lane factor or enemy ability targeted this card, gain 1–4 Power. Mythical cards gain 1–3.'),
  ('spike_trap', 'When revealed, the next enemy card played in this lane receives −2 Power. Mythical cards deal −4.'),
  ('sting', 'When revealed, deal 1–3 Power damage to a random enemy in this lane. Mythical cards deal 2–6.'),
  ('submerged', 'On reveal, this card cannot be targeted or destroyed that turn. If you play no card in this lane on your next turn, gain +4 Power, or +6 if Mythical.'),
  ('synergy_link', 'At end of turn, gain +2 Power for each allied card in this lane sharing an element, and lose the bonus if it stops matching. Mythical cards gain or lose 3 per match.'),
  ('thanatosis', 'On reveal, keep this card’s Power and become immune to Power changes. After reveal, gain +1 Power at end of turn, or +2 if Mythical.'),
  ('thick_skin', 'Reduce Power damage dealt to allied cards in this lane by 2. The first time each turn this reduces damage, gain +1–3 Power, or +1–4 if Mythical.'),
  ('tithe', 'Limit 4 per deck. At end of turn, transfer 1–2 Power to your highest-Power non-Tithe card in hand. Mythical cards transfer 1–4.'),
  ('toxic', 'Whenever an enemy in this lane loses Power, it loses 1 additional Power. Mythical cards deal 2 additional Power damage.'),
  ('venomous', 'When revealed, choose a random enemy in this lane. At end of every turn, it loses 1–2 Power, or 1–3 if this card is Mythical.'),
  ('zombificate', 'Limit 1 per deck and lane. Steal an enemy card in this lane and move it to your side. Non-Mythical cards halve its Current Power; Mythical cards keep its Current Power.')
) as changes(id,description)
where ability.id=changes.id;

create or replace function public.bf_complex_match_choose_catalyst(
  p_user uuid,
  p_match uuid,
  p_version integer,
  p_state jsonb,
  p_events jsonb,
  p_status text,
  p_winner uuid
)
returns boolean
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_pending jsonb;
  v_bot_won boolean:=false;
  v_echolocation_second_player uuid;
begin
  if p_status not in ('planning','complete')
    or jsonb_typeof(p_state)<>'object'
    or jsonb_typeof(p_events)<>'array'
    or jsonb_typeof(coalesce(p_state->'pendingCatalystChoices','[]'::jsonb))<>'array' then
    raise exception 'Invalid Catalyst resolution.';
  end if;
  select * into v_match from public.bf_complex_matches where id=p_match for update;
  if not found or (v_match.host_user_id is distinct from p_user and v_match.guest_user_id is distinct from p_user) then
    raise exception 'Complex Mode match not found.';
  end if;
  if v_match.version<>p_version or v_match.status<>'planning' then return false; end if;
  v_pending:=coalesce(v_match.state->'pendingCatalystChoices','[]'::jsonb);
  if jsonb_array_length(v_pending)=0 or v_pending->0->>'ownerId'<>p_user::text then
    raise exception 'There is no Catalyst choice waiting for this player.';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(coalesce(p_state->'pendingCatalystChoices','[]'::jsonb)) as choices(value)
    where choices.value->>'ownerId'=v_pending->0->>'ownerId'
      and choices.value->>'sourceInstanceId'=v_pending->0->>'sourceInstanceId'
  ) then
    raise exception 'The current Catalyst choice was not resolved.';
  end if;
  if p_status='complete' then
    if p_state->>'phase'<>'complete'
      or jsonb_array_length(coalesce(p_state->'pendingCatalystChoices','[]'::jsonb))<>0 then
      raise exception 'A match cannot finish while Catalyst choices remain.';
    end if;
    if v_match.guest_is_bot then
      if p_winner is not null and p_winner<>v_match.host_user_id then raise exception 'Complex Mode bot match winner is invalid.'; end if;
      v_bot_won:=p_state->>'winnerUserId'='00000000-0000-4000-8000-000000000001';
    elsif p_winner is not null and p_winner not in (v_match.host_user_id,v_match.guest_user_id) then
      raise exception 'Complex Mode winner is not a match participant.';
    end if;
  end if;
  v_echolocation_second_player:=public.bf_complex_match_echolocation_second_player(p_state);
  update public.bf_complex_matches set
    state=p_state,
    last_events=p_events,
    status=p_status,
    winner_user_id=p_winner,
    host_plan=null,
    guest_plan=null,
    host_draft='[]'::jsonb,
    guest_draft='[]'::jsonb,
    turn_deadline_at=case
      when p_status='planning'
        and not v_match.guest_is_bot
        and jsonb_array_length(coalesce(p_state->'pendingCatalystChoices','[]'::jsonb))=0
        and v_echolocation_second_player is null
      then clock_timestamp()+case
        when v_match.roguelite_run_id is not null then interval '15 seconds'
        else interval '60 seconds'
      end
      else null
    end,
    version=version+1,
    updated_at=clock_timestamp()
  where id=p_match and version=p_version and status='planning';
  if not found then return false; end if;
  if p_status='complete' and v_match.roguelite_run_id is null then
    if v_match.guest_is_bot then perform public.bf_complex_match_bot_settle(p_match,v_bot_won);
    else perform public.bf_complex_settle_completed_match(p_match,p_winner); end if;
  end if;
  return true;
end
$$;

revoke all on function public.bf_complex_match_choose_catalyst(uuid,uuid,integer,jsonb,jsonb,text,uuid) from public,anon,authenticated;
grant execute on function public.bf_complex_match_choose_catalyst(uuid,uuid,integer,jsonb,jsonb,text,uuid) to service_role;

do $verify$
begin
  if not exists (select 1 from public.bf_complex_ability_catalog where id='consumer' and deck_limit=1) then
    raise exception 'Consumer must remain limited to one card per deck.';
  end if;
  if not exists (select 1 from public.bf_complex_ability_catalog where id='geyser' and deck_limit=2) then
    raise exception 'Geyser must allow two cards per deck.';
  end if;
  if not exists (select 1 from public.bf_complex_ability_catalog where id='mimicry' and deck_limit is null and lane_limit=1) then
    raise exception 'Mimicry must have no deck limit and retain its lane limit.';
  end if;
  if not exists (select 1 from public.bf_complex_ability_catalog where id='eco_builder' and deck_limit is null) then
    raise exception 'Eco Builder must have no deck limit.';
  end if;
  if not exists (select 1 from public.bf_complex_ability_catalog where id='freeze' and fakimal_only) then
    raise exception 'Freeze must remain Fakimal-only.';
  end if;
  if (select count(*) from public.bf_complex_ability_catalog where id in ('alpha','catalyst','dive','reclaim','submerged','zombificate'))<>6 then
    raise exception 'One or more updated Complex Mode abilities are missing.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
