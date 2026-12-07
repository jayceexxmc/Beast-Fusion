\set ON_ERROR_STOP on
begin;
do $$ begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable database required'; end if; end $$;
do $test$
declare u uuid:=gen_random_uuid();v uuid:=gen_random_uuid();req uuid:=gen_random_uuid();failed_req uuid:=gen_random_uuid();
 result jsonb;retry jsonb;rules public.bf_economy_rules;baseline integer;food_total integer;cell_total integer;
 count_cards integer;quantity integer;backup text;expected_child uuid;i integer;
begin
 insert into auth.users(id,email,raw_user_meta_data) values
 (u,'bulk-crates@game.test','{"username":"BulkCrateRanger"}'),(v,'bulk-other@game.test','{"username":"OtherBulkRanger"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 select * into rules from public.bf_economy_rules;
 perform public.bf_credit_coins(u,'bulk-fixture','care',10000,'{}');
 perform public.bf_care_tick();
 select sum(copies) into baseline from public.cards where owner_id=u;
 result:=public.bf_buy_crates(req,3);
 assert jsonb_array_length(result->'openings')=3;
 assert not(result->'change'->>'already_applied')::boolean;
 assert(result->'change'->>'amount')::integer=-3*rules.crate_cost;
 assert(select balance=10000-3*rules.crate_cost from public.bf_wallets where user_id=u);
 assert(select sum(copies)=baseline+3*rules.crate_cards from public.cards where owner_id=u);
 select sum((o->>'food')::integer),sum((o->>'fusion_cells')::integer) into food_total,cell_total from jsonb_array_elements(result->'openings') o;
 assert food_total between 3 and 30 and cell_total between 0 and 3;
 assert(select w.food=5+food_total and fusion_cells=cell_total from public.bf_care_wallets w where user_id=u);
 assert not exists(select 1 from jsonb_array_elements(result->'openings') o where
  (o->>'food')::integer not between 1 and 10 or jsonb_array_length(o->'cards')<>rules.crate_cards);
 retry:=public.bf_buy_crates(req,3);
 assert(retry->'change'->>'already_applied')::boolean;
 assert retry->'openings'=result->'openings';
 assert(select sum(copies)=baseline+3*rules.crate_cards from public.cards where owner_id=u);
 assert(select balance=10000-3*rules.crate_cost from public.bf_wallets where user_id=u);
 assert(select w.food=5+food_total and fusion_cells=cell_total from public.bf_care_wallets w where user_id=u);
 begin perform public.bf_buy_crates(req,2);raise exception 'Quantity mismatch accepted';
 exception when raise_exception then assert sqlerrm='This purchase receipt has a different quantity'; end;
 foreach quantity in array array[0,11,null] loop
  begin perform public.bf_buy_crates(gen_random_uuid(),quantity);raise exception 'Invalid quantity accepted';
  exception when raise_exception then assert sqlerrm='Choose 1 to 10 crates'; end;
 end loop;
 -- Trigger rejects the second crate; the first charge and ALL bonuses must roll back.
 expected_child:=md5('beast-fusion-crate-batch:'||u||':'||failed_req||':2')::uuid;
 execute format($f$create function public.bf_test_bulk_fail() returns trigger language plpgsql as
  $body$begin if new.request_id=%L::uuid then raise exception 'Forced batch failure'; end if; return new; end$body$$f$,expected_child);
 execute 'create trigger bf_test_bulk_fail before insert on public.bf_crate_openings for each row execute function public.bf_test_bulk_fail()';
 begin perform public.bf_buy_crates(failed_req,3);raise exception 'Mid-batch failure accepted';
 exception when raise_exception then assert sqlerrm='Forced batch failure'; end;
 assert not exists(select 1 from public.bf_crate_batches where user_id=u and request_id=failed_req);
 assert(select sum(copies)=baseline+3*rules.crate_cards from public.cards where owner_id=u);
 assert(select balance=10000-3*rules.crate_cost from public.bf_wallets where user_id=u);
 assert(select w.food=5+food_total and fusion_cells=cell_total from public.bf_care_wallets w where user_id=u);
 execute 'drop trigger bf_test_bulk_fail on public.bf_crate_openings';
 execute 'drop function public.bf_test_bulk_fail()';
 -- Force a cell drop in the disposable DB to test bonus aggregation/replay deterministically.
 backup:=pg_get_functiondef('public.bf_random_int(integer)'::regprocedure);
 execute 'create or replace function public.bf_random_int(p_limit integer) returns integer language sql security definer set search_path=public,pg_temp as ''select 0''';
 result:=public.bf_buy_crates(gen_random_uuid(),10);
 assert jsonb_array_length(result->'openings')=10;
 assert not exists(select 1 from jsonb_array_elements(result->'openings') o where (o->>'fusion_cells')::integer<>1 or (o->>'food')::integer<>1);
 assert(select fusion_cells=cell_total+10 and w.food=5+food_total+10 from public.bf_care_wallets w where user_id=u);
 execute backup;
 -- Same request UUID for a different account never recovers someone else's animals.
 perform set_config('request.jwt.claim.sub',v::text,true);
 begin perform public.bf_buy_crates(req,3);raise exception 'Unfunded purchase accepted';
 exception when raise_exception then assert sqlerrm='Not enough coins to buy these crates'; end;
 assert not exists(select 1 from public.bf_crate_batches where user_id=v);
 perform public.bf_credit_coins(v,'bulk-fixture','care',10000,'{}');
 retry:=public.bf_buy_crates(req,3);
 assert not(retry->'change'->>'already_applied')::boolean;
 assert(select count(*)=3 from public.bf_crate_openings where user_id=v);
 assert not exists(select 1 from jsonb_array_elements(retry->'openings') o,jsonb_array_elements(o->'cards') c where c->>'owner_id'<>v::text);
 assert not has_function_privilege('anon','public.bf_buy_crates(uuid,integer)','execute');
 assert has_function_privilege('authenticated','public.bf_buy_crates(uuid,integer)','execute');
 assert not has_table_privilege('authenticated','public.bf_crate_batches','insert');
 assert not has_table_privilege('authenticated','public.bf_crate_batches','select');
 raise notice 'PASS: atomic bulk purchases, exact card copies/food/cells/cost, replay, mid-batch rollback, quantities, insufficient coins and owner isolation.';
end $test$;
rollback;
