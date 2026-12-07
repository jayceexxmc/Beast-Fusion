begin;

alter table public.matches add column if not exists forfeited boolean not null default false;
alter table public.bf_seats add column if not exists forfeited_at timestamptz;

-- Add one point to the existing one-point element score, before final-turn x2.
-- Keep all existing Power/category/Mythic rules and historical scores intact.
create or replace function public.bf_score_turn(p_cards jsonb,p_challenge jsonb,p_turn integer)
returns integer[] language plpgsql immutable set search_path=public,pg_temp as $$
declare points integer[];card jsonb;biome text;elements jsonb;i integer;
begin
 if p_turn is null or p_turn not between 1 and 6 then raise exception 'Invalid scoring turn';end if;
 points:=public.bf_score(p_cards,p_challenge);
 elements:=case when coalesce((p_challenge->>'ranked')::boolean,false)
  then coalesce(p_challenge->'biomes',jsonb_build_array(p_challenge->>'biome'))
  else jsonb_build_array(p_challenge->>'biome') end;
 for card in select value from jsonb_array_elements(p_cards) loop
  i:=(card->>'seat')::integer+1;
  for biome in select value from jsonb_array_elements_text(elements) loop
   if public.bf_card_matches(card,biome) then points[i]:=points[i]+1;end if;
  end loop;
 end loop;
 if p_turn=6 then
  for i in 1..array_length(points,1) loop points[i]:=points[i]*2;end loop;
 end if;
 return points;
end $$;
revoke all on function public.bf_score_turn(jsonb,jsonb,integer) from public,anon,authenticated;

do $patch$
declare body text;anchor text;replacement text;
begin
 body:=pg_get_functiondef('public.bf_resolve(uuid)'::regprocedure);
 anchor:=$a$reveal_until=clock_timestamp()+interval '5 seconds'$a$;
 if strpos(body,anchor)>0 then
  execute replace(body,anchor,$a$reveal_until=clock_timestamp()+interval '2 seconds'$a$);
 elsif strpos(body,$a$reveal_until=clock_timestamp()+interval '2 seconds'$a$)=0 then
  raise exception 'Unexpected arena reveal duration';
 end if;

 body:=pg_get_functiondef('public.bf_reward(uuid)'::regprocedure);
 anchor:='where room_id=r.id and not is_bot order by user_id loop';
 if strpos(body,anchor)=0 then raise exception 'Unexpected online reward roster';end if;
 execute replace(body,anchor,'where room_id=r.id and not is_bot and forfeited_at is null order by user_id loop');

 body:=pg_get_functiondef('public.bf_online_state(uuid)'::regprocedure);
 anchor:=$a$'bot_controlled',s.bot_controlled,'team',s.team$a$;
 if strpos(body,anchor)=0 then raise exception 'Unexpected online seat state';end if;
 body:=replace(body,anchor,$a$'bot_controlled',s.bot_controlled,'forfeited',s.forfeited_at is not null,'team',s.team$a$);
 anchor:=$a$'bot_controlled',me.bot_controlled,$a$;
 if strpos(body,anchor)=0 then raise exception 'Unexpected online self state';end if;
 execute replace(body,anchor,$a$'bot_controlled',me.bot_controlled,'forfeited',me.forfeited_at is not null,$a$);

 body:=pg_get_functiondef('public.finish_match(uuid)'::regprocedure);
 anchor:=$a$if v_match.id is null then raise exception 'Match not found'; end if;$a$;
 if strpos(body,anchor)=0 then raise exception 'Unexpected solo result authorization';end if;
 replacement:=anchor||$a$
  if v_match.forfeited then
    return jsonb_build_object('xp',0,'outcome','loss','scores',to_jsonb(v_match.scores),
      'already_awarded',true,'forfeited',true);
  end if;$a$;
 execute replace(body,anchor,replacement);

 body:=pg_get_functiondef('public.bf_animal_quiz_answer(uuid,uuid,uuid)'::regprocedure);
 anchor:='old_level integer;new_level integer;new_total integer;receipt_value jsonb;';
 if strpos(body,anchor)=0 then raise exception 'Unexpected quiz answer variables';end if;
 body:=replace(body,anchor,anchor||'reward_amount integer;milestone_bonus integer;');
 anchor:=$a$select level,total_xp+10 into old_level,new_total from public.profiles where id=p_user for update;$a$;
 if strpos(body,anchor)=0 then raise exception 'Unexpected quiz XP reward';end if;
 body:=replace(body,anchor,$a$milestone_bonus:=case when mod(r.score+1,10)=0 then 10 else 0 end;
  reward_amount:=2+milestone_bonus;
  select level,total_xp+reward_amount into old_level,new_total from public.profiles where id=p_user for update;$a$);
 anchor:=$a$perform public.bf_credit_coins(p_user,'animal-quiz:'||q.id::text,'minigame',10,
   jsonb_build_object('game','animalquiz','question_id',q.id,'account_xp',10));
  receipt_value:=jsonb_build_object('account_xp',10,'coins',10,
   'level_before',old_level,'level_after',new_level,'timeout',false);$a$;
 if strpos(body,anchor)=0 then raise exception 'Unexpected quiz coin reward';end if;
 execute replace(body,anchor,$a$perform public.bf_credit_coins(p_user,'animal-quiz:'||q.id::text,'minigame',reward_amount,
   jsonb_build_object('game','animalquiz','question_id',q.id,'account_xp',reward_amount,
    'correct_answer_number',r.score+1,'milestone_bonus',milestone_bonus));
  receipt_value:=jsonb_build_object('account_xp',reward_amount,'coins',reward_amount,
   'milestone_bonus_xp',milestone_bonus,'milestone_bonus_coins',milestone_bonus,
   'level_before',old_level,'level_after',new_level,'timeout',false);$a$);
end $patch$;

create function public.bf_solo_forfeit(p_match_id uuid) returns public.matches
language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.matches;uid uuid:=auth.uid();
begin
 if uid is null then raise exception 'Sign in required';end if;
 select * into m from public.matches where id=p_match_id and owner_id=uid for update;
 if m.id is null then raise exception 'Match not found';end if;
 if m.forfeited then return m;end if;
 if m.status<>'active' then raise exception 'This match has already finished';end if;
 update public.matches set status='abandoned',forfeited=true,outcome='loss',
  xp_awarded=0,completed_at=clock_timestamp() where id=m.id returning * into m;
 update public.profiles set losses=losses+1,matches_played=matches_played+1 where id=uid;
 update public.bf_arena_streaks set current_streak=0,updated_at=clock_timestamp() where user_id=uid;
 return m;
end $$;
revoke all on function public.bf_solo_forfeit(uuid) from public,anon;
grant execute on function public.bf_solo_forfeit(uuid) to authenticated;

-- A voluntary forfeit is permanent, unlike a reconnectable disconnect takeover.
create function public.bf_keep_forfeited_seat() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin
 if old.forfeited_at is not null then
  new.forfeited_at:=old.forfeited_at;new.bot_controlled:=true;
 end if;
 return new;
end $$;
create trigger bf_forfeited_seat before update on public.bf_seats
 for each row execute function public.bf_keep_forfeited_seat();

create function public.bf_block_forfeited_submission() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not new.automatic and exists(
  select 1 from public.bf_matches m join public.bf_seats s on s.room_id=m.room_id
  where m.id=new.match_id and s.seat=new.seat and s.forfeited_at is not null
 ) then raise exception 'This seat has forfeited the match';end if;
 return new;
end $$;
create trigger bf_forfeit_submission_guard before insert on public.bf_submissions
 for each row execute function public.bf_block_forfeited_submission();
revoke all on function public.bf_keep_forfeited_seat(),public.bf_block_forfeited_submission() from public,anon,authenticated;

create function public.bf_online_forfeit(p_room_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();s public.bf_seats;m public.bf_matches;r public.bf_rooms;
begin
 if uid is null then raise exception 'Sign in required';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select * into s from public.bf_seats where room_id=p_room_id and user_id=uid;
 if s.user_id is null or s.is_bot then raise exception 'Room not found or access denied';end if;
 if s.forfeited_at is not null then return public.bf_online_state(p_room_id);end if;
 select * into m from public.bf_matches where room_id=p_room_id for update;
 select * into r from public.bf_rooms where id=p_room_id;
 if m.id is null or m.state='completed' or r.status<>'active' then raise exception 'This match is not active';end if;
 update public.bf_seats set forfeited_at=clock_timestamp(),bot_controlled=true
  where room_id=p_room_id and user_id=uid;
 delete from public.bf_activity where user_id=uid and room_id=p_room_id;
 delete from public.bf_queue where user_id=uid and room_id=p_room_id;
 update public.profiles set losses=losses+1,matches_played=matches_played+1 where id=uid;
 update public.bf_arena_streaks set current_streak=0,updated_at=clock_timestamp() where user_id=uid;
 insert into public.bf_events(room_id,message) values(p_room_id,s.username||' forfeited. A bot will finish this seat; no rewards will be paid to that player.');
 return public.bf_online_state(p_room_id);
end $$;
revoke all on function public.bf_online_forfeit(uuid) from public,anon;
grant execute on function public.bf_online_forfeit(uuid) to authenticated;

-- Service-only authorization for appearance fields of an actual match roster.
create function public.bf_online_avatar_players(p_match_id uuid,p_viewer uuid) returns uuid[]
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare rid uuid;result uuid[];
begin
 select m.room_id into rid from public.bf_matches m join public.bf_seats s on s.room_id=m.room_id
  where m.id=p_match_id and s.user_id=p_viewer;
 if rid is null then raise exception 'Match avatars are unavailable';end if;
 select array_agg(user_id order by seat) into result from public.bf_seats
  where room_id=rid and not is_bot;
 return coalesce(result,'{}'::uuid[]);
end $$;
revoke all on function public.bf_online_avatar_players(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_online_avatar_players(uuid,uuid) to service_role;

create function public.bf_online_opponent_profile(p_match_id uuid,p_opponent_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 if not exists(
  select 1 from public.bf_matches m
  join public.bf_seats viewer on viewer.room_id=m.room_id and viewer.user_id=auth.uid()
  join public.bf_seats opponent on opponent.room_id=m.room_id and opponent.user_id=p_opponent_id
  where m.id=p_match_id and m.state='completed' and not opponent.is_bot
 ) then raise exception 'This completed match profile is unavailable';end if;
 select jsonb_build_object('user_id',p.id,'username',p.username,'avatar_url',p.avatar_url,
  'avatar_border',p.avatar_border,'avatar_hat',p.avatar_hat,'level',p.level,'total_xp',p.total_xp,
  'wins',p.wins,'losses',p.losses,'matches_played',p.matches_played,
  'collection_size',coalesce((select sum(c.copies) from public.cards c where c.owner_id=p.id),0))
 into result from public.profiles p where p.id=p_opponent_id;
 if result is null then raise exception 'Player profile is unavailable';end if;
 return result;
end $$;
revoke all on function public.bf_online_opponent_profile(uuid,uuid) from public,anon;
grant execute on function public.bf_online_opponent_profile(uuid,uuid) to authenticated;

notify pgrst,'reload schema';
commit;
