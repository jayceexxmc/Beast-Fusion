begin;

insert into auth.users(id,email,raw_user_meta_data)
values(
 '28100000-0000-0000-0000-000000000001',
 'exclusive-card-test@game.test',
 '{"username":"ExclusiveCardTest"}'
)
on conflict(id) do nothing;
insert into public.bf_admin_users(user_id)
values('28100000-0000-0000-0000-000000000001')
on conflict(user_id) do nothing;
select set_config('request.jwt.claim.sub','28100000-0000-0000-0000-000000000001',true);

do $$
declare
 created jsonb;
 card_id uuid;
 player_id uuid:='28100000-0000-0000-0000-000000000001';
 options jsonb;
 raid_reward jsonb;
 award jsonb;
begin
 created:=public.bf_admin_create_animal(jsonb_build_object(
  'name','Exclusive Reward Fixture '||substring(gen_random_uuid()::text,1,8),
  'species','Exclusive Reward Fixture','element','Air','power',3,'rarity','mythical','exclusive',true
 ));
 card_id:=(created->>'id')::uuid;

 if not coalesce((created->>'exclusive')::boolean,false)
  or not exists(select 1 from public.bf_active_animal_catalog where id=card_id)
  or exists(select 1 from public.bf_crate_animal_pool where id=card_id)
  or exists(select 1 from public.bf_illustrated_reward_pool(player_id) where id=card_id) then
  raise exception 'Exclusive animal was not kept out of generic random reward pools';
 end if;

 if exists(select 1 from public.bf_mythic_triple_fusion_candidates() c
   where card_id=any(array[c.air_id,c.earth_id,c.water_id])) then
  raise exception 'Exclusive animal appeared in a randomized Blessed fusion recipe';
 end if;

 -- A real shared-art path is required before the Admin Catalog lists a card as
 -- a crate bonus option; the disposable fixture path is rolled back below.
 update public.bf_shared_defaults set image_path='exclusive-fixture.png'
 where identity='animal:'||card_id::text;
 options:=public.bf_crate_reward_options();
 if not exists(select 1 from jsonb_array_elements(options) option
   where option->>'kind'='catalog_card' and option->>'key'=card_id::text
    and option->>'label' like '%Exclusive reward-only%') then
  raise exception 'Admin could not select an exclusive card as an explicit crate reward';
 end if;

 raid_reward:=public.bf_room_raid_animal_card_reward(jsonb_build_object('catalog_card_id',card_id));
 if raid_reward->'catalog_card'->>'id'<>card_id::text
  or raid_reward->'catalog_card'->>'exclusive'<>'true' then
  raise exception 'Raid reward did not snapshot the selected exclusive card';
 end if;
 award:=public.bf_room_raid_award_animal_card(player_id,raid_reward);
 if award->'catalog_card_claim'->>'copies_added'<>'1'
  or not exists(select 1 from public.cards owned_card where owned_card.owner_id=player_id and owned_card.source_catalog_id=card_id) then
  raise exception 'Explicit Room Raid reward failed to grant the selected card';
 end if;

 perform public.bf_admin_update_animal('animal:'||card_id::text,null,null,null,false,false);
 if not exists(select 1 from public.bf_crate_animal_pool where id=card_id) then
  raise exception 'Admin could not return a card to normal random reward eligibility';
 end if;
 raise notice 'PASS: exclusive animal cards remain catalog-visible, leave random pools, and remain selectable for explicit crate and Room Raid rewards.';
end
$$;

rollback;
