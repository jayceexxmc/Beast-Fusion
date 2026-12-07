\set ON_ERROR_STOP on
begin;
do $$ begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable DB only';end if;end $$;
do $test$
declare u uuid:=gen_random_uuid();v uuid:=gen_random_uuid();a uuid;b uuid;other uuid;
 item uuid:=gen_random_uuid();second uuid:=gen_random_uuid();
 sticker uuid:=gen_random_uuid();sticker2 uuid:=gen_random_uuid();
 sticker3 uuid:=gen_random_uuid();sticker4 uuid:=gen_random_uuid();
 state jsonb;r jsonb;task uuid;req uuid;minutes integer;before_count integer;deck public.decks;m public.matches;raw_power integer;i integer;bonus boolean:=false;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(u,'cosmetics-own@game.test','{"username":"CosmeticsOwn"}'),(v,'cosmetics-other@game.test','{"username":"CosmeticsOther"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 select id,power into a,raw_power from public.cards where owner_id=u limit 1;
 select id into b from public.cards where owner_id=u and id<>a limit 1;
 select id into other from public.cards where owner_id=v limit 1;
 insert into public.bf_cosmetic_items(id,user_id,key,kind,source_exploration) values
  (item,u,'galaxy','border',gen_random_uuid()),(second,u,'rainbow','border',gen_random_uuid()),
  (sticker,u,'paw','sticker',gen_random_uuid()),(sticker2,u,'star','sticker',gen_random_uuid()),
  (sticker3,u,'heart','sticker',gen_random_uuid()),(sticker4,u,'moon','sticker',gen_random_uuid());
 perform public.bf_cosmetic_move(item,a);
 assert public.bf_card_cosmetics(a)->>'border'='galaxy';
 perform public.bf_cosmetic_move(item,b);
 assert public.bf_card_cosmetics(a)='{}' and public.bf_card_cosmetics(b)->>'border'='galaxy';
 perform public.bf_cosmetic_move(second,b);
 assert (select card_id is null from public.bf_cosmetic_items where id=item);
 assert public.bf_card_cosmetics(b)->>'border'='rainbow';
 perform public.bf_cosmetic_move(sticker,b);
 assert public.bf_card_cosmetics(b)->>'sticker'='paw';
  perform public.bf_cosmetic_move(sticker2,b);
  perform public.bf_cosmetic_move(sticker3,b);
  assert jsonb_array_length(public.bf_card_cosmetics(b)->'stickers')=3;
  perform public.bf_cosmetic_set_sticker_position(sticker2,23.4,72.1);
  assert (select (value->>'x')::numeric=23.4 and (value->>'y')::numeric=72.1
    from jsonb_array_elements(public.bf_card_cosmetics(b)->'stickers') value
    where value->>'id'=sticker2::text);
  begin
    perform public.bf_cosmetic_move(sticker4,b);
    raise exception 'Fourth sticker accepted on one card';
  exception when others then
    if sqlerrm='Fourth sticker accepted on one card' then raise;end if;
  end;
  perform public.bf_cosmetic_move(sticker3,null);
  perform public.bf_cosmetic_move(sticker4,b);
  assert jsonb_array_length(public.bf_card_cosmetics(b)->'stickers')=3;
 perform public.bf_cosmetic_move(second,null);
 assert not(public.bf_card_cosmetics(b)?'border');
 perform public.bf_cosmetic_move(item,a);
 begin perform public.bf_cosmetic_move(item,other);raise exception 'Cross-owner equip allowed';
 exception when others then if sqlerrm='Cross-owner equip allowed' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',v::text,true);
 assert jsonb_array_length(public.bf_cosmetics_state()->'items')=0;
 begin perform public.bf_cosmetic_move(item,other);raise exception 'Stolen inventory allowed';
 exception when others then if sqlerrm='Stolen inventory allowed' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',u::text,true);
 deck:=public.save_deck('Appearance snapshot',(select array_agg(id) from (
   select id from public.cards where owner_id=u order by case when id in(a,b) then 0 else 1 end,id limit 12
 ) deck_cards),null);
 assert exists(select 1 from jsonb_array_elements(public.bf_deck(u,deck.id)) c where c->>'id'=a::text and c->'cosmetics'->>'border'='galaxy');
  assert exists(select 1 from jsonb_array_elements(public.bf_deck(u,deck.id)) c
    where c->>'id'=b::text and jsonb_array_length(c->'cosmetics'->'stickers')=3);
 m:=public.start_match('1v1','hard',deck.id,null);
 perform public.bf_cosmetic_move(item,b);
 assert exists(select 1 from jsonb_array_elements(m.deck_snapshot->'participants') p,lateral jsonb_array_elements(p->'deck') c
  where(p->>'is_human')::boolean and c->>'id'=a::text and c->'cosmetics'->>'border'='galaxy');
  assert exists(select 1 from jsonb_array_elements(m.deck_snapshot->'participants') p,lateral jsonb_array_elements(p->'deck') c
    where(p->>'is_human')::boolean and c->>'id'=b::text and jsonb_array_length(c->'cosmetics'->'stickers')=3);
 perform public.bf_care_action('select',jsonb_build_object('card_id',b,'request_id',gen_random_uuid()));
 assert public.bf_care_state()->'active'->'cosmetics'->>'border'='galaxy';
 for i in 1..100 loop
  r:=public.bf_care_action('start_explore',jsonb_build_object('request_id',gen_random_uuid()));
  task:=(r->'state'->'exploration'->>'id')::uuid;
  req:=gen_random_uuid();
  r:=public.bf_care_action('tap',jsonb_build_object('task_id',task,'count',3,'request_id',req));
  assert(r->'state'->'exploration'->>'taps')::integer=3;
  r:=public.bf_care_action('tap',jsonb_build_object('task_id',task,'count',3,'request_id',req));
  assert(r->'state'->'exploration'->>'taps')::integer=3;
  begin perform public.bf_care_action('tap',jsonb_build_object('task_id',task,'count',21,'request_id',gen_random_uuid()));raise exception 'Oversized batch accepted';
  exception when others then if sqlerrm='Oversized batch accepted' then raise;end if;end;
  select count(*) into before_count from public.bf_cosmetic_items where user_id=u;
  begin perform public.bf_care_action('finish_explore',jsonb_build_object('task_id',task,'request_id',gen_random_uuid()));raise exception 'Early reward granted';
  exception when others then if sqlerrm='Early reward granted' then raise;end if;end;
  assert(select count(*)=before_count from public.bf_cosmetic_items where user_id=u);
  update public.bf_care_pet_slots
    set exploration=jsonb_set(exploration,'{ends_at}',to_jsonb(clock_timestamp()-interval '1 second'))
    where user_id=u and exploration->>'id'=task::text;
  req:=gen_random_uuid();
  r:=public.bf_care_action('finish_explore',jsonb_build_object('task_id',task,'request_id',req));
  state:=public.bf_care_action('finish_explore',jsonb_build_object('task_id',task,'request_id',req));
  assert state->'event'=r->'event';
  if r->'event'->'cosmetic'<>'null'::jsonb then
   bonus:=true;
   assert(select count(*)=before_count+1 from public.bf_cosmetic_items where user_id=u);
   assert(select count(*)=1 from public.bf_cosmetic_items where user_id=u and source_exploration=task);
   exit;
  end if;
 end loop;
 assert bonus;
 assert(select power=raw_power from public.cards where id=a);
 assert(select total_xp=0 from public.profiles where id=u);
 assert not has_table_privilege('authenticated','public.bf_cosmetic_items','INSERT');
 assert not has_table_privilege('authenticated','public.bf_cosmetic_items','UPDATE');
 assert not has_function_privilege('authenticated','public.bf_explore_cosmetic(uuid,uuid)','EXECUTE');
  raise notice 'PASS: cosmetic ownership, moves, replacement, three sticker assignments, saved positions, max-sticker enforcement, deck snapshots, tap batches/retries/caps, cosmetic drops exactly once, unchanged Power/account XP.';
end $test$;
rollback;
