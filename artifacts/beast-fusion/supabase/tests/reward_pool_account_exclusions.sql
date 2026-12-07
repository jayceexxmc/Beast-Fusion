-- Run inside an outer rollback-only transaction, after migration 780.
create or replace function pg_temp.bf_old_account_reward_pool(p_user uuid)
returns setof public.bf_crate_animal_pool language sql stable security definer
set search_path=public,pg_temp as $$
  select pool.* from public.bf_crate_animal_pool pool
  where (
    p_user is null or not exists(
      select 1 from public.bf_custom_reward_preferences preference
      join public.bf_custom_public_card_details custom on custom.catalog_id=pool.id
      where preference.user_id=p_user and preference.exclude_public_custom_cards
    )
  ) and (
    p_user is null or not exists(
      select 1 from public.cards c join public.bf_card_grades g
        on g.card_id=c.id and g.owner_id=c.owner_id
      where c.owner_id=p_user and c.source_catalog_id=pool.id
    )
  )
$$;

do $$
declare
  definition text:=pg_get_functiondef('public.bf_crate_config_before_ranked(text)'::regprocedure);
  new_query text:=$new$with all_candidates as materialized (
    select * from public.bf_crate_candidate_pool(auth.uid(),p_key)
  ), new_candidates as materialized (
    select rarity,weight from all_candidates where not duplicate
  ), duplicate_candidates as materialized (
    select a.rarity,a.weight,c.copies from all_candidates a
    join public.cards c on c.id=a.card_id where a.duplicate
  )$new$;
  old_query text:=$old$with new_candidates as materialized (
    select rarity,weight
    from public.bf_crate_candidates(auth.uid(),p_key,false)
  ), duplicate_candidates as materialized (
    select a.rarity,a.weight,c.copies
    from public.bf_crate_candidates(auth.uid(),p_key,true) a
    join public.cards c on c.id=a.card_id
  )$old$;
begin
  definition:=replace(definition,'FUNCTION public.bf_crate_config_before_ranked(',
    'FUNCTION pg_temp.bf_old_account_offer(');
  execute replace(definition,new_query,old_query);
end $$;

do $$
declare
  v_subject uuid;
  v_recipient uuid;
  v_mode boolean;
  v_difference integer;
  v_key text;
  v_chance integer;
begin
  foreach v_mode in array array[true,false] loop
    update public.bf_catalog_presentation set art_only=v_mode where singleton;
    for v_subject in
      select null::uuid
      union select owner_id from public.bf_card_grades
      union select user_id from public.bf_custom_reward_preferences where exclude_public_custom_cards
      union select owner_id from (
        select owner_id from public.cards group by owner_id order by count(*) desc limit 1
      ) largest
    loop
      perform set_config('request.jwt.claim.sub',coalesce(v_subject::text,''),true);
      perform set_config('bf.reward_user_id','',true);
      foreach v_recipient in array array[null::uuid,v_subject] loop
        select count(*) into v_difference from (
          (select * from public.bf_random_reward_animal_pool(v_recipient)
            except all select * from pg_temp.bf_old_account_reward_pool(v_recipient))
          union all
          (select * from pg_temp.bf_old_account_reward_pool(v_recipient)
            except all select * from public.bf_random_reward_animal_pool(v_recipient))
        ) differences;
        assert v_difference=0,'Account reward eligibility changed';
      end loop;
    end loop;
  end loop;
  perform set_config('request.jwt.claim.sub',(
    select owner_id::text from public.cards group by owner_id order by count(*) desc limit 1
  ),true);
  foreach v_key in array array['wild','air','mythic','cosmetic','variant_pack'] loop
    assert public.bf_crate_config_before_ranked(v_key)=pg_temp.bf_old_account_offer(v_key),
      'Pack offer counts, eligibility or odds changed';
    select case when key in ('cosmetic','variant_pack') then 0 else bonus_copy_chance end
      into v_chance from public.bf_crate_types where key=v_key;
    assert v_chance=(public.bf_crate_config(v_key)->>'bonus_copy_chance')::integer,
      'Static bonus-copy chance differs from the canonical offer';
  end loop;
end $$;

-- Clone only public catalog-card facts, not private art or personal data.
-- Suppress only staging XP/finish rolls; leave database triggers and guards active.
do $$
declare
  v_user uuid:='78000000-0000-4000-8000-000000000080';
  v_source uuid;
  v_count integer;
begin
  select owner_id into v_source from public.cards
    where source_catalog_id is not null and category='Animal'
    group by owner_id order by count(*) desc limit 1;
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.reward_user_id','',true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  update public.bf_catalog_presentation set art_only=true where singleton;
  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'pack-large-collection@game.test','{"username":"Large Pack QA"}');
  perform public.initialize_profile();
  perform set_config('bf.card_xp_suppressed','true',true);
  insert into public.cards(
    owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,
    copies,is_golden,is_monochrome,discovery_identity,image_path
  )
  select v_user,c.name,c.element,c.power,c.category,c.rarity,c.source_catalog_id,
    c.species,c.art_seed,c.copies,c.is_golden,c.is_monochrome,c.discovery_identity,
    case when c.image_path like 'shared:custom-cards/%' then c.image_path end
  from public.cards c where c.owner_id=v_source and c.category='Animal'
    and c.source_catalog_id is not null and c.standalone_variant_id is null;
  get diagnostics v_count=row_count;
  perform set_config('bf.card_xp_suppressed','',true);
  assert v_count>=1000,'Large-collection regression requires at least 1000 owned catalog cards';
  insert into public.bf_crate_inventory(user_id,crate_key,quantity)
    values(v_user,'wild',3),(v_user,'air',2)
    on conflict(user_id,crate_key) do update set quantity=excluded.quantity;
end $$;

create or replace function pg_temp.assert_large_collection_pack(p_key text)
returns integer language plpgsql as $$
declare
  v_request uuid:=gen_random_uuid();
  v_first jsonb;
  v_retry jsonb;
  v_copies bigint;
  v_started timestamptz:=clock_timestamp();
begin
  v_first:=public.bf_open_crate_inventory_item(v_request,p_key,false);
  assert jsonb_array_length(v_first#>'{opening,cards}')>0,'No saved card rewards';
  select sum(copies) into v_copies from public.cards where owner_id=auth.uid();
  v_retry:=public.bf_open_crate_inventory_item(v_request,p_key,false);
  assert v_retry#>>'{opening,id}'=v_first#>>'{opening,id}','Retry changed the opening';
  assert v_retry#>'{opening,cards}'=v_first#>'{opening,cards}','Retry rerolled cards';
  assert (v_retry#>>'{change,already_applied}')::boolean,'Replay was not recognized';
  assert v_copies=(select sum(copies) from public.cards where owner_id=auth.uid()),
    'Retry granted duplicate copies';
  return (extract(epoch from clock_timestamp()-v_started)*1000)::integer;
end $$;
set local role authenticated;
set local statement_timeout='8s';
select pg_temp.assert_large_collection_pack('wild') as ordinary_open_and_retry_ms;
select set_config('bf.crate_preload_seed','78000000-0000-4000-8000-000000000001',true),
  set_config('bf.crate_preload_rng_counter','0',true);
select pg_temp.assert_large_collection_pack('wild') as seeded_open_and_retry_ms;
select set_config('bf.crate_preload_seed','',true),
  set_config('bf.crate_preload_rng_counter','',true);
select pg_temp.assert_large_collection_pack('air') as elemental_open_and_retry_ms;
reset role;
set local statement_timeout='60s';
do $$
begin
  assert (select quantity from public.bf_crate_inventory
    where user_id='78000000-0000-4000-8000-000000000080' and crate_key='wild')=1,
    'Opening consumed the wrong stock';
  assert (select quantity from public.bf_crate_inventory
    where user_id='78000000-0000-4000-8000-000000000080' and crate_key='air')=1,
    'Elemental opening consumed the wrong stock';
end $$;
