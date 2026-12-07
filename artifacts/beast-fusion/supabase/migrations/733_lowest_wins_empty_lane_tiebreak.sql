create or replace function public.bf_complex_three_lane_sweep(
  p_state jsonb,
  p_winner uuid,
  p_opponent text
)
returns boolean
language plpgsql
immutable
set search_path to 'public', 'pg_temp'
as $function$
declare
  lane_row jsonb;
  lane_id text;
  factor_id text;
  opponent_id text := p_opponent;
  winner_score numeric;
  opponent_score numeric;
  winner_card_count integer;
  opponent_card_count integer;
  won_lanes integer := 0;
begin
  if p_state is null or p_winner is null
     or jsonb_typeof(p_state->'lanes') is distinct from 'array'
     or jsonb_array_length(p_state->'lanes') <> 3
     or p_state#>>'{result,winner}' is distinct from p_winner::text then
    return false;
  end if;
  if opponent_id is null then
    select player->>'userId' into opponent_id
    from jsonb_array_elements(coalesce(p_state->'players', '[]'::jsonb)) player
    where player->>'userId' is not null and player->>'userId' <> p_winner::text
    limit 1;
  end if;
  if opponent_id is null then return false; end if;

  for lane_row in select value from jsonb_array_elements(p_state->'lanes')
  loop
    lane_id := lane_row->>'id';
    factor_id := lane_row->>'factor';
    if lane_id is null then return false; end if;

    if factor_id = 'stampede' then
      select count(*) into winner_score
      from jsonb_array_elements(coalesce(p_state->'board', '[]'::jsonb)) card
      where card->>'ownerId' = p_winner::text
        and card->>'lane' = lane_id
        and coalesce((card->>'destroyed')::boolean, false) = false
        and coalesce((card->>'staged')::boolean, false) = false;
      select count(*) into opponent_score
      from jsonb_array_elements(coalesce(p_state->'board', '[]'::jsonb)) card
      where card->>'ownerId' = opponent_id
        and card->>'lane' = lane_id
        and coalesce((card->>'destroyed')::boolean, false) = false
        and coalesce((card->>'staged')::boolean, false) = false;
    else
      winner_score := coalesce((p_state#>>array['result','laneTotals',p_winner::text,lane_id])::numeric, 0);
      opponent_score := coalesce((p_state#>>array['result','laneTotals',opponent_id,lane_id])::numeric, 0);
    end if;

    if factor_id = 'lowest_wins' then
      select count(*) into winner_card_count
      from jsonb_array_elements(coalesce(p_state->'board', '[]'::jsonb)) card
      where card->>'ownerId' = p_winner::text
        and card->>'lane' = lane_id
        and coalesce((card->>'destroyed')::boolean, false) = false
        and coalesce((card->>'staged')::boolean, false) = false;
      select count(*) into opponent_card_count
      from jsonb_array_elements(coalesce(p_state->'board', '[]'::jsonb)) card
      where card->>'ownerId' = opponent_id
        and card->>'lane' = lane_id
        and coalesce((card->>'destroyed')::boolean, false) = false
        and coalesce((card->>'staged')::boolean, false) = false;

      if winner_card_count = 0 then return false; end if;
      if opponent_card_count = 0 then
        won_lanes := won_lanes + 1;
        continue;
      end if;
      if winner_score >= opponent_score then return false; end if;
    elsif winner_score <= opponent_score then
      return false;
    end if;
    won_lanes := won_lanes + 1;
  end loop;
  return won_lanes = 3;
end
$function$;

revoke all on function public.bf_complex_three_lane_sweep(jsonb, uuid, text)
  from public, anon, authenticated;
