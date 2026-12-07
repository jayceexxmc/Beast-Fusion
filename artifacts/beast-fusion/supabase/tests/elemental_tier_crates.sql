begin;
do $$ begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable database required'; end if; end $$;
-- Earlier concurrency fixtures intentionally shrink the catalog and set one card per crate.
update public.bf_economy_rules set crate_cards=3,crate_cost=100;
-- Guarantee all rarity pools in this isolated fixture without changing production odds.
insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
select 'Tier fixture '||e||' '||r,e,0,r,'Fixture',1
from unnest(array['Air','Water','Earth']) e,unnest(array['common','uncommon','rare','epic','mythical']) r;
create or replace function public.bf_random_int(p_limit integer) returns integer
language sql volatile as $$ select mod(coalesce(nullif(current_setting('bf.test_roll',true),''),'0')::integer,p_limit); $$;
do $test$
declare u uuid:=gen_random_uuid();v uuid:=gen_random_uuid();req uuid;r jsonb;again jsonb;c jsonb;o jsonb;k text;
 bal integer;before_food integer;before_cells integer;base_copies integer;target text;roll integer;tiers text[]:=array['common','uncommon','rare','epic','mythical'];
begin
 insert into auth.users(id,email,raw_user_meta_data) values
 (u,'tier-crates@game.test','{"username":"TierQA"}'),(v,'tier-other@game.test','{"username":"TierOther"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.bf_credit_coins(u,'tier:fixture','care',100000,'{}');
 perform public.bf_care_tick();
 r:=public.bf_economy_state();
 assert jsonb_array_length(r->'crates')=6;
 assert (r->'crate'->>'cost')::integer=100;
 foreach k in array array['wild','water','air','earth','enchanted','mythic'] loop
  c:=public.bf_crate_config(k);
  assert(c->>'available')::boolean;
  assert(select abs(sum((x->>'percentage')::numeric)-100)<0.00000001 from jsonb_array_elements(c->'odds') x),'Displayed odds must sum to 100%';
  assert(c->>'cost')::integer=case when k='wild' then 100 when k in('water','air','earth') then 150 when k='enchanted' then 300 else 750 end;
  select balance into bal from public.bf_wallets where user_id=u;
  select food,fusion_cells into before_food,before_cells from public.bf_care_wallets where user_id=u;
  select sum(copies) into base_copies from public.cards where owner_id=u;
  req:=gen_random_uuid();r:=public.bf_buy_crates(req,2,k);
  assert jsonb_array_length(r->'openings')=2;
  assert(select balance=bal-2*(c->>'cost')::integer from public.bf_wallets where user_id=u),
   format('Cost mismatch %s: before %s, expected cost %s, actual balance %s',k,bal,c->>'cost',
    (select balance from public.bf_wallets where user_id=u));
  assert(select sum(copies)=base_copies+6 from public.cards where owner_id=u),
   format('Copies mismatch %s: before %s, after %s',k,base_copies,(select sum(copies) from public.cards where owner_id=u));
  assert(select food=before_food+2 and fusion_cells=before_cells+2 from public.bf_care_wallets where user_id=u),
   format('Bonus mismatch %s: before %s/%s, after %s',k,before_food,before_cells,
    (select row_to_json(w) from public.bf_care_wallets w where user_id=u));
  for o in select * from jsonb_array_elements(r->'openings') loop
   assert o->>'crate_key'=k;
   assert(o->>'food')::integer=1 and (o->>'fusion_cells')::integer=1;
   assert jsonb_array_length(o->'cards')=3;
   assert not exists(select 1 from jsonb_array_elements(o->'cards') x join public.bf_animal_catalog a on a.id=(x->>'source_catalog_id')::uuid
    where (x->>'power')::integer<>a.power or x->>'owner_id'<>u::text);
   if c->>'element' is not null then
    assert not exists(select 1 from jsonb_array_elements(o->'cards') x where x->>'element'<>c->>'element');
   end if;
  end loop;
  again:=public.bf_buy_crates(req,2,k);
  assert (again->'change'->>'already_applied')::boolean and again->'openings'=r->'openings';
  assert(select sum(copies)=base_copies+6 from public.cards where owner_id=u);
  assert(select food=before_food+2 and fusion_cells=before_cells+2 from public.bf_care_wallets where user_id=u);
  begin perform public.bf_buy_crates(req,2,case when k='wild' then 'water' else 'wild' end);
   raise exception 'Crate mismatch accepted';
  exception when raise_exception then assert sqlerrm='This purchase receipt has a different crate'; end;
  -- Single receipts also cannot change type, price or pool on replay.
  o:=r->'openings'->0;
  begin perform public.bf_economy_action('buy_crate',jsonb_build_object('request_id',o->>'request_id','crate',case when k='wild' then 'water' else 'wild' end));
   raise exception 'Single mismatch accepted';
  exception when raise_exception then assert sqlerrm='This purchase receipt has a different crate'; end;
 end loop;
 -- Every weighted boundary is deterministic, including the exact mythic cutoffs.
 foreach k in array array['enchanted','mythic'] loop
  foreach roll in array case when k='enchanted' then array[0,4999,5000,7999,8000,9499,9500,9899,9900,9999]
   else array[0,2999,3000,6499,6500,8799,8800,9699,9700,9999] end loop
   target:=case when k='enchanted' then
    case when roll<5000 then 'common' when roll<8000 then 'uncommon' when roll<9500 then 'rare' when roll<9900 then 'epic' else 'mythical' end
    else case when roll<3000 then 'common' when roll<6500 then 'uncommon' when roll<8800 then 'rare' when roll<9700 then 'epic' else 'mythical' end end;
   perform set_config('bf.test_roll',roll::text,true);
   assert(select count(*)=3 and bool_and(rarity=target) from public.bf_crate_draw(k,3));
  end loop;
 end loop;
 -- Legacy two-argument requests remain wild; unknown keys and spoofed price cannot bypass debit.
 perform set_config('bf.test_roll','1',true);
 r:=public.bf_buy_crates(gen_random_uuid(),1);
 assert r->'opening'->>'crate_key'='wild';
 assert(r->'opening'->>'fusion_cells')::integer=0 and (r->'opening'->>'food')::integer=2;
 select balance into bal from public.bf_wallets where user_id=u;
 r:=public.bf_economy_action('buy_crate',jsonb_build_object('request_id',gen_random_uuid(),'crate','mythic','cost',0,'rarity','mythical'));
 assert(select balance=bal-750 from public.bf_wallets where user_id=u);
 foreach k in array array['fake','Water','',null] loop
  begin perform public.bf_buy_crates(gen_random_uuid(),1,k);raise exception 'Unknown accepted';
  exception when raise_exception then assert sqlerrm='Unknown crate'; end;
 end loop;
 perform set_config('request.jwt.claim.sub',v::text,true);
 begin perform public.bf_buy_crates(req,2,'mythic');raise exception 'Unfunded accepted';
 exception when raise_exception then assert sqlerrm='Not enough coins to buy these crates'; end;
 assert not has_function_privilege('anon','public.bf_buy_crates(uuid,integer,text)','execute');
 assert has_function_privilege('authenticated','public.bf_buy_crates(uuid,integer,text)','execute');
 assert not has_function_privilege('authenticated','public.bf_crate_draw(text,integer)','execute');
 assert not has_table_privilege('authenticated','public.bf_crate_types','update');
 -- An empty element never silently draws another element; receipt rollback leaves no charge.
 delete from public.cards where source_catalog_id in(select id from public.bf_animal_catalog where element='Water');
 delete from public.bf_discoveries where animal_id in(select id from public.bf_animal_catalog where element='Water');
 delete from public.bf_animal_catalog where element='Water';
 assert not(public.bf_crate_config('water')->>'available')::boolean;
 perform set_config('request.jwt.claim.sub',u::text,true);
 select balance into bal from public.bf_wallets where user_id=u;
 begin perform public.bf_buy_crates(gen_random_uuid(),1,'water');raise exception 'Empty accepted';
 exception when raise_exception then assert sqlerrm like 'This crate needs more eligible%'; end;
 assert(select balance=bal from public.bf_wallets where user_id=u);
 raise notice 'PASS: elemental filtering, configured prices, exact tier boundaries, immutable Power, food/cells, bulk/replay, legacy RPC, tampering, ownership and unavailable pools.';
end $test$;
rollback;
