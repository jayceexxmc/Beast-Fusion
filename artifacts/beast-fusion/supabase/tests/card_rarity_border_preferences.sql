begin;
do $$begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required';end if;end$$;
do $test$
declare
 u uuid:=gen_random_uuid();
 other_user uuid:=gen_random_uuid();
 c uuid;
 border_item uuid;
 state jsonb;
 denied boolean:=false;
begin
 insert into auth.users(id,email,raw_user_meta_data) values
  (u,u||'@rarity-border.test','{"username":"RarityBorderQA"}'),
  (other_user,other_user||'@rarity-border.test','{"username":"OtherRarityBorderQA"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();
 select id into c from public.cards where owner_id=u and copies>0 order by id limit 1;
 assert c is not null, 'A fixture card is required';
 assert public.bf_card_cosmetics(c)->>'border' is null, 'Rarity frames are not stored as equipped cosmetics';

 state:=public.bf_cosmetic_set_rarity_border(c,false);
 assert public.bf_card_cosmetics(c)->>'border'='none', 'Hiding a frame is included in shared card cosmetics';
 assert state->'borderless_card_ids' ? c::text, 'Customize state includes hidden rarity frames';

 insert into public.bf_cosmetic_items(user_id,key,kind,source_exploration)
 values(u,'rocks','border',gen_random_uuid()) returning id into border_item;
 perform public.bf_cosmetic_move(border_item,c);
 assert public.bf_card_cosmetics(c)->>'border'='rocks', 'An equipped border replaces the rarity border';
 assert not exists(select 1 from public.bf_card_rarity_border_preferences where user_id=u and card_id=c),
  'Equipping a border clears the no-frame override';
 perform public.bf_cosmetic_move(border_item,null);
 assert public.bf_card_cosmetics(c)->>'border' is null, 'Removing a cosmetic border restores the rarity border';

 perform public.bf_cosmetic_set_rarity_border(c,false);
 perform set_config('request.jwt.claim.sub',other_user::text,true);
 begin
  perform public.bf_cosmetic_set_rarity_border(c,false);
 exception when others then denied:=true;
 end;
 assert denied, 'A player cannot hide another player’s card frame';
 raise notice 'PASS rarity borders default by card rarity, hide per card, sync to shared card cosmetics, and yield to collectible borders.';
end $test$;
rollback;
