begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

create or replace function public.bf_complex_match_echolocation_second_player(p_state jsonb)
returns uuid
language sql
immutable
security definer
set search_path=public,pg_temp
as $$
  select (card->>'ownerId')::uuid
  from jsonb_array_elements(
    case when jsonb_typeof(p_state->'board')='array' then p_state->'board' else '[]'::jsonb end
  ) as board_cards(card)
  where card->>'abilityId'='echolocation'
    and card->>'ownerId' ~* '^[0-9a-f-]{36}$'
    and card->>'echolocationAvailableTurn' ~ '^[0-9]+$'
    and p_state->>'turn' ~ '^[0-9]+$'
    and (card->>'echolocationAvailableTurn')::integer <= (p_state->>'turn')::integer
    and coalesce((card->>'abilityActive')::boolean,true)
    and coalesce((card->>'revealed')::boolean,false)
    and not coalesce((card->>'destroyed')::boolean,false)
    and not coalesce((card->>'staged')::boolean,false)
    and not exists (
      select 1
      from jsonb_array_elements(
        case when jsonb_typeof(p_state->'lanes')='array' then p_state->'lanes' else '[]'::jsonb end
      ) as lane_states(lane)
      where lane->>'id'=card->>'lane'
        and lane->>'factor' in ('no_abilities','dead_zone')
    )
    and not (
      card->>'ownerId'=p_state#>>'{roguelite,playerUserId}'
      and (
        (
          (p_state->>'turn')::integer < 2
          and coalesce(p_state#>'{roguelite,cursedRelics}','[]'::jsonb)
            @> '[{"id":"locked_potential"}]'::jsonb
        )
        or (
          (p_state->>'turn')::integer >= 4
          and coalesce(p_state#>'{roguelite,cursedRelics}','[]'::jsonb)
            @> '[{"id":"cursed_scroll"}]'::jsonb
        )
      )
    )
  order by (card->>'ownerId'=p_state->>'firstRevealPlayerId') asc
  limit 1
$$;

revoke all on function public.bf_complex_match_echolocation_second_player(jsonb)
  from public,anon,authenticated;
grant execute on function public.bf_complex_match_echolocation_second_player(jsonb)
  to service_role;

create or replace function public.bf_complex_match_bot_submit(
  p_match uuid, p_version integer, p_plan jsonb
)
returns boolean
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_echolocation_second_player uuid;
begin
  if jsonb_typeof(p_plan) is distinct from 'array' then
    raise exception 'The bot turn plan is invalid.';
  end if;
  if jsonb_array_length(p_plan)>16 then
    raise exception 'The bot turn plan is invalid.';
  end if;
  select * into v_match from public.bf_complex_matches where id=p_match for update;
  if not found then return false; end if;
  v_echolocation_second_player :=
    public.bf_complex_match_echolocation_second_player(v_match.state);

  update public.bf_complex_matches
  set guest_plan=p_plan,
      status=case when host_plan is null then 'planning' else 'resolving' end,
      turn_deadline_at=case when host_plan is null then turn_deadline_at else null end,
      version=version+1,
      updated_at=clock_timestamp()
  where id=p_match
    and guest_is_bot
    and status='planning'
    and version=p_version
    and guest_plan is null
    and (
      host_plan is not null
      or v_echolocation_second_player=host_user_id
      or (
        state->>'turn'=state->>'turnLimit'
        and coalesce(state#>'{roguelite,playerRelics}','[]'::jsonb)
          @> '[{"id":"battlefield_compass"}]'::jsonb
      )
    );
  return found;
end;
$$;

update public.bf_complex_ability_catalog
set description='Next turn after this card is played, show where your opponent will play their cards. You cannot play cards until they lock their turn. Enemy cards stay hidden.'
where id='echolocation';

commit;
