begin;
update public.bf_catalog_presentation set art_only=false;
insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
select 'Crate fixture '||e||' '||r||' '||i,e,0,r,'Fixture',1
from unnest(array['Air','Water','Earth']) e,
 unnest(array['common','uncommon','rare','epic','mythical']) r,generate_series(1,10) i;
create or replace function public.bf_random_int(p_limit integer) returns integer
language sql volatile as $$select mod(coalesce(nullif(current_setting('bf.crate_roll',true),''),'99')::integer,p_limit)$$;
do $test$
declare u uuid:=gen_random_uuid();r jsonb;r2 jsonb;req uuid;ids uuid[];seen uuid[];key text;
 n integer;before_n integer;before_copies integer;before_balance integer;roll integer;card jsonb;expected integer;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(u,'fusion-crate@qa.test','{"username":"FusionCrateQA"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();perform public.bf_care_tick();
 perform public.bf_credit_coins(u,'fusion-crate-test','admin',100000,'{}');
 select count(*),sum(copies) into before_n,before_copies from public.cards where owner_id=u;
 select w.balance into before_balance from public.bf_wallets w where user_id=u;
 assert(public.bf_crate_config('fusion')->>'cost')::int=100;
 assert(public.bf_crate_config('fusion')->>'card_count')::int=5;
 foreach key in array array['water','air','earth'] loop assert(public.bf_crate_config(key)->>'cost')::int=100;end loop;
 req:=gen_random_uuid();r:=public.bf_economy_action('buy_crate',jsonb_build_object('crate','fusion','request_id',req));
 assert jsonb_array_length(r->'opening'->'cards')=5;
 assert(select count(*)=before_n and sum(copies)=before_copies+5 from public.cards where owner_id=u);
 assert(select w.balance=before_balance-100 from public.bf_wallets w where user_id=u);
 assert(select bonus_copy_card_id is null from public.bf_crate_openings where id=(r->'opening'->>'id')::uuid);
 r2:=public.bf_economy_action('buy_crate',jsonb_build_object('crate','fusion','request_id',req));
 assert(r2->'change'->>'already_applied')::boolean;
 assert r2->'opening'=r->'opening';
 assert(select sum(copies)=before_copies+5 from public.cards where owner_id=u);
 before_copies:=before_copies+5;req:=gen_random_uuid();
 r:=public.bf_buy_crates(req,3,'fusion');
 assert jsonb_array_length(r->'openings')=3;
 assert(select sum(copies)=before_copies+15 from public.cards where owner_id=u);
 perform public.bf_buy_crates(req,3,'fusion');
 assert(select sum(copies)=before_copies+15 from public.cards where owner_id=u);
 -- Deterministic percentage boundaries; first slot always unowned.
 foreach key in array array['wild','water','air','earth','enchanted','mythic'] loop
  expected:=case key when 'enchanted' then 20 when 'mythic' then 10 else 30 end;
  assert(public.bf_crate_config(key)->>'duplicate_chance')::int=expected;
  for roll in select unnest(array[expected-1,expected]) loop
   perform set_config('bf.crate_roll',roll::text,true);
   select coalesce(array_agg(source_catalog_id) filter(where source_catalog_id is not null),'{}') into seen from public.cards where owner_id=u;
   r:=public.bf_economy_action('buy_crate',jsonb_build_object('crate',key,'request_id',gen_random_uuid()));
   assert not ((r->'opening'->'cards'->0->>'source_catalog_id')::uuid=any(seen));
   ids:=array[(r->'opening'->'cards'->0->>'source_catalog_id')::uuid];
   for n in 1..2 loop
    card:=r->'opening'->'cards'->n;
    if roll<expected then
     assert (card->>'source_catalog_id')::uuid=any(seen||ids);
    else
     assert not ((card->>'source_catalog_id')::uuid=any(seen||ids));
    end if;
    ids:=ids||array[(card->>'source_catalog_id')::uuid];
    if key in('water','air','earth') then assert lower(card->>'element')=key;end if;
   end loop;
  end loop;
 end loop;
 -- Full collection: no misleading guaranteed-new offer. Fusion duplicates remain.
 insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed)
 select u,a.name,a.element,0,'Animal',a.rarity,a.id,a.species,a.art_seed from public.bf_crate_animal_pool a
 where not exists(select 1 from public.cards c where c.owner_id=u and c.source_catalog_id=a.id);
 assert not (public.bf_crate_config('wild')->>'available')::boolean;
 assert(public.bf_crate_config('fusion')->>'available')::boolean;
 select w.balance into before_balance from public.bf_wallets w where user_id=u;
 begin
  perform public.bf_economy_action('buy_crate',jsonb_build_object('crate','wild','request_id',gen_random_uuid()));
  raise exception 'Exhausted new pool purchased';
 exception when raise_exception then assert sqlerrm like 'No unowned eligible%';end;
 assert(select w.balance=before_balance from public.bf_wallets w where user_id=u);
 -- Single remaining unowned card: remaining new rolls become legal duplicates.
 perform set_config('request.jwt.claim.sub','',true);
 delete from public.cards where id=(select id from public.cards where owner_id=u and source_catalog_id is not null limit 1);
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('bf.crate_roll','99',true);
 r:=public.bf_economy_action('buy_crate',jsonb_build_object('crate','wild','request_id',gen_random_uuid()));
 assert jsonb_array_length(r->'opening'->'cards')=3;
 assert not(public.bf_crate_config('wild')->>'available')::boolean;
 update public.cards set copies=99 where owner_id=u;
 assert not(public.bf_crate_config('fusion')->>'available')::boolean;
 assert not has_function_privilege('authenticated','public.bf_grant_crate_cards(uuid,text)','EXECUTE');
 assert not has_function_privilege('authenticated','public.bf_crate_candidates(uuid,text,boolean)','EXECUTE');
 raise notice 'PASS: Fusion Crate price/five owned copies/bulk/retries, all elemental prices, six crates percentage boundaries, guaranteed-new exhaustion and fallback, caps and private grants.';
end $test$;
rollback;
