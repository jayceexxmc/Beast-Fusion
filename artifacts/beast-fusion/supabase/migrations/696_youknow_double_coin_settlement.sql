begin;
set local lock_timeout='5s';

alter table public.bf_mini_rooms
  drop constraint if exists bf_mini_rooms_reward_version_check;
alter table public.bf_mini_rooms
  add constraint bf_mini_rooms_reward_version_check
  check (reward_version in (1,2,3,4,5));
alter table public.bf_mini_card_play_rewards
  drop constraint if exists bf_mini_card_play_rewards_coins_check;
alter table public.bf_mini_card_play_rewards
  add constraint bf_mini_card_play_rewards_coins_check
  check (coins in (1,2));

create or replace function public.bf_youknow_results_v5(p_state jsonb,p_mode text,p_capacity integer)
returns jsonb
language sql stable
set search_path=public,pg_temp
as $function$
  select coalesce(jsonb_agg(
    result||jsonb_build_object(
      'base_win_coins',coalesce((result->>'base_win_coins')::integer,0)*2,
      'hand_value_coins',coalesce((result->>'hand_value_coins')::integer,0)*2,
      'coins',coalesce((result->>'coins')::integer,0)*2,
      'scored_coins',coalesce((result->>'scored_coins')::integer,0)*2
    ) order by ord
  ),'[]'::jsonb)
  from jsonb_array_elements(public.bf_youknow_results_v3(p_state,p_mode,p_capacity))
    with ordinality as results(result,ord)
$function$;
revoke all on function public.bf_youknow_results_v5(jsonb,text,integer)
  from public,anon,authenticated;

do $migration$
declare
  definition text;
  old_text text;
  new_text text;
  found_count integer;
begin
  select pg_get_functiondef('public.bf_mini_lobby_core(text,jsonb)'::regprocedure)
    into definition;
  old_text:='returning id into rid;'||chr(10)||
    '    update public.bf_mini_rooms set mode=coalesce(p_payload->>''mode'',''solo'') where id=rid;';
  new_text:='returning id into rid;'||chr(10)||
    '    if game=''youknow'' then update public.bf_mini_rooms set reward_version=5 where id=rid; end if;'||chr(10)||
    '    update public.bf_mini_rooms set mode=coalesce(p_payload->>''mode'',''solo'') where id=rid;';
  if position('set reward_version=5 where id=rid' in definition)=0 then
    found_count:=length(definition)-length(replace(definition,old_text,''));
    if found_count=0 then
      raise exception 'YouKnow room creation anchor not found';
    end if;
    definition:=replace(definition,old_text,new_text);
    execute definition;
  end if;

  select pg_get_functiondef('public.bf_mini_award_youknow_card_play()'::regprocedure)
    into definition;
  old_text:='insert into public.bf_mini_card_play_rewards(room_id,user_id,seat,step)'||
    chr(10)||'    values(new.id,reward_user,reward_seat,reward_step)';
  new_text:='insert into public.bf_mini_card_play_rewards(room_id,user_id,seat,step,coins)'||
    chr(10)||'    values(new.id,reward_user,reward_seat,reward_step,case when reward_version>=5 then 2 else 1 end)';
  if position('step,coins)' in definition)=0 then
    if position(old_text in definition)=0 then
      raise exception 'YouKnow card-play reward anchor not found';
    end if;
    definition:=replace(definition,old_text,new_text);
    execute definition;
  end if;

  select pg_get_functiondef('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure)
    into definition;

  old_text:='CASE WHEN r.reward_version>=3'||chr(10)||
    '        THEN public.bf_youknow_results_v3(p_state,r.mode,r.capacity)';
  new_text:='CASE WHEN r.reward_version>=5'||chr(10)||
    '        THEN public.bf_youknow_results_v5(p_state,r.mode,r.capacity)'||chr(10)||
    '        WHEN r.reward_version>=3'||chr(10)||
    '        THEN public.bf_youknow_results_v3(p_state,r.mode,r.capacity)';
  if position('public.bf_youknow_results_v5(p_state,r.mode,r.capacity)' in definition)=0 then
    if position(old_text in definition)=0 then
      raise exception 'YouKnow result-version anchor not found';
    end if;
    definition:=replace(definition,old_text,new_text);
  end if;

  if position('SELECT count(*)::integer * CASE WHEN r.reward_version>=5' in definition)=0 then
    old_text:='SELECT count(*)::integer';
    found_count:=length(definition)-length(replace(definition,old_text,''));
    if found_count<>length(old_text) then
      raise exception 'Unexpected number of final card-event count anchors';
    end if;
    definition:=replace(definition,old_text,
      'SELECT count(*)::integer * CASE WHEN r.reward_version>=5 THEN 2 ELSE 1 END');
  end if;

  if position('case when r.reward_version>=5 then 0 else pending.card_play_coins end' in definition)=0 then
    old_text:='+pending.card_play_coins';
    found_count:=length(definition)-length(replace(definition,old_text,''));
    if found_count<>2*length(old_text) then
      raise exception 'Unexpected number of pending card-coin settlement anchors';
    end if;
    definition:=replace(definition,old_text,
      '+case when r.reward_version>=5 then 0 else pending.card_play_coins end');
  end if;

  if position('coalesce((x->>''card_play_coins'')::integer,0) else 0 end' in definition)=0 then
    old_text:='*seat_row.coin_multiplier';
    found_count:=length(definition)-length(replace(definition,old_text,''));
    if found_count<>2*length(old_text) then
      raise exception 'Unexpected number of YouKnow stake-multiplier anchors';
    end if;
    definition:=replace(definition,old_text,
      '*seat_row.coin_multiplier+case when r.reward_version>=5 then coalesce((x->>''card_play_coins'')::integer,0) else 0 end');
  end if;

  if position('public.bf_youknow_results_v5(p_state,r.mode,r.capacity)' in definition)>0
    and position('case when r.reward_version>=5 then 0 else pending.card_play_coins end' in definition)>0
    and position('coalesce((x->>''card_play_coins'')::integer,0) else 0 end' in definition)>0 then
    execute definition;
  else
    raise exception 'YouKnow settlement version 5 was not fully installed';
  end if;
end
$migration$;

comment on function public.bf_youknow_results_v5(jsonb,text,integer) is
  'Doubles YouKnow match-result wins and losses for reward-version-5 rooms; fixed per-card coins are added after stake multiplication.';

commit;
