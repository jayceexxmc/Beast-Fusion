\set ON_ERROR_STOP on
begin;
do $$ begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable DB only';end if;end $$;
do $$
declare u uuid:=gen_random_uuid();v_card uuid;v_item uuid;style record;
begin
 assert(select count(*)=50 from public.bf_cosmetic_catalog where kind='border');
 assert(select count(*)=72 from public.bf_cosmetic_catalog);
 assert(select count(*)=8 from public.bf_cosmetic_catalog where kind='sticker');
 assert(select count(*)=14 from public.bf_cosmetic_catalog where kind='name_color');
 insert into auth.users(id,email,raw_user_meta_data) values(u,'border-catalog@game.test','{"username":"BorderCatalogQA"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 select id into v_card from public.cards where owner_id=u limit 1;
 for style in select key from public.bf_cosmetic_catalog where kind='border' loop
  insert into public.bf_cosmetic_items(user_id,key,kind,source_exploration) values(u,style.key,'border',gen_random_uuid()) returning id into v_item;
  perform public.bf_cosmetic_move(v_item,v_card);
  assert public.bf_card_cosmetics(v_card)->>'border'=style.key;
  assert(select count(*)=1 from public.bf_cosmetic_items where card_id=v_card and kind='border');
 end loop;
 assert(select count(*)=50 from public.bf_cosmetic_items where user_id=u);
 assert jsonb_array_length(public.bf_cosmetics_state()->'catalog')=72;
 assert not has_table_privilege('authenticated','public.bf_cosmetic_catalog','INSERT');
 assert not has_table_privilege('authenticated','public.bf_cosmetic_items','INSERT');
 raise notice 'PASS: exactly50 unique borders/72 total styles, every style equips, replaces without consumption, preserves sticker/name catalog and readonly permissions.';
end $$;
rollback;
