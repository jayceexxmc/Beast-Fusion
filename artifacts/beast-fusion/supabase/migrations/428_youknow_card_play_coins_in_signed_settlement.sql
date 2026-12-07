begin;
set local lock_timeout='5s';

alter table public.bf_mini_card_play_rewards
  add column coin_settled boolean not null default false;
comment on column public.bf_mini_card_play_rewards.coin_settled is
  'True when this card coin has been included in the match result or credited under legacy settlement.';

-- Existing per-card coin credits were already paid immediately. Preserve those
-- active/completed histories and only fold new card plays into a match result.
update public.bf_mini_card_play_rewards set coin_settled=true;

create or replace function public.bf_mini_award_youknow_card_play()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  old_events jsonb;
  play_event jsonb;
  reward_seat integer;
  reward_step integer;
  reward_user uuid;
  reward_version integer;
  profile_xp integer;
  inserted_count integer;
  previous_weekend_skip_xp text;
begin
  if new.game is distinct from 'youknow'
    or jsonb_typeof(new.state->'youknow_card_play_events') is distinct from 'array' then
    return new;
  end if;

  old_events:=case
    when jsonb_typeof(old.state->'youknow_card_play_events')='array'
      then old.state->'youknow_card_play_events'
    else '[]'::jsonb
  end;

  for play_event in
    select candidate.value
    from jsonb_array_elements(new.state->'youknow_card_play_events') as candidate(value)
    where not exists (
      select 1
      from jsonb_array_elements(old_events) as previous(value)
      where previous.value=candidate.value
    )
  loop
    if jsonb_typeof(play_event) is distinct from 'object'
      or coalesce(play_event->>'seat','') !~ '^[0-3]$'
      or coalesce(play_event->>'step','') !~ '^[1-9][0-9]*$' then
      continue;
    end if;

    reward_seat:=(play_event->>'seat')::integer;
    reward_step:=(play_event->>'step')::integer;

    select s.user_id,r.reward_version into reward_user,reward_version
    from public.bf_mini_seats s
    join public.bf_mini_rooms r on r.id=s.room_id
    where s.room_id=new.id
      and s.seat=reward_seat
      and s.is_bot=false
      and s.user_id is not null;
    if not found then
      continue;
    end if;

    select p.total_xp into profile_xp
    from public.profiles p
    where p.id=reward_user
    for update;
    if not found then
      continue;
    end if;

    insert into public.bf_mini_card_play_rewards(room_id,user_id,seat,step)
    values(new.id,reward_user,reward_seat,reward_step)
    on conflict(room_id,seat,step) do nothing;
    get diagnostics inserted_count=row_count;
    if inserted_count=0 then
      continue;
    end if;

    -- Pre-stakes rooms retain their original immediate one-coin reward.
    -- Signed-stakes rooms accrue this base coin until final settlement.
    if reward_version<2 then
      perform public.bf_credit_coins(
        reward_user,
        'mini-card-play:'||new.id::text||':'||reward_seat::text||':'||reward_step::text,
        'minigame',
        1::bigint,
        jsonb_build_object(
          'game','youknow',
          'room_id',new.id,
          'seat',reward_seat,
          'card_play_step',reward_step,
          'fixed_coin_reward',true,
          'legacy_room',true
        )
      );
      update public.bf_mini_card_play_rewards
      set coin_settled=true
      where room_id=new.id and seat=reward_seat and step=reward_step;
    end if;

    previous_weekend_skip_xp:=current_setting('bf.weekend_skip_xp',true);
    perform set_config('bf.weekend_skip_xp','true',true);
    perform set_config('bf.reward_match_id','',true);
    perform set_config('bf.reward_room_id',new.id::text,true);
    update public.profiles p
    set total_xp=p.total_xp+1,
        level=public.level_for_xp(p.total_xp+1)
    where p.id=reward_user;
    perform set_config('bf.weekend_skip_xp',coalesce(previous_weekend_skip_xp,''),true);
  end loop;

  return new;
end;
$$;

revoke all on function public.bf_mini_award_youknow_card_play() from public,anon,authenticated,service_role;

do $migration$
declare
  definition text;
  declaration_anchor text:='  amount integer; protected integer;';
  stake_anchor text;
  settlement_anchor text;
  card_play_coin_patch text;
  settlement_patch text;
  coin_details_anchor text:='''coin_multiplier'',s.coin_multiplier,''base_scored_coins'',result->''base_scored_coins''));';
begin
  definition:=pg_get_functiondef('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure);

  if position(declaration_anchor in definition)=0 then
    raise exception 'Unexpected YouKnow settlement declarations; refusing card-play coin change';
  end if;
  definition:=replace(definition,declaration_anchor,
    '  amount integer; protected integer; card_play_coins integer;');

  stake_anchor:=$anchor$
      p_state:=jsonb_set(p_state,'{results}',(SELECT jsonb_agg(
        x||jsonb_build_object('coin_multiplier',seat_row.coin_multiplier,
          'base_scored_coins',(x->>'coins')::integer,
          'coins',(x->>'coins')::integer*seat_row.coin_multiplier,
          'scored_coins',(x->>'scored_coins')::integer*seat_row.coin_multiplier) ORDER BY ord)
        FROM jsonb_array_elements(p_state->'results') WITH ORDINALITY d(x,ord)
        JOIN public.bf_mini_seats seat_row ON seat_row.room_id=p_room AND seat_row.seat=(x->>'seat')::integer));
$anchor$;
  card_play_coin_patch:=$patch$
      p_state:=jsonb_set(p_state,'{results}',(SELECT jsonb_agg(
        x||jsonb_build_object('card_play_coins',pending.card_play_coins,
          'coins',coalesce((x->>'coins')::integer,0)+pending.card_play_coins,
          'scored_coins',coalesce((x->>'scored_coins')::integer,0)+pending.card_play_coins) ORDER BY ord)
        FROM jsonb_array_elements(p_state->'results') WITH ORDINALITY d(x,ord)
        CROSS JOIN LATERAL (
          SELECT
            coalesce((
              SELECT sum(reward.coins)::integer
              FROM public.bf_mini_card_play_rewards reward
              JOIN public.bf_mini_seats human
                ON human.room_id=reward.room_id
                AND human.seat=reward.seat
                AND not human.is_bot
                AND human.user_id is not null
              WHERE reward.room_id=p_room
                AND reward.seat=(x->>'seat')::integer
                AND not reward.coin_settled
            ),0)
            + coalesce((
              SELECT count(*)::integer
              FROM (
                SELECT DISTINCT (event.value->>'seat')::integer as seat,
                  (event.value->>'step')::integer as step
                FROM jsonb_array_elements(
                  case when jsonb_typeof(p_state->'youknow_card_play_events')='array'
                    then p_state->'youknow_card_play_events'
                    else '[]'::jsonb
                  end
                ) as event(value)
                WHERE coalesce(event.value->>'seat','') ~ '^[0-3]$'
                  AND coalesce(event.value->>'step','') ~ '^[1-9][0-9]*$'
              ) final_event
              JOIN public.bf_mini_seats human
                ON human.room_id=p_room
                AND human.seat=final_event.seat
                AND not human.is_bot
                AND human.user_id is not null
              WHERE final_event.seat=(x->>'seat')::integer
                AND not exists(
                  SELECT 1
                  FROM public.bf_mini_card_play_rewards reward
                  WHERE reward.room_id=p_room
                    AND reward.seat=final_event.seat
                    AND reward.step=final_event.step
                )
            ),0) as card_play_coins
        ) pending));
$patch$;

  if position(stake_anchor in definition)=0 then
    raise exception 'Unexpected YouKnow multiplier block; refusing card-play coin change';
  end if;
  definition:=replace(definition,stake_anchor,card_play_coin_patch||stake_anchor);

  if position(coin_details_anchor in definition)=0 then
    raise exception 'Unexpected YouKnow coin receipt details; refusing card-play coin change';
  end if;
  definition:=replace(definition,coin_details_anchor,
    '''coin_multiplier'',s.coin_multiplier,''base_scored_coins'',result->''base_scored_coins'',''card_play_coins'',result->''card_play_coins''));');

  settlement_anchor:=$anchor$
  UPDATE public.bf_mini_rooms SET state=p_state,version=version+1,updated_at=clock_timestamp(),
    status=CASE WHEN jsonb_typeof(p_state->'results')='array' THEN 'completed' ELSE 'active' END WHERE id=p_room;
$anchor$;
  settlement_patch:=$patch$
  UPDATE public.bf_mini_rooms SET state=p_state,version=version+1,updated_at=clock_timestamp(),
    status=CASE WHEN jsonb_typeof(p_state->'results')='array' THEN 'completed' ELSE 'active' END WHERE id=p_room;
  IF r.game='youknow' AND jsonb_typeof(p_state->'results')='array' THEN
    UPDATE public.bf_mini_card_play_rewards
    SET coin_settled=true
    WHERE room_id=p_room AND not coin_settled;
  END IF;
$patch$;
  if position(settlement_anchor in definition)=0 then
    raise exception 'Unexpected YouKnow room finalization; refusing card-play coin change';
  end if;
  definition:=replace(definition,settlement_anchor,settlement_patch);

  execute definition;
end
$migration$;

notify pgrst,'reload schema';
commit;
