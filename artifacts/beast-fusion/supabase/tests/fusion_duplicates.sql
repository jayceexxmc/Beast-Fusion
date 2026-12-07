begin;
insert into auth.users(id,email) values
 ('f1111111-1111-4111-8111-111111111111','fusion-a@example.test'),
 ('f2222222-2222-4222-8222-222222222222','fusion-b@example.test');
do $$
declare a uuid:='f1111111-1111-4111-8111-111111111111';
 b uuid:='f2222222-2222-4222-8222-222222222222';
 parents uuid[]; other_parents uuid[]; key text; result jsonb; denied boolean:=false; before_cells integer;
begin
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.initialize_profile();
 insert into public.bf_care_wallets(user_id,fusion_cells) values(a,3);
 perform set_config('request.jwt.claim.sub',b::text,true);
 perform public.initialize_profile();
 insert into public.bf_care_wallets(user_id,fusion_cells) values(b,3);
 select array_agg(id order by discovery_identity) into parents from
   (select id,discovery_identity from cards where owner_id=a order by discovery_identity limit 2) x;
 select array_agg(id order by discovery_identity) into other_parents from cards
   where owner_id=b and discovery_identity in(select discovery_identity from cards where id=any(parents));
 key:=public.bf_recipe_identity(jsonb_build_object('parents',to_jsonb(parents)));
 -- Isolated transaction only: make this deterministic despite older test discoveries.
 delete from bf_discoveries where kind='fusion' and identity=key;
 perform set_config('request.jwt.claim.sub',a::text,true);
 result:=public.bf_fusion_recipe_check(parents);
 assert not(result->>'exists')::boolean;
 assert(select fusion_cells=3 from bf_care_wallets where user_id=a);
 insert into cards(owner_id,name,category,element,power,recipe)
 values(a,'First recipe','Fusion','Air',0,jsonb_build_object('parents',to_jsonb(parents)));
 assert(select fusion_cells=2 from bf_care_wallets where user_id=a);
 result:=public.bf_fusion_recipe_check(array[parents[2],parents[1]]);
 assert(result->>'exists')::boolean and result->>'name'='First recipe';
 assert(select fusion_cells=2 from bf_care_wallets where user_id=a); -- check/cancel costs nothing
 begin
  insert into cards(owner_id,name,category,element,power,recipe)
  values(a,'Unconfirmed duplicate','Fusion','Earth',10,jsonb_build_object('parents',to_jsonb(parents)));
 exception when others then
  if sqlerrm not like 'FUSION_ALREADY_CREATED:%' then raise; end if; denied:=true;
 end;
 assert denied;
 assert(select fusion_cells=2 from bf_care_wallets where user_id=a);
 assert not exists(select 1 from cards where owner_id=a and name='Unconfirmed duplicate');
 perform set_config('request.jwt.claim.sub',b::text,true);
 result:=public.bf_fusion_recipe_check(other_parents);
 assert(result->>'exists')::boolean; -- global species recipe, not owned card UUIDs
 denied:=false;
 begin perform public.bf_fusion_recipe_check(parents);
 exception when others then denied:=true; end;
 assert denied;
 insert into cards(owner_id,name,category,element,power,recipe,fusion_duplicate_confirmed)
 values(b,'My own version','Fusion','Water',10,jsonb_build_object('parents',to_jsonb(other_parents)),true);
 assert(select fusion_cells=2 from bf_care_wallets where user_id=b);
 assert(select founder_id=a from bf_discoveries where kind='fusion' and identity=key);
 assert(select power=10 from cards where owner_id=b and name='My own version');
 assert not has_function_privilege('anon','public.bf_fusion_recipe_check(uuid[])','execute');
 assert not has_function_privilege('authenticated','public.bf_guard_duplicate_fusion()','execute');
 raise notice 'PASS: global/reordered recipes warn, lookup/cancel/rejection cost zero cells, explicit confirmation costs one, ownership and founder/Power preserved';
end $$;
rollback;
