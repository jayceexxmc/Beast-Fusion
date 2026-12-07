-- Retired legacy aggregate test: its XP/reward assumptions predate the current
-- Care Den rules and its slot actions require later migrations. Current checks
-- run from care_pet_slots.sql, care_activities.sql, and care_xp_upgrade.sql.
\set ON_ERROR_STOP on
begin;
do $$ begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required'; end if; end $$;
do $test$
declare u uuid:='00000000-0000-0000-0000-00000000003a'; ids uuid[];r jsonb;s jsonb;req uuid;task text;
 i integer;denied boolean;before_power integer;rid uuid;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(u,'care@game.test','{"username":"CareRanger"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 select array_agg(id order by id) into ids from public.cards where owner_id=u;
 s:=public.bf_care_state(); assert(s->>'food')::integer=5;
 r:=public.bf_care_action('select',jsonb_build_object('card_id',ids[1],'request_id',gen_random_uuid()));
 update public.bf_companions set last_tick=now()-interval '200 hours' where card_id=ids[1];
 s:=public.bf_care_state();assert(s->'progress'->>'xp')::integer=100 and(s->'progress'->>'level')::integer=1;
 s:=public.bf_care_state();assert(s->'progress'->>'xp')::integer=100 and(s->>'fusion_cells')::integer=0;
 req:=gen_random_uuid();
 r:=public.bf_care_action('claim_level',jsonb_build_object('level',1,'request_id',req));
 assert(r->'state'->>'fusion_cells')::integer=1 and(r->'state'->'progress'->>'level')::integer=2;
 r:=public.bf_care_action('claim_level',jsonb_build_object('level',1,'request_id',req));
 assert(r->'state'->>'fusion_cells')::integer=1;
 denied:=false;begin perform public.bf_care_action('claim_level',jsonb_build_object('level',1,'request_id',gen_random_uuid()));exception when others then denied:=true;end;assert denied;
 perform public.bf_care_action('feed',jsonb_build_object('request_id',gen_random_uuid()));
  s:=public.bf_care_state();assert(s->>'food')::integer=4 and(s->'progress'->>'xp')::integer=4;
 perform public.bf_care_action('select',jsonb_build_object('card_id',ids[2],'request_id',gen_random_uuid()));
  assert(select xp=4 and level=2 from public.bf_companions where card_id=ids[1]);
 perform public.bf_care_action('select',jsonb_build_object('card_id',ids[1],'request_id',gen_random_uuid()));
  s:=public.bf_care_state();assert(s->'progress'->>'xp')::integer=4;
  perform public.bf_care_action('assign_slot',jsonb_build_object('slot_number',2,'card_id',ids[2],'request_id',gen_random_uuid()));
  perform public.bf_care_action('activate_slot',jsonb_build_object('slot_number',2,'request_id',gen_random_uuid()));
  r:=public.bf_care_action('feed_slot',jsonb_build_object('card_id',ids[1],'quantity',1,'request_id',gen_random_uuid()));
  assert(r->'state'->'active'->>'id'=ids[2]::text);
   assert(select xp=8 and level=2 from public.bf_companions where card_id=ids[1]);
  assert(r->'state'->>'food'='3');
  perform public.bf_care_action('activate_slot',jsonb_build_object('slot_number',1,'request_id',gen_random_uuid()));
 denied:=false;begin perform public.bf_care_action('select',jsonb_build_object('card_id',gen_random_uuid(),'request_id',gen_random_uuid()));exception when others then denied:=true;end;assert denied;
 r:=public.bf_care_action('start_explore',jsonb_build_object('request_id',gen_random_uuid()));
 s:=r->'state';task:=s->'exploration'->>'id';
 assert(s->'exploration'->>'minutes')::integer between 1 and 10;
 assert(s->'exploration'->>'required_taps')::integer=20*(s->'exploration'->>'minutes')::integer;
 denied:=false;begin perform public.bf_care_action('finish_explore',jsonb_build_object('task_id',task,'request_id',gen_random_uuid()));exception when others then denied:=true;end;assert denied;
 denied:=false;begin perform public.bf_care_action('select',jsonb_build_object('card_id',ids[2],'request_id',gen_random_uuid()));exception when others then denied:=true;end;assert denied;
 req:=gen_random_uuid();
 perform public.bf_care_action('tap',jsonb_build_object('task_id',task,'request_id',req));
 r:=public.bf_care_action('tap',jsonb_build_object('task_id',task,'request_id',req));
 assert(r->'state'->'exploration'->>'taps')::integer=1;
 for i in 2..(s->'exploration'->>'required_taps')::integer loop
  perform public.bf_care_action('tap',jsonb_build_object('task_id',task,'request_id',gen_random_uuid()));
 end loop;
 req:=gen_random_uuid();
 r:=public.bf_care_action('finish_explore',jsonb_build_object('task_id',task,'request_id',req));
 assert r->'state'->'exploration'='null'::jsonb and r->'event'->>'kind' in('coins','food','card','xp');
 s:=public.bf_care_action('finish_explore',jsonb_build_object('task_id',task,'request_id',req));
 assert s->'event'=r->'event';
 r:=public.bf_care_action('battle',jsonb_build_object('request_id',gen_random_uuid()));
 assert(r->'event'->>'roll')::integer between 1 and 6;
 denied:=false;begin perform public.bf_care_action('battle',jsonb_build_object('request_id',gen_random_uuid()));exception when others then denied:=true;end;assert denied;
 select power into before_power from public.cards where id=ids[1];
 insert into public.cards(owner_id,name,element,power,category,recipe) values(u,'Cell Fusion','Air',0,'Fusion',jsonb_build_object('parents',jsonb_build_array(ids[1],ids[2])));
 assert(select fusion_cells=0 from public.bf_care_wallets where user_id=u);
 denied:=false;begin insert into public.cards(owner_id,name,element,power,category,recipe) values(u,'No Cell','Earth',10,'Fusion',jsonb_build_object('parents',jsonb_build_array(ids[1],ids[2])));exception when others then denied:=true;end;assert denied;
 assert(select power=before_power from public.cards where id=ids[1]);
 assert not has_table_privilege('authenticated','public.bf_companions','UPDATE');
 assert not has_table_privilege('authenticated','public.bf_care_wallets','UPDATE');
 assert not has_function_privilege('authenticated','public.bf_care_tick()','EXECUTE');
 rid:=public.bf_mini_lobby('create','{"game":"war","capacity":2}');
 perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid));
 perform public.bf_mini_lobby('fill_bots',jsonb_build_object('room_id',rid));
 perform public.bf_mini_lobby('start',jsonb_build_object('room_id',rid));
 perform public.bf_mini_lobby('leave',jsonb_build_object('room_id',rid));
 assert(select forfeited and control_bot from public.bf_mini_seats where room_id=rid and user_id=u);
 perform public.bf_mini_load(rid,u,null);
 assert(select forfeited and control_bot from public.bf_mini_seats where room_id=rid and user_id=u);
 perform public.bf_mini_lobby('create','{"game":"youknow","capacity":2}');
 raise notice 'PASS care: one owned active card, offline threshold cap/manual claim once, saved inactive progression, feed/food, timed or required taps, duplicate events, cooldown/die, cosmetic Power, protected cells and fusion spending, explicit minigame leave unlock.';
end $test$;
create or replace function public.bf_random_int(p_limit integer) returns integer language sql security definer set search_path=public,pg_temp as $$ select 0 $$;
do $$
declare u uuid:='00000000-0000-0000-0000-00000000003a';r jsonb;req uuid;cells integer;
begin
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.bf_credit_coins(u,'care:test:crate','match',500,'{}');
 select fusion_cells into cells from public.bf_care_wallets where user_id=u;
 req:=gen_random_uuid();r:=public.bf_economy_action('buy_crate',jsonb_build_object('crate','wild','request_id',req));
 assert(r->'opening'->>'fusion_cells')::integer=1 and(r->'state'->>'fusion_cells')::integer=cells+1;
 r:=public.bf_economy_action('buy_crate',jsonb_build_object('crate','wild','request_id',req));
 assert(r->'opening'->>'fusion_cells')::integer=1 and(r->'state'->>'fusion_cells')::integer=cells+1;
 assert not has_function_privilege('authenticated','public.bf_economy_action_base(text,jsonb)','EXECUTE');
 raise notice 'PASS crate cells: server-controlled 1/20 branch, stored bonus, exactly-once retry; bypass helper denied.';
end $$;
rollback;
