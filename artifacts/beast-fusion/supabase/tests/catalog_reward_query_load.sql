-- Run after migration 779, inside a rollback-only transaction.
-- Reference the old eligibility expression, not a dependency on the replaced view.
create temp view bf_old_reward_pool as
select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,a.scientific_name,a.source_url
from public.bf_active_animal_catalog a
where not coalesce((select d.exclusive from public.bf_shared_defaults d where d.identity='animal:'||a.id::text),false)
  and (not(select p.art_only from public.bf_catalog_presentation p where p.singleton)
    or exists(select 1 from public.bf_shared_defaults d where d.identity='animal:'||a.id::text and nullif(trim(d.image_path),'') is not null))
  and not exists(
    select 1 from public.cards c join public.bf_card_grades g on g.card_id=c.id and g.owner_id=c.owner_id
    where c.owner_id=coalesce(auth.uid(),nullif(current_setting('bf.reward_user_id',true),'')::uuid)
      and c.source_catalog_id=a.id
  )
union all
select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,a.scientific_name,a.source_url
from public.bf_animal_catalog a
join public.bf_custom_public_card_details custom on custom.catalog_id=a.id
join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
where not coalesce(d.retired,false) and not coalesce(d.exclusive,false)
  and (not(select p.art_only from public.bf_catalog_presentation p where p.singleton)
    or nullif(trim(d.image_path),'') is not null)
  and not coalesce((select p.exclude_public_custom_cards from public.bf_custom_reward_preferences p
    where p.user_id=coalesce(auth.uid(),nullif(current_setting('bf.reward_user_id',true),'')::uuid)),false)
  and not exists(
    select 1 from public.cards c join public.bf_card_grades g on g.card_id=c.id and g.owner_id=c.owner_id
    where c.owner_id=coalesce(auth.uid(),nullif(current_setting('bf.reward_user_id',true),'')::uuid)
      and c.source_catalog_id=a.id
  );

do $$
declare definition text;
begin
  definition:=pg_get_functiondef('public.bf_random_reward_animal_pool(uuid)'::regprocedure);
  definition:=replace(definition,'FUNCTION public.bf_random_reward_animal_pool(','FUNCTION pg_temp.bf_old_random_pool(');
  definition:=replace(definition,'public.bf_crate_animal_pool pool','pg_temp.bf_old_reward_pool pool');
  execute definition;
  definition:=pg_get_functiondef('public.bf_crate_candidates(uuid,text,boolean)'::regprocedure);
  definition:=replace(definition,'FUNCTION public.bf_crate_candidates(','FUNCTION pg_temp.bf_old_candidates(');
  definition:=replace(definition,'public.bf_random_reward_animal_pool(','pg_temp.bf_old_random_pool(');
  execute definition;
  definition:=pg_get_functiondef('public.bf_admin_catalog_filtered_sorted(text,text,integer,boolean,text,text,text)'::regprocedure);
  definition:=replace(definition,'FUNCTION public.bf_admin_catalog_filtered_sorted(','FUNCTION pg_temp.bf_old_admin_catalog(');
  definition:=replace(definition,'filtered as materialized(','filtered as not materialized(');
  execute definition;
end $$;

-- Exercise the real saved-inventory path and its retry at the player's timeout.
-- Every fixture, reward, discovery effect and receipt is rolled back by the caller.
do $$
declare v_user uuid:='77900000-0000-4000-8000-000000000079';
begin
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.reward_user_id','',true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'catalog-load-fixture@game.test','{"username":"Catalog Load QA"}');
  perform public.initialize_profile();
  insert into public.bf_crate_inventory(user_id,crate_key,quantity)
    values(v_user,'wild',2)
    on conflict(user_id,crate_key) do update set quantity=2;
end $$;

set local role authenticated;
set local statement_timeout='8s';
do $$
declare
  v_request uuid:=gen_random_uuid();
  v_first jsonb;
  v_retry jsonb;
  v_copies integer;
begin
  v_first:=public.bf_open_crate_inventory_item(v_request,'wild',false);
  assert jsonb_array_length(v_first#>'{opening,cards}')>0,'Pack returned no saved card rewards';
  select sum(copies)::integer into v_copies from public.cards where owner_id=auth.uid();
  v_retry:=public.bf_open_crate_inventory_item(v_request,'wild',false);
  assert v_retry#>>'{opening,id}'=v_first#>>'{opening,id}','Retry changed the saved opening';
  assert v_retry#>'{opening,cards}'=v_first#>'{opening,cards}','Retry rerolled rewards';
  assert (v_retry#>>'{change,already_applied}')::boolean,'Retry was not identified';
  assert v_copies=(select sum(copies)::integer from public.cards where owner_id=auth.uid()),
    'Retry awarded duplicate copies';
end $$;
reset role;
set local statement_timeout='60s';
do $$
begin
  assert (select quantity from public.bf_crate_inventory
    where user_id='77900000-0000-4000-8000-000000000079' and crate_key='wild')=1,
    'Retry consumed more than one pack';
end $$;

do $$
declare
  v_user uuid;
  v_mode boolean;
  v_key text;
  v_duplicate boolean;
  v_difference integer;
  v_checked integer:=0;
begin
  foreach v_mode in array array[true,false] loop
    update public.bf_catalog_presentation set art_only=v_mode where singleton;
    for v_user in
      select null::uuid
      union
      select id from (
        select owner_id id from public.cards group by owner_id order by count(*) desc limit 1
      ) owners
      union
      select user_id from public.bf_custom_reward_preferences where exclude_public_custom_cards limit 3
    loop
      perform set_config('request.jwt.claim.sub',coalesce(v_user::text,''),true);
      perform set_config('bf.reward_user_id','',true);
      select count(*) into v_difference from (
        (select * from public.bf_crate_animal_pool except all select * from pg_temp.bf_old_reward_pool)
        union all
        (select * from pg_temp.bf_old_reward_pool except all select * from public.bf_crate_animal_pool)
      ) differences;
      assert v_difference=0,'Reward-pool rows changed';
      foreach v_key in array array['wild','mythic','air'] loop
        foreach v_duplicate in array array[true,false] loop
          select count(*) into v_difference from (
            (select * from public.bf_crate_candidates(v_user,v_key,v_duplicate)
              except all select * from pg_temp.bf_old_candidates(v_user,v_key,v_duplicate))
            union all
            (select * from pg_temp.bf_old_candidates(v_user,v_key,v_duplicate)
              except all select * from public.bf_crate_candidates(v_user,v_key,v_duplicate))
          ) differences;
          assert v_difference=0,'Pack candidates or weights changed';
          select count(*) into v_difference from (
            (select catalog_id,card_id,rarity,weight
              from public.bf_crate_candidate_pool(v_user,v_key) where duplicate=v_duplicate
              except all select * from public.bf_crate_candidates(v_user,v_key,v_duplicate))
            union all
            (select * from public.bf_crate_candidates(v_user,v_key,v_duplicate)
              except all select catalog_id,card_id,rarity,weight
              from public.bf_crate_candidate_pool(v_user,v_key) where duplicate=v_duplicate)
          ) differences;
          assert v_difference=0,'Combined candidate pool changed eligibility or weights';
          v_checked:=v_checked+1;
        end loop;
      end loop;
      -- Background reward delivery uses the fallback identity without an Auth subject.
      perform set_config('request.jwt.claim.sub','',true);
      perform set_config('bf.reward_user_id',coalesce(v_user::text,''),true);
      assert not exists(
        (select * from public.bf_crate_animal_pool except all select * from pg_temp.bf_old_reward_pool)
        union all
        (select * from pg_temp.bf_old_reward_pool except all select * from public.bf_crate_animal_pool)
      ),'Background reward identity changed';
    end loop;
  end loop;
  raise notice 'Verified % complete candidate/weight comparisons plus Auth and background pool equivalence',v_checked;
end $$;

do $$
declare
  v_admin uuid;
  v_sort text;
  v_kind text;
begin
  select user_id into v_admin from public.bf_admin_users limit 1;
  assert v_admin is not null,'An admin is required for catalog RPC regression checks';
  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  foreach v_sort in array array['name','newest','newest_art'] loop
    assert public.bf_admin_catalog_filtered_sorted('animal','',0,false,null,null,v_sort)
      =pg_temp.bf_old_admin_catalog('animal','',0,false,null,null,v_sort),
      'Catalog sort order, totals or entries changed';
  end loop;
  assert public.bf_admin_catalog_filtered_sorted('animal','a',2,false,'Air','rare','name')
    =pg_temp.bf_old_admin_catalog('animal','a',2,false,'Air','rare','name'),
    'Filtered catalog pages changed';
  assert public.bf_admin_catalog_filtered_sorted('animal','',0,true,null,null,'name')
    =pg_temp.bf_old_admin_catalog('animal','',0,true,null,null,'name'),
    'Removed catalog entries changed';
  foreach v_kind in array array['fusion','starter'] loop
    assert public.bf_admin_catalog_filtered_sorted(v_kind,'',0,false,null,null,'name')
      =pg_temp.bf_old_admin_catalog(v_kind,'',0,false,null,null,'name'),
      'Other catalog entries changed';
  end loop;
  perform set_config('request.jwt.claim.sub','',true);
  begin
    perform public.bf_admin_catalog_filtered_sorted('animal','',0,false,null,null,'name');
    raise exception 'Anonymous catalog access was allowed';
  exception when raise_exception then
    if sqlerrm<>'Administrator access required' then raise; end if;
  end;
end $$;
