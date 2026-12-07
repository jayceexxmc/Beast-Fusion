\set ON_ERROR_STOP on
do $fixture$
declare
  v_user uuid:='bfa60000-0000-0000-0000-000000000806';
  v_ability text;
  v_start jsonb;
  v_run uuid;
  v_other_abilities integer;
begin
  select catalog.complex_ability_id into v_ability
  from public.bf_animal_catalog catalog
  join public.bf_shared_defaults shared on shared.identity='animal:'||catalog.id::text
  where catalog.rarity='mythical'
    and catalog.complex_ability_id is not null
    and public.bf_roguelite_card_has_art(catalog.id)
  order by catalog.id
  limit 1;
  if v_ability is null then raise exception 'The Mythic pack price test requires an art-eligible Mythical ability.'; end if;
  select count(*) into v_other_abilities
  from public.bf_complex_ability_catalog
  where not fakimal_only and deck_limit is null and id<>v_ability;
  if v_other_abilities<10 then
    raise exception 'The Mythic pack price test requires ten additional regular abilities.';
  end if;

  with abilities as (
    select id,row_number() over(order by sort_order,id) as row_number
    from public.bf_complex_ability_catalog
    where not fakimal_only and deck_limit is null and id<>v_ability
  ),
  mythic_cards as (
    select id,row_number() over(order by art_seed,id) as row_number
    from public.bf_animal_catalog
    where art_seed between 639001 and 639064
      and rarity='mythical'
      and art_seed<>639006
  )
  update public.bf_animal_catalog catalog
  set complex_ability_id=abilities.id
  from mythic_cards
  join abilities using(row_number)
  where catalog.id=mythic_cards.id;

  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'roguelite-mythic-pack-price-'||v_user||'@test.invalid','{"username":"RogueMythicPriceQA"}')
  on conflict(id) do nothing;
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance)
  values(v_user,10000)
  on conflict(user_id) do update set balance=10000;

  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_start->'run'->>'id')::uuid;
  if v_run is null then raise exception 'The Mythic pack price fixture could not start a Rogue Run.'; end if;

  update public.bf_complex_roguelite_runs
  set rogue_points=500,
    upgrades=coalesce(upgrades,'{}'::jsonb)||'{"discount_ticket":false}'::jsonb,
    shop=jsonb_build_array(
      jsonb_build_object(
        'id','mythic_pack','name','Mythic Pack','cost',80,'base_cost',80,
        'kind','pack','ticket_discount',false,'purchased',false
      ),
      jsonb_build_object(
        'id','ability_mythic_pack_'||v_ability,'name','Mythic Ability Pack',
        'cost',34,'base_cost',50,'original_cost',45,'ticket_discount',true,
        'mystery_discount',true,'kind','ability_mythic_pack','ability_id',v_ability,
        'visual_id','wild_pack','purchased',false
      ),
      jsonb_build_object(
        'id','mythic_pack','name','Purchased Mythic Pack','cost',80,'base_cost',80,
        'kind','pack','ticket_discount',false,'purchased',true
      )
    ),
    updated_at=clock_timestamp()
  where id=v_run;
end
$fixture$;
