begin;
set local lock_timeout='3s';
set local statement_timeout='8s';
-- Narrow the real eligible pool for this transaction only, forcing the previously
-- failing catalog-name branch. No artwork, catalog or discovery changes persist.
do $fixture$
declare uid uuid:=gen_random_uuid();animal public.bf_animal_catalog;definition text;
begin
 insert into auth.users(id,email,raw_user_meta_data)
  values(uid,uid::text||'@example.test',jsonb_build_object('username','LongCrate'||left(uid::text,8)));
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform public.initialize_profile();
 select * into animal from public.bf_crate_animal_pool where length(trim(name))>40 order by id limit 1;
 if not found then raise exception 'Supply an eligible long catalog label for this regression';end if;
 delete from public.cards where owner_id=uid and source_catalog_id=animal.id;
 perform set_config('bf.test_long_label',animal.name,true);
 perform set_config('bf.test_long_catalog',animal.id::text,true);
 perform set_config('bf.test_long_species',coalesce(animal.species,''),true);
 definition:=rtrim(pg_get_viewdef('public.bf_crate_animal_pool'::regclass,true),chr(10)||chr(13)||chr(9)||' ;');
 execute format('create or replace view public.bf_crate_animal_pool as select pool.* from (%s) pool where pool.id=%L::uuid',definition,animal.id);
 update public.bf_crate_types set card_count=1,guaranteed_new_cards=1,
  guaranteed_duplicate_cards=0,bonus_copy_chance=0,
  rarity_weights=array(select case when x=animal.rarity then 10000 else 0 end
   from unnest(array['common','uncommon','rare','epic','mythical','legendary']) r(x))
  where key='wild';
 insert into public.bf_crate_inventory(user_id,crate_key,quantity) values(uid,'wild',1);
end $fixture$;
set local role authenticated;
do $test$
declare result jsonb;card jsonb;request uuid:=gen_random_uuid();
begin
 result:=public.bf_open_crate_inventory(request,1,'wild');
 card:=result#>'{openings,0,cards,0}';
 if card->>'name' is distinct from left(current_setting('bf.test_long_label'),40)
  or card->>'source_catalog_id' is distinct from current_setting('bf.test_long_catalog')
  or coalesce(card->>'species','') is distinct from current_setting('bf.test_long_species')
  then raise exception 'Long labels must fit without losing catalog identity or species';end if;
 if (result#>>'{change,amount}')::integer is distinct from 0
  or (result->'openings'->0->>'cost')::integer is distinct from 0
  then raise exception 'Opening a stored crate must not charge coins';end if;
end $test$;
rollback;
select 'PASS: authenticated opening with a forced long animal name; valid card label, original catalog identity/species, no second charge; all fixture changes rolled back.' as result;
