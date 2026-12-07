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
    and card->>'ownerId' is distinct from p_state->>'firstRevealPlayerId'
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
  limit 1
$$;

revoke all on function public.bf_complex_match_echolocation_second_player(jsonb)
  from public,anon,authenticated;
grant execute on function public.bf_complex_match_echolocation_second_player(jsonb)
  to service_role;

create or replace function public.bf_complex_match_submit(
  p_user uuid, p_match uuid, p_version integer, p_plan jsonb
)
returns jsonb
language plpgsql
security definer
set search_path=public
as $$
declare
  v_match public.bf_complex_matches;
  v_echolocation_second_player uuid;
begin
  if jsonb_typeof(p_plan) is distinct from 'array' then
    raise exception 'Submit a valid turn plan.';
  end if;
  if jsonb_array_length(p_plan) > 16 then
    raise exception 'Submit a valid turn plan.';
  end if;
  select * into v_match from public.bf_complex_matches where id=p_match for update;
  if not found or (
    v_match.host_user_id is distinct from p_user
    and v_match.guest_user_id is distinct from p_user
  ) then
    raise exception 'Complex Mode match not found.';
  end if;
  if v_match.version<>p_version or v_match.status<>'planning' then
    raise exception 'The match changed. Refresh before submitting.';
  end if;

  v_echolocation_second_player :=
    public.bf_complex_match_echolocation_second_player(v_match.state);
  if v_echolocation_second_player is not null then
    if v_match.host_plan is null and v_match.guest_plan is null then
      if p_user=v_echolocation_second_player then
        raise exception 'Wait for your opponent to lock their turn before playing.';
      end if;
    else
      if p_user is distinct from v_echolocation_second_player then
        raise exception 'Your opponent has already locked this turn.';
      end if;
      if v_match.turn_deadline_at is null
        or v_match.turn_deadline_at<=clock_timestamp() then
        raise exception 'The turn timer has expired. Refresh the match.';
      end if;
    end if;
  elsif not v_match.guest_is_bot and (
    v_match.turn_deadline_at is null or v_match.turn_deadline_at<=clock_timestamp()
  ) then
    raise exception 'The turn timer has expired. Refresh the match.';
  end if;

  if v_match.host_user_id=p_user then
    if v_match.host_plan is not null then raise exception 'Your plan is already locked.'; end if;
    update public.bf_complex_matches
    set host_plan=p_plan,
        host_draft=p_plan,
        host_timeout_streak=0,
        turn_deadline_at=case
          when v_echolocation_second_player is not null
            and v_match.host_plan is null and v_match.guest_plan is null
            and not v_match.guest_is_bot
          then clock_timestamp()+case
            when v_match.roguelite_run_id is not null then interval '15 seconds'
            else interval '60 seconds'
          end
          else turn_deadline_at
        end,
        updated_at=clock_timestamp()
    where id=p_match returning * into v_match;
  else
    if v_match.guest_plan is not null then raise exception 'Your plan is already locked.'; end if;
    update public.bf_complex_matches
    set guest_plan=p_plan,
        guest_draft=p_plan,
        guest_timeout_streak=0,
        turn_deadline_at=case
          when v_echolocation_second_player is not null
            and v_match.host_plan is null and v_match.guest_plan is null
            and not v_match.guest_is_bot
          then clock_timestamp()+case
            when v_match.roguelite_run_id is not null then interval '15 seconds'
            else interval '60 seconds'
          end
          else turn_deadline_at
        end,
        updated_at=clock_timestamp()
    where id=p_match returning * into v_match;
  end if;

  if v_match.host_plan is not null and v_match.guest_plan is not null then
    update public.bf_complex_matches
    set status='resolving',turn_deadline_at=null,
        version=version+1,updated_at=clock_timestamp()
    where id=p_match returning * into v_match;
  end if;
  return jsonb_build_object('status',v_match.status,'version',v_match.version);
end;
$$;

create or replace function public.bf_complex_match_save_draft(
  p_user uuid, p_match uuid, p_draft jsonb
)
returns boolean
language plpgsql
security definer
set search_path=public
as $$
declare
  v_match public.bf_complex_matches;
  v_echolocation_second_player uuid;
begin
  if jsonb_typeof(p_draft) is distinct from 'array' then
    raise exception 'Save a valid set of card placements.';
  end if;
  if jsonb_array_length(p_draft)>16 then
    raise exception 'Save a valid set of card placements.';
  end if;
  select * into v_match
  from public.bf_complex_matches
  where id=p_match
  for update;
  if not found or (
    v_match.host_user_id is distinct from p_user
    and v_match.guest_user_id is distinct from p_user
  ) then
    raise exception 'Complex Mode match not found.';
  end if;
  if v_match.status<>'planning' then
    raise exception 'This match is not accepting a turn plan.';
  end if;

  v_echolocation_second_player :=
    public.bf_complex_match_echolocation_second_player(v_match.state);
  if v_echolocation_second_player is not null then
    if v_match.host_plan is null and v_match.guest_plan is null then
      if p_user=v_echolocation_second_player then
        raise exception 'Wait for your opponent to lock their turn before playing.';
      end if;
    else
      if p_user is distinct from v_echolocation_second_player then
        raise exception 'Your opponent has already locked this turn.';
      end if;
      if v_match.turn_deadline_at is null
        or v_match.turn_deadline_at<=clock_timestamp() then
        raise exception 'The turn timer has expired. Refresh the match.';
      end if;
    end if;
  elsif not v_match.guest_is_bot and (
    v_match.turn_deadline_at is null or v_match.turn_deadline_at<=clock_timestamp()
  ) then
    raise exception 'The turn timer has expired. Refresh the match.';
  end if;

  if v_match.host_user_id=p_user then
    if v_match.host_plan is not null then raise exception 'Your plan is already locked.'; end if;
    update public.bf_complex_matches
    set host_draft=p_draft,updated_at=clock_timestamp()
    where id=p_match;
  else
    if v_match.guest_plan is not null then raise exception 'Your plan is already locked.'; end if;
    update public.bf_complex_matches
    set guest_draft=p_draft,updated_at=clock_timestamp()
    where id=p_match;
  end if;
  return true;
end;
$$;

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
      or (
        v_echolocation_second_player=host_user_id
        and state->>'firstRevealPlayerId'='00000000-0000-4000-8000-000000000001'
      )
      or (
        state->>'turn'=state->>'turnLimit'
        and coalesce(state#>'{roguelite,playerRelics}','[]'::jsonb)
          @> '[{"id":"battlefield_compass"}]'::jsonb
      )
    );
  return found;
end;
$$;

create or replace function public.bf_complex_match_commit_resolution(
  p_user uuid, p_match uuid, p_version integer, p_state jsonb, p_events jsonb, p_status text, p_winner uuid
)
returns boolean
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_bot_won boolean:=false;
  v_echolocation_second_player uuid;
begin
  if p_status not in ('planning','complete') or jsonb_typeof(p_events)<>'array' then
    raise exception 'Invalid resolution result.';
  end if;
  select * into v_match from public.bf_complex_matches where id=p_match for update;
  if not found or (v_match.host_user_id is distinct from p_user and v_match.guest_user_id is distinct from p_user) then
    raise exception 'Complex Mode match not found.';
  end if;
  if p_status='complete' then
    if v_match.guest_is_bot then
      if p_winner is not null and p_winner<>v_match.host_user_id then raise exception 'Complex Mode bot match winner is invalid.'; end if;
      v_bot_won:=p_state->>'winnerUserId'='00000000-0000-4000-8000-000000000001';
    elsif p_winner is not null and p_winner not in (v_match.host_user_id,v_match.guest_user_id) then
      raise exception 'Complex Mode winner is not a match participant.';
    end if;
  end if;
  v_echolocation_second_player :=
    public.bf_complex_match_echolocation_second_player(p_state);
  update public.bf_complex_matches set state=p_state,last_events=p_events,status=p_status,winner_user_id=p_winner,
    host_plan=null,guest_plan=null,host_draft='[]'::jsonb,guest_draft='[]'::jsonb,
    turn_deadline_at=case
      when p_status='planning' and not v_match.guest_is_bot
        and v_echolocation_second_player is null
      then clock_timestamp()+case
        when v_match.roguelite_run_id is not null then interval '15 seconds'
        else interval '60 seconds'
      end
      else null
    end,
    version=version+1,updated_at=clock_timestamp()
  where id=p_match and version=p_version and status='resolving';
  if not found then return false; end if;
  if p_status='complete' and v_match.roguelite_run_id is null then
    if v_match.guest_is_bot then perform public.bf_complex_match_bot_settle(p_match,v_bot_won);
    else perform public.bf_complex_settle_completed_match(p_match,p_winner); end if;
  end if;
  return true;
end
$$;

update public.bf_complex_ability_catalog
set description='On the turn after this card is played, show where your opponent will play cards this turn if you reveal second. You cannot play cards until they lock their turn. If you reveal first, you will see where they play next turn instead. Enemy cards stay hidden.'
where id='echolocation';

commit;
