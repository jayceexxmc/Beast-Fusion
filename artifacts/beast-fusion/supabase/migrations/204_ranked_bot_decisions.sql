-- Deck generation is deliberately unchanged. League skill affects ONLY a
-- decision from an already-dealt hand and the current public challenge.
begin;

alter table public.matches add column if not exists bot_league text
  check (bot_league in ('Rookie','Novice','Pro','Master','Eternal'));
alter table public.bf_matches add column if not exists bot_league text
  check (bot_league in ('Rookie','Novice','Pro','Master','Eternal'));

create or replace function public.bf_ranked_bot_league(p_user uuid)
returns text language sql stable security definer set search_path=public,pg_temp as $$
 select case when count(*)>=120 then 'Eternal' when count(*)>=90 then 'Master'
   when count(*)>=60 then 'Pro' when count(*)>=30 then 'Novice' else 'Rookie' end
 from public.bf_ranked_wins where user_id=p_user
$$;

create or replace function public.bf_freeze_bot_league()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare is_ranked boolean;
begin
 if tg_table_name='bf_matches' then
   select ranked into is_ranked from public.bf_rooms where id=new.room_id;
   new.bot_league:=case when is_ranked then public.bf_arena_bot_league(new.room_id) else null end;
 elsif not new.ranked then
   new.bot_league:=null;
 elsif tg_op='INSERT' then
   new.bot_league:=public.bf_ranked_bot_league(new.owner_id);
 elsif not coalesce(old.ranked,false) then
   new.bot_league:=public.bf_ranked_bot_league(new.owner_id);
 end if;
 return new;
end $$;

-- Run after the existing insert triggers which tag solo matches as ranked.
drop trigger if exists zz_bf_freeze_bot_league on public.matches;
create trigger zz_bf_freeze_bot_league before insert or update of ranked
 on public.matches for each row execute function public.bf_freeze_bot_league();
drop trigger if exists zz_bf_freeze_bot_league on public.bf_matches;
create trigger zz_bf_freeze_bot_league before insert
 on public.bf_matches for each row execute function public.bf_freeze_bot_league();

create or replace function public.bf_choose_league_hand(
 p_hand jsonb,p_league text,p_challenge jsonb,p_likely numeric
) returns integer language plpgsql set search_path=public,pg_temp as $$
declare chance numeric;c jsonb;merit numeric;best numeric:=-999;slot integer;
begin
 chance:=case p_league when 'Rookie' then 0 when 'Novice' then 0.25
   when 'Pro' then 0.5 when 'Master' then 0.75 when 'Eternal' then 0.95 end;
 if chance is null then raise exception 'Unknown Arena bot league';end if;
 if jsonb_typeof(p_hand) is distinct from 'array' then raise exception 'Invalid Arena bot hand';end if;
 if jsonb_array_length(p_hand)=0 then raise exception 'Empty Arena bot hand';end if;
 if chance=0 or random()>=chance then
   select (x->>'slot')::integer into slot from jsonb_array_elements(p_hand) x order by random() limit 1;
 else
   for c in select value from jsonb_array_elements(p_hand) loop
     -- Merit estimates contested power from previously revealed cards, never
     -- opponents' submissions/hands. Add the second point per element hit:
     -- bf_rank_card_merit's legacy estimate counts only one.
     merit:=public.bf_rank_card_merit(c,p_challenge,coalesce(p_likely,5))+
       (select count(*) from jsonb_array_elements_text(
         coalesce(p_challenge->'biomes',jsonb_build_array(p_challenge->>'biome'))) e
         where public.bf_card_matches(c,e.value));
     merit:=merit+random()*0.02;
     if merit>best then best:=merit;slot:=(c->>'slot')::integer;end if;
   end loop;
 end if;
 if slot is null then raise exception 'No legal Arena bot slot';end if;
 return slot;
end $$;

-- Patch the current dispatchers, retaining their hand construction, used-card
-- checks, rewards, offline-plan replay and unrelated concurrency safeguards.
do $$
declare spec record;definition text;
begin
 for spec in select * from (values
  ('public.bf_bot_slot(uuid,integer)',
   'return public.bf_choose_hand(hand,r.difficulty,r.mode,m.turn,r.schedule,m.scores,p_seat,likely);',
   'if m.bot_league is not null then
      return public.bf_choose_league_hand(hand,m.bot_league,r.schedule->(m.turn-1),likely);
    end if;
    return public.bf_choose_hand(hand,r.difficulty,r.mode,m.turn,r.schedule,m.scores,p_seat,likely);'),
  ('public.play_match_turn(uuid,uuid,jsonb)',
   'chosen_slot:=public.bf_choose_hand(hand,m.difficulty,m.mode,turn_no,m.schedule,m.scores,seat_no,likely);',
   'chosen_slot:=case when m.bot_league is null then
      public.bf_choose_hand(hand,m.difficulty,m.mode,turn_no,m.schedule,m.scores,seat_no,likely)
    else public.bf_choose_league_hand(hand,m.bot_league,m.schedule->(turn_no-1),likely) end;'),
  ('public.bf_offline_arena_bot_plan(uuid)',
   'slot:=public.bf_choose_hand(hand,m.difficulty,m.mode,t,m.schedule,m.scores,seat_no,5);',
   'slot:=case when m.bot_league is null then
      public.bf_choose_hand(hand,m.difficulty,m.mode,t,m.schedule,m.scores,seat_no,5)
    else public.bf_choose_league_hand(hand,m.bot_league,m.schedule->(t-1),5) end;'),
  ('public.bf_online_bot_offline_prepare(uuid)',
   'update public.matches set schedule=r.schedule where id=sm.id returning * into sm;',
   'update public.matches set schedule=r.schedule,bot_league=om.bot_league where id=sm.id returning * into sm;')
 ) p(signature,old_call,new_call)
 loop
   definition:=pg_get_functiondef(to_regprocedure(spec.signature));
   if definition is null then raise exception 'Missing Arena dispatcher: %',spec.signature;end if;
   if position(spec.new_call in definition)>0 then continue;end if;
   if position(spec.old_call in definition)=0 then
     raise exception 'Arena dispatcher changed; inspect before migrating: %',spec.signature;
   end if;
   execute replace(definition,spec.old_call,spec.new_call);
 end loop;
end $$;

revoke all on function public.bf_ranked_bot_league(uuid) from public,anon,authenticated;
revoke all on function public.bf_freeze_bot_league() from public,anon,authenticated;
revoke all on function public.bf_choose_league_hand(jsonb,text,jsonb,numeric) from public,anon,authenticated;

-- Already-started matches and downloaded offline plans are not rerolled.
notify pgrst,'reload schema';
commit;
