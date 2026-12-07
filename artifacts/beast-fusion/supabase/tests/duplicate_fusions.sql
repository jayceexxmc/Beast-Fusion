begin;
do $$ begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable database required'; end if; end $$;
update public.bf_economy_rules set crate_cards=3,crate_cost=100;
do $$ begin
 assert has_column_privilege('authenticated','public.cards','fusion_duplicate_confirmed','INSERT');
 assert not has_column_privilege('authenticated','public.cards','copies','UPDATE');
end $$;
insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
select 'Duplicate fixture '||e||' '||r,e,0,r,'Fixture',1
from unnest(array['Air','Water','Earth']) e,unnest(array['common','uncommon','rare','epic','mythical']) r;
create or replace function public.bf_random_int(p_limit integer) returns integer
language sql volatile as $$ select mod(coalesce(nullif(current_setting('bf.dup_roll',true),''),'1')::integer,p_limit); $$;
do $test$
declare u uuid:=gen_random_uuid();v uuid:=gen_random_uuid();ids uuid[];before_cells integer;n integer;
 f uuid;req uuid:=gen_random_uuid();r jsonb;again jsonb;bonus uuid;baseline integer;deck uuid;third uuid;
begin
 insert into auth.users(id,email,raw_user_meta_data) values
 (u,'duplicate-qa@game.test','{"username":"DuplicateQA"}'),(v,'duplicate-other@game.test','{"username":"DuplicateOther"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.bf_care_tick();
 update public.bf_care_wallets set fusion_cells=20 where user_id=u;
 select array_agg(id order by id) into ids from public.cards where owner_id=u;
 -- Last copy cannot be spent, and the entire failed insert/cell debit rolls back.
 begin
  insert into public.cards(owner_id,name,element,power,category,recipe)
   values(u,'Protected fusion','Air',0,'Fusion',jsonb_build_object('parents',to_jsonb(ids[1:2])));
  raise exception 'Last copy spent';
 exception when raise_exception then assert sqlerrm like 'Each fusion ingredient needs a spare copy%'; end;
 assert(select fusion_cells=20 from public.bf_care_wallets where user_id=u);
 assert not exists(select 1 from public.cards where owner_id=u and category='Fusion');
 update public.cards set copies=2 where id=any(ids[1:2]);
 -- Keep a parent active, and keep a saved deck containing duplicates.
 perform public.bf_care_action('select',jsonb_build_object('request_id',gen_random_uuid(),'card_id',ids[1]));
 deck:=(public.save_deck('Duplicate deck',array[ids[1],ids[1]]||ids[2:11])).id;
 insert into public.cards(owner_id,name,element,secondary_element,power,category,recipe)
  values(u,'Spare fusion','Air','Water',0,'Fusion',jsonb_build_object('parents',to_jsonb(ids[1:2]))) returning id into f;
 assert(select bool_and(copies=1) from public.cards where id=any(ids[1:2]));
 assert(select fusion_cells=19 from public.bf_care_wallets where user_id=u);
 assert(select card_id=ids[1] from public.bf_care_active where user_id=u);
 assert exists(select 1 from public.cards where id=f and power=0 and secondary_element='Water');
 begin perform public.start_match('1v1','easy',deck);raise exception 'Invalid saved deck accepted';
 exception when raise_exception then assert sqlerrm like '%too many copies%'; end;
 begin delete from public.cards where id=ids[1];raise exception 'Last card deleted';
 exception when raise_exception then assert sqlerrm like 'Your last copy is protected%'; end;
 -- Two and three ingredients consume exactly one spare each; cell failure consumes nothing.
 update public.cards set copies=2 where id=any(ids[1:2]);
 update public.bf_care_wallets set fusion_cells=0 where user_id=u;
 begin insert into public.cards(owner_id,name,element,power,category,recipe,fusion_duplicate_confirmed)
  values(u,'No cell fusion','Earth',0,'Fusion',jsonb_build_object('parents',to_jsonb(ids[1:2])),true);
  raise exception 'No cell accepted';
 exception when raise_exception then assert sqlerrm like 'One Fusion Cell is required%',sqlerrm; end;
 assert(select bool_and(copies=2) from public.cards where id=any(ids[1:2])),
  (select jsonb_agg(jsonb_build_object('id',id,'copies',copies)) from public.cards where id=any(ids[1:2]))::text;
 update public.bf_care_wallets set fusion_cells=20 where user_id=u;
 select array_agg(id) into ids from (select distinct on(element) id from public.cards where owner_id=u and category='Animal' order by element,id) x;
 update public.cards set copies=2 where id=any(ids);
 insert into public.cards(owner_id,name,element,power,category,recipe)
  values(u,'Three spare fusion','Earth',10,'Fusion',jsonb_build_object('parents',to_jsonb(ids)));
 assert(select bool_and(copies=1) from public.cards where id=any(ids));
 assert(select fusion_cells=19 from public.bf_care_wallets where user_id=u);
 perform public.bf_credit_coins(u,'duplicate:fixture','care',10000,'{}');
 perform set_config('bf.dup_roll','0',true);
 select sum(copies) into baseline from public.cards where owner_id=u;
 r:=public.bf_buy_crates(req,2,'air');
 assert not exists(select 1 from jsonb_array_elements(r->'openings') o where
  jsonb_array_length(o->'cards')<>4 or o->>'bonus_copy_card_id' is null);
 assert(select sum(copies)=baseline+8 from public.cards where owner_id=u);
 assert(select bool_and((x->>'element')='Air') from jsonb_array_elements(r->'openings') o,jsonb_array_elements(o->'cards') x);
 again:=public.bf_buy_crates(req,2,'air');
 assert again->'openings'=r->'openings' and (again->'change'->>'already_applied')::boolean;
 assert(select sum(copies)=baseline+8 from public.cards where owner_id=u);
 -- Bonus, food and Fusion Cells each settle once; bonus threshold exactly 1 in 20.
 assert(select sum((o->>'food')::int)=2 and sum((o->>'fusion_cells')::int)=2 from jsonb_array_elements(r->'openings') o);
 for n in 1..19 loop
  perform set_config('bf.dup_roll',n::text,true);
  r:=public.bf_buy_crates(gen_random_uuid(),1,'wild');
  assert r->'opening'->>'bonus_copy_card_id' is null and jsonb_array_length(r->'opening'->'cards')=3;
 end loop;
 assert(select bool_and((x->>'bonus_copy_chance')::int=5) from jsonb_array_elements(public.bf_economy_state()->'crates') x);
 raise notice 'PASS: spare-only 2/3 ingredient costs, last-copy/deletion protection, atomic cells, active companion, stale decks, 5%% bonus boundary and exact replay.';
end $test$;
rollback;
begin;
insert into auth.users(id,email,raw_user_meta_data) values
 ('c2400000-0000-0000-0000-000000000001','authenticated-fusion@game.test','{"username":"AuthenticatedFusion"}');
select set_config('request.jwt.claim.sub','c2400000-0000-0000-0000-000000000001',true);
select public.bf_care_tick();
update public.bf_care_wallets set fusion_cells=1 where user_id=auth.uid();
update public.cards set copies=2 where id in(select id from public.cards where owner_id=auth.uid() order by id limit 2);
set local role authenticated;
insert into public.cards(owner_id,name,category,element,power,recipe,fusion_duplicate_confirmed)
select auth.uid(),'Authenticated spare fusion','Fusion','Water',0,jsonb_build_object('parents',jsonb_agg(id)),true
from(select id from public.cards where owner_id=auth.uid() and copies=2 order by id limit 2) x;
do $$ begin
 assert(select (public.bf_care_state()->>'fusion_cells')::int=0);
 assert(select bool_and(copies=1) from public.cards where owner_id=auth.uid() and category='Animal');
 assert(select count(*)=1 from public.cards where owner_id=auth.uid() and category='Fusion');
 raise notice 'PASS: the complete real-client fusion payload works under authenticated permissions and consumes only spares.';
end $$;
reset role;
rollback;
