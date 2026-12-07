\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database()<>'beast_fusion_test' then raise exception 'Disposable DB only';end if;
end $$;
do $test$
declare
  u uuid:=gen_random_uuid();
  v uuid:=gen_random_uuid();
  a uuid;
  b uuid;
  sticker uuid:=gen_random_uuid();
  sticker2 uuid:=gen_random_uuid();
  sticker3 uuid:=gen_random_uuid();
  sticker4 uuid:=gen_random_uuid();
  deck public.decks;
  m public.matches;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(u,'stickers-own@game.test','{"username":"StickersOwn"}'),
          (v,'stickers-other@game.test','{"username":"StickersOther"}');
  perform set_config('request.jwt.claim.sub',u::text,true);
  select id into a from public.cards where owner_id=u limit 1;
  select id into b from public.cards where owner_id=u and id<>a limit 1;
  insert into public.bf_cosmetic_items(id,user_id,key,kind,source_exploration) values
    (sticker,u,'paw','sticker',gen_random_uuid()),
    (sticker2,u,'star','sticker',gen_random_uuid()),
    (sticker3,u,'heart','sticker',gen_random_uuid()),
    (sticker4,u,'moon','sticker',gen_random_uuid());

  perform public.bf_cosmetic_move(sticker,b);
  perform public.bf_cosmetic_move(sticker2,b);
  perform public.bf_cosmetic_move(sticker3,b);
  assert jsonb_array_length(public.bf_card_cosmetics(b)->'stickers')=3;
  perform public.bf_cosmetic_set_sticker_position(sticker2,23.4,72.1);
  assert exists(
    select 1 from jsonb_array_elements(public.bf_card_cosmetics(b)->'stickers') placement
    where placement->>'id'=sticker2::text
      and (placement->>'x')::numeric=23.4 and (placement->>'y')::numeric=72.1
  );
  begin
    perform public.bf_cosmetic_move(sticker4,b);
    raise exception 'Fourth sticker accepted on one card';
  exception when others then
    if sqlerrm='Fourth sticker accepted on one card' then raise;end if;
  end;
  perform public.bf_cosmetic_move(sticker3,null);
  perform public.bf_cosmetic_move(sticker4,b);
  assert jsonb_array_length(public.bf_card_cosmetics(b)->'stickers')=3;
  assert public.bf_card_cosmetics(b)->>'sticker'='paw';

  deck:=public.save_deck('Sticker snapshot',(select array_agg(id) from (
    select id from public.cards where owner_id=u
    order by case when id in(a,b) then 0 else 1 end,id limit 12
  ) deck_cards),null);
  assert exists(select 1 from jsonb_array_elements(public.bf_deck(u,deck.id)) c
    where c->>'id'=b::text and jsonb_array_length(c->'cosmetics'->'stickers')=3
      and exists(select 1 from jsonb_array_elements(c->'cosmetics'->'stickers') placement
        where placement->>'id'=sticker2::text
          and (placement->>'x')::numeric=23.4 and (placement->>'y')::numeric=72.1));
  m:=public.start_match('1v1','hard',deck.id,null);
  assert exists(select 1 from jsonb_array_elements(m.deck_snapshot->'participants') p,
    lateral jsonb_array_elements(p->'deck') c
    where (p->>'is_human')::boolean and c->>'id'=b::text
      and jsonb_array_length(c->'cosmetics'->'stickers')=3
      and exists(select 1 from jsonb_array_elements(c->'cosmetics'->'stickers') placement
        where placement->>'id'=sticker2::text
          and (placement->>'x')::numeric=23.4 and (placement->>'y')::numeric=72.1));
  raise notice 'PASS: draggable sticker positions persist; cards accept three stickers, reject a fourth, and retain placements in saved and live match snapshots.';
end
$test$;
rollback;
