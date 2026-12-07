begin;
set local lock_timeout='5s';
alter table public.bf_solo_offline_sessions add column if not exists bot_plan jsonb;

-- Freeze objective-aware bot choices once, without seeing the player's future
-- picks. The client can reveal/score locally; settlement uses this same plan.
create or replace function public.bf_offline_arena_bot_plan(p_match_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.matches;s public.bf_solo_offline_sessions;plan jsonb:='[]';history jsonb;
 choices jsonb;part jsonb;hand jsonb;card jsonb;t integer;seat_no integer;slot integer;
begin
 select * into s from public.bf_solo_offline_sessions where match_id=p_match_id and user_id=auth.uid() for update;
 if not found then raise exception 'Offline session not found';end if;
 if s.bot_plan is not null then return s.bot_plan;end if;
 select * into m from public.matches where id=p_match_id and owner_id=auth.uid();
 history:=m.turn_log;
 for choices in select x->'choices' from jsonb_array_elements(history) x loop
  plan:=plan||jsonb_build_array((select coalesce(jsonb_agg(c),'[]') from jsonb_array_elements(choices) c where (c->>'seat')::integer<>0));
 end loop;
 for t in m.current_turn+1..6 loop
  choices:='[]';
  for part in select x from jsonb_array_elements(m.deck_snapshot->'participants') x where (x->>'seat')::integer<>0 loop
   seat_no:=(part->>'seat')::integer;
   hand:=public.bf_solo_hand(part->'deck',history,seat_no,t,m.starting_hand_size);
   slot:=public.bf_choose_hand(hand,m.difficulty,m.mode,t,m.schedule,m.scores,seat_no,5);
   select x into card from jsonb_array_elements(hand) x where (x->>'slot')::integer=slot;
   if card is null then raise exception 'No legal offline bot card';end if;
   choices:=choices||jsonb_build_array(jsonb_build_object('seat',seat_no,'card_id',card->>'id'));
  end loop;
  plan:=plan||jsonb_build_array(choices);
  history:=history||jsonb_build_array(jsonb_build_object('choices',choices));
 end loop;
 update public.bf_solo_offline_sessions set bot_plan=plan where session_id=s.session_id;
 return plan;
end $$;
revoke all on function public.bf_offline_arena_bot_plan(uuid) from public,anon,authenticated;

-- Existing unfinished bot matches may be resumed locally without replaying or
-- changing already-resolved turns.
do $patch$
declare routine text; anchor text; replacement text; definition text;
begin
 for routine,anchor,replacement in select * from (values
  ('public.bf_solo_offline_prepare(uuid)','m.current_turn<>0','m.current_turn>6'),
  ('public.bf_solo_offline_prepare(uuid)','jsonb_array_length(coalesce(m.turn_log,''[]''::jsonb))<>0','jsonb_array_length(coalesce(m.turn_log,''[]''::jsonb))<>m.current_turn'),
  ('public.bf_solo_offline_prepare(uuid)','Only a new, untouched solo match can be prepared for offline play','Only an unfinished solo match can be prepared for offline play'),
  ('public.bf_solo_offline_prepare(uuid)',
   'return jsonb_build_object(''session_id'',s.session_id,''expires_at'',s.expires_at,''match'',to_jsonb(m));',
   'return jsonb_build_object(''session_id'',s.session_id,''expires_at'',s.expires_at,''match'',to_jsonb(m),''bot_choices'',public.bf_offline_arena_bot_plan(m.id));'),
  ('public.bf_solo_offline_complete(uuid,uuid,uuid,uuid[])','m.current_turn<>0','m.current_turn>6 or m.forfeited or m.outcome is not null'),
  ('public.bf_solo_offline_complete(uuid,uuid,uuid,uuid[])','jsonb_array_length(coalesce(m.turn_log,''[]''::jsonb))<>0','jsonb_array_length(coalesce(m.turn_log,''[]''::jsonb))<>m.current_turn'),
  ('public.bf_solo_offline_complete(uuid,uuid,uuid,uuid[])',
   'perform public.play_match_turn(p_match_id,p_card_ids[i],''[]''::jsonb,i);',
   'if i<=m.current_turn then
      if not exists(select 1 from jsonb_array_elements(m.turn_log->(i-1)->''choices'') choice
        where (choice->>''seat'')::integer=0 and choice->>''card_id''=p_card_ids[i]::text) then
        raise exception ''A previously played turn cannot be changed'';
      end if;
    else
      perform public.play_match_turn(p_match_id,p_card_ids[i],''[]''::jsonb,i);
    end if;'),
  ('public.bf_solo_offline_complete(uuid,uuid,uuid,uuid[])',
   'perform public.finish_match(p_match_id);',
   'update public.matches set status=''completed'',completed_at=coalesce(completed_at,clock_timestamp())
      where id=p_match_id and current_turn=6 and status=''active'';
    perform public.finish_match(p_match_id);'),
  ('public.bf_worker_tick_before_ranked()',
   'if r.auto_fill and r.fill_at<=clock_timestamp() then',
   'if r.auto_fill and r.fill_at<=clock_timestamp() and public.bf_arena_turns_are_timed(r.id) then'),
  ('public.play_match_turn(uuid,uuid,jsonb)',
   'chosen_slot:=public.bf_choose_hand(hand,m.difficulty,m.mode,turn_no,m.schedule,m.scores,seat_no,likely);',
   'select (x->>''slot'')::integer into chosen_slot from jsonb_array_elements(hand) x
      where x->>''id''=(select c->>''card_id'' from public.bf_solo_offline_sessions os
        cross join lateral jsonb_array_elements(os.bot_plan->(turn_no-1)) c
        where os.match_id=m.id and os.status=''active'' and (c->>''seat'')::integer=seat_no)
      limit 1;
    if chosen_slot is null then
      chosen_slot:=public.bf_choose_hand(hand,m.difficulty,m.mode,turn_no,m.schedule,m.scores,seat_no,likely);
    end if;')
 ) patches(routine,anchor,replacement)
 loop
  definition:=pg_get_functiondef(routine::regprocedure);
  if position(replacement in definition)>0 then continue;end if;
  if position(anchor in definition)=0 then
   raise exception 'Inspect current offline Arena definition for %',routine;
  end if;
  execute replace(definition,anchor,replacement);
 end loop;
end $patch$;

create table if not exists public.bf_arena_offline_rooms (
 room_id uuid primary key references public.bf_rooms(id) on delete cascade,
 match_id uuid not null unique references public.matches(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 card_ids uuid[] not null default '{}'
);
alter table public.bf_arena_offline_rooms enable row level security;
revoke all on public.bf_arena_offline_rooms from public,anon,authenticated;
grant all on public.bf_arena_offline_rooms to service_role;

create or replace function public.bf_online_bot_offline_prepare(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 uid uuid:=auth.uid();r public.bf_rooms;om public.bf_matches;sm public.matches;
 os public.bf_solo_offline_sessions;mapping public.bf_arena_offline_rooms;
 human_seat integer;seat_order integer[];old_seat integer;new_seat integer;
 roster jsonb;history jsonb:='[]';choices jsonb;pts jsonb;totals jsonb;
 reveal jsonb;card jsonb;prior uuid[]:='{}';pending uuid;v_scores integer[];prepared jsonb;human_team integer;
 previous_ranked text:=coalesce(nullif(current_setting('bf.ranked_mode',true),''),'false');
begin
 if uid is null then raise exception 'Sign in is required';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 -- Joins and worker transitions take this same room lock. A racing human join
 -- must either finish first (and prevent conversion) or see a closed room.
 select * into r from public.bf_rooms where id=p_room_id for update;
 if not found then raise exception 'Room not found';end if;
 select * into mapping from public.bf_arena_offline_rooms where room_id=r.id and user_id=uid;
 if found then
  select * into sm from public.matches where id=mapping.match_id and owner_id=uid;
  select * into os from public.bf_solo_offline_sessions where match_id=sm.id and user_id=uid;
  return jsonb_build_object('session_id',os.session_id,'expires_at',os.expires_at,'match',to_jsonb(sm),'card_ids',to_jsonb(mapping.card_ids),'bot_choices',os.bot_plan);
 end if;
 select seat into human_seat from public.bf_seats where room_id=r.id and user_id=uid and not is_bot;
 if human_seat is null then raise exception 'You are not a human member of this room';end if;
 if r.status not in ('waiting','active') then raise exception 'This room is no longer playable';end if;
 if public.bf_arena_turns_are_timed(r.id) then raise exception 'Rooms with other human players stay online';end if;
 if exists(select 1 from public.bf_seats where room_id=r.id and user_id=uid and forfeited_at is not null) then
  raise exception 'A forfeited battle cannot be resumed';
 end if;
 if exists(select 1 from public.matches where owner_id=uid and status='active') then
  raise exception 'Resume or finish your other solo battle first';
 end if;
 if r.status='waiting' then perform public.bf_fill(r.id);perform public.bf_start(r.id);end if;
 select * into om from public.bf_matches where room_id=r.id for update;
 if not found or om.state='completed' then raise exception 'This battle already ended';end if;
 -- Normalize the sole human to seat zero while preserving 2v2 partnerships.
 select array_agg(seat order by case
   when seat=human_seat then 0
   when r.mode='2v2' and mod(seat,2)=mod(human_seat,2) then 2
   when r.mode='2v2' then 1 else 1 end,seat)
 into seat_order from public.bf_seats where room_id=r.id;
 if r.mode='2v2' then
  select team into human_team from public.bf_seats where room_id=r.id and seat=human_seat;
  seat_order:=array[human_seat,
   (select min(seat) from public.bf_seats where room_id=r.id and team<>human_team),
   (select seat from public.bf_seats where room_id=r.id and seat<>human_seat and team=human_team),
   (select max(seat) from public.bf_seats where room_id=r.id and team<>human_team)];
 end if;
 select jsonb_agg(jsonb_build_object('seat',n-1,'name',s.username,'is_human',s.user_id=uid,
   'is_bot',s.is_bot,'deck',s.deck) order by n),array_agg(0 order by n)
 into roster,v_scores from unnest(seat_order) with ordinality a(seat,n)
 join public.bf_seats s on s.room_id=r.id and s.seat=a.seat;
 -- The solo insert guard rejects an existing online activity reservation.
 -- Release only this player's lease under the held player/room locks; a
 -- failed insert or preparation rolls the release back with the whole handoff.
 delete from public.bf_activity where user_id=uid and room_id=r.id;
 perform set_config('bf.ranked_mode',r.ranked::text,true);
 insert into public.matches(owner_id,mode,difficulty,deck_snapshot,schedule,scores,ranked,starting_hand_size)
 values(uid,r.mode,r.difficulty,jsonb_build_object('participants',roster),r.schedule,v_scores,r.ranked,om.starting_hand_size)
 returning * into sm;
 perform set_config('bf.ranked_mode',previous_ranked,true);
 -- Insert triggers tag rank and generate objectives. Keep the original room's
 -- objectives instead of silently rerolling a battle that already has history.
 update public.matches set schedule=r.schedule where id=sm.id returning * into sm;
 prepared:=public.bf_solo_offline_prepare(sm.id);
 for reveal in select t.reveal from public.bf_turns t where t.match_id=om.id order by t.turn loop
  choices:='[]';pts:='[]';totals:='[]';
  for new_seat in 0..array_length(seat_order,1)-1 loop
   old_seat:=seat_order[new_seat+1];
   select x into card from jsonb_array_elements(reveal->'cards') x where (x->>'seat')::integer=old_seat;
   if card is null then raise exception 'Cannot restore an incomplete revealed turn';end if;
   choices:=choices||jsonb_build_array(jsonb_build_object('seat',new_seat,'card_id',card->>'id'));
   pts:=pts||jsonb_build_array((reveal->'points'->>old_seat)::integer);
   totals:=totals||jsonb_build_array((reveal->'scores'->>old_seat)::integer);
   if new_seat=0 then prior:=array_append(prior,(card->>'id')::uuid);end if;
  end loop;
  history:=history||jsonb_build_array(jsonb_build_object('turn',reveal->'turn','point_multiplier',reveal->'point_multiplier',
   'element',reveal->'challenge'->>'biome','objective',reveal->'challenge'->>'rank','choices',choices,'points',pts,'scores',totals));
 end loop;
 select array_agg(om.scores[seat+1] order by n) into v_scores from unnest(seat_order) with ordinality a(seat,n);
 update public.matches set current_turn=jsonb_array_length(history),turn_log=history,scores=v_scores
 where id=sm.id returning * into sm;
 update public.bf_solo_offline_sessions set bot_plan=null where match_id=sm.id;
 select (s.deck->sub.slot->>'id')::uuid into pending from public.bf_submissions sub
 join public.bf_seats s on s.room_id=r.id and s.seat=human_seat
 where sub.match_id=om.id and sub.seat=human_seat and sub.turn=jsonb_array_length(history)+1;
 if pending is not null then prior:=array_append(prior,pending);end if;
 insert into public.bf_arena_offline_rooms(room_id,match_id,user_id,card_ids) values(r.id,sm.id,uid,prior);
 update public.bf_rooms set status='closed' where id=r.id;
 delete from public.bf_activity where room_id=r.id;
 delete from public.bf_queue where room_id=r.id;
 update public.bf_invites set revoked=true where room_id=r.id;
 return prepared||jsonb_build_object('match',to_jsonb(sm),'card_ids',to_jsonb(prior),'bot_choices',public.bf_offline_arena_bot_plan(sm.id));
end $$;
revoke all on function public.bf_online_bot_offline_prepare(uuid) from public,anon;
grant execute on function public.bf_online_bot_offline_prepare(uuid) to authenticated;
commit;
