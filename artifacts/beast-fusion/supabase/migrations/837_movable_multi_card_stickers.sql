begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter table public.bf_cosmetic_items
  add column if not exists sticker_x numeric not null default 4,
  add column if not exists sticker_y numeric not null default 50;

alter table public.bf_cosmetic_items
  drop constraint if exists bf_cosmetic_items_sticker_x_check,
  drop constraint if exists bf_cosmetic_items_sticker_y_check;
alter table public.bf_cosmetic_items
  add constraint bf_cosmetic_items_sticker_x_check check(sticker_x between 0 and 100),
  add constraint bf_cosmetic_items_sticker_y_check check(sticker_y between 0 and 100);

alter table public.bf_cosmetic_items
  drop constraint if exists bf_cosmetic_items_card_id_kind_key;
create unique index if not exists bf_cosmetic_items_one_nonsticker_per_kind
  on public.bf_cosmetic_items(card_id,kind)
  where card_id is not null and kind <> 'sticker';

create or replace function public.bf_card_cosmetics(p_card uuid) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
 select
   coalesce((
     select jsonb_object_agg(chosen.kind,chosen.key)
     from (
       select distinct on (styles.kind) styles.kind,styles.key
       from (
         select i.kind,i.key,2 as priority
         from public.bf_cosmetic_items i
         where i.card_id=p_card
           and i.kind<>'sticker'
           and not(i.kind='name_outline' and i.key in('outline-black','outline-white'))
         union all
         select d.kind,d.key,1 as priority
         from public.bf_card_cosmetic_defaults d
         where d.card_id=p_card
       ) styles
       order by styles.kind,styles.priority
     ) chosen
   ),'{}'::jsonb)
   || coalesce((
     select jsonb_build_object(
       'sticker',(array_agg(i.key order by i.acquired_at,i.id))[1],
       'stickers',jsonb_agg(jsonb_build_object(
         'id',i.id,'key',i.key,'x',i.sticker_x,'y',i.sticker_y
       ) order by i.acquired_at,i.id)
     )
     from public.bf_cosmetic_items i
     where i.card_id=p_card and i.kind='sticker'
     having count(*)>0
   ),'{}'::jsonb)
   || case
     when not exists(select 1 from public.bf_cosmetic_items i where i.card_id=p_card and i.kind='border')
       and exists(
         select 1 from public.bf_card_rarity_border_preferences pref
         join public.cards c on c.id=pref.card_id and c.owner_id=pref.user_id
         where pref.card_id=p_card
       )
     then jsonb_build_object('border','none')
     else '{}'::jsonb
   end
$$;
revoke all on function public.bf_card_cosmetics(uuid) from public,anon,authenticated;

create or replace function public.bf_cosmetics_state() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 return jsonb_build_object(
   'catalog',(select coalesce(jsonb_agg(to_jsonb(c) order by c.kind,c.name),'[]') from public.bf_cosmetic_catalog c),
   'items',(select coalesce(jsonb_agg(jsonb_build_object(
     'id',i.id,'key',i.key,'kind',c.kind,'name',c.name,'symbol',c.symbol,
     'card_id',i.card_id,'acquired_at',i.acquired_at,
     'sticker_x',i.sticker_x,'sticker_y',i.sticker_y
   ) order by i.acquired_at desc),'[]')
     from public.bf_cosmetic_items i
     join public.bf_cosmetic_catalog c on c.key=i.key
     where i.user_id=auth.uid()
       and not(i.kind='name_outline' and i.key in('outline-black','outline-white'))),
   'free_name_outlines',(select coalesce(jsonb_agg(jsonb_build_object(
     'key',c.key,'kind',c.kind,'name',c.name,'symbol',c.symbol
   ) order by c.name),'[]')
     from public.bf_cosmetic_catalog c where c.key in('outline-black','outline-white')),
   'free_outline_assignments',(select coalesce(jsonb_agg(jsonb_build_object(
     'card_id',d.card_id,'key',d.key
   ) order by d.card_id),'[]')
     from public.bf_card_cosmetic_defaults d where d.user_id=auth.uid()),
   'borderless_card_ids',(select coalesce(jsonb_agg(pref.card_id order by pref.card_id),'[]')
     from public.bf_card_rarity_border_preferences pref where pref.user_id=auth.uid())
 );
end
$$;
revoke all on function public.bf_cosmetics_state() from public,anon;
grant execute on function public.bf_cosmetics_state() to authenticated;

create or replace function public.bf_cosmetics_memory_access()
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();
begin
 if uid is null then raise exception 'Sign in required';end if;
 return jsonb_build_object(
   'revision',(select revision from public.bf_catalog_memory_revision where singleton and ready),
   'items',(select coalesce(jsonb_agg(jsonb_build_object(
     'id',i.id,'key',i.key,'kind',c.kind,'name',c.name,'symbol',c.symbol,
     'card_id',i.card_id,'acquired_at',i.acquired_at,
     'sticker_x',i.sticker_x,'sticker_y',i.sticker_y
   ) order by i.acquired_at desc),'[]'::jsonb)
     from public.bf_cosmetic_items i
     join public.bf_cosmetic_catalog c on c.key=i.key
     where i.user_id=uid
       and not(i.kind='name_outline' and i.key in('outline-black','outline-white'))),
   'free_outline_assignments',(select coalesce(jsonb_agg(
     jsonb_build_object('card_id',d.card_id,'key',d.key) order by d.card_id),'[]'::jsonb)
     from public.bf_card_cosmetic_defaults d where d.user_id=uid),
   'borderless_card_ids',(select coalesce(jsonb_agg(pref.card_id order by pref.card_id),'[]'::jsonb)
     from public.bf_card_rarity_border_preferences pref where pref.user_id=uid)
 );
end
$$;
revoke all on function public.bf_cosmetics_memory_access() from public,anon;
grant execute on function public.bf_cosmetics_memory_access() to authenticated,service_role;

create or replace function public.bf_cosmetic_move(p_item uuid,p_card uuid default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();item public.bf_cosmetic_items;sticker_count integer;
begin
 if uid is null then raise exception 'Sign in required';end if;
 perform 1 from public.profiles where id=uid for update;
 select * into item from public.bf_cosmetic_items where id=p_item and user_id=uid for update;
 if item.id is null then raise exception 'You do not own this cosmetic';end if;
 if public.bf_trade_card_cosmetics_locked(uid,item.card_id)
    or public.bf_trade_card_cosmetics_locked(uid,p_card) then
   raise exception 'Card cosmetics are locked while the card is in a trade';
 end if;
 if p_card is not null then
   perform 1 from public.cards where id=p_card and owner_id=uid and copies>0 for update;
   if not found then raise exception 'Customize a card you own';end if;
   if item.kind='sticker' and item.card_id is distinct from p_card then
     select count(*) into sticker_count
     from public.bf_cosmetic_items
     where user_id=uid and card_id=p_card and kind='sticker';
     if sticker_count>=3 then raise exception 'A card can have up to 3 stickers';end if;
   elsif item.kind<>'sticker' then
     update public.bf_cosmetic_items
       set card_id=null
       where user_id=uid and card_id=p_card and kind=item.kind and id<>item.id;
   end if;
   if item.kind='name_outline' then
     delete from public.bf_card_cosmetic_defaults where user_id=uid and card_id=p_card and kind='name_outline';
   end if;
 end if;
 if item.kind='border' and p_card is not null then
   delete from public.bf_card_rarity_border_preferences where user_id=uid and card_id=p_card;
 end if;
 update public.bf_cosmetic_items set card_id=p_card where id=item.id;
 return public.bf_cosmetics_state();
end
$$;
revoke all on function public.bf_cosmetic_move(uuid,uuid) from public,anon;
grant execute on function public.bf_cosmetic_move(uuid,uuid) to authenticated;

create or replace function public.bf_cosmetic_set_sticker_position(
 p_item uuid,p_x numeric,p_y numeric
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();item public.bf_cosmetic_items;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_x is null or p_y is null or p_x not between 0 and 100 or p_y not between 0 and 100 then
   raise exception 'Sticker positions must be between 0 and 100';
 end if;
 perform 1 from public.profiles where id=uid for update;
 select * into item from public.bf_cosmetic_items where id=p_item and user_id=uid for update;
 if item.id is null or item.kind<>'sticker' or item.card_id is null then
   raise exception 'Move an equipped sticker on its card';
 end if;
 if public.bf_trade_card_cosmetics_locked(uid,item.card_id) then
   raise exception 'Card cosmetics are locked while the card is in a trade';
 end if;
 perform 1 from public.cards where id=item.card_id and owner_id=uid and copies>0 for update;
 if not found then raise exception 'Customize a card you own';end if;
 update public.bf_cosmetic_items set sticker_x=p_x,sticker_y=p_y where id=item.id and user_id=uid;
 return public.bf_cosmetics_state();
end
$$;
revoke all on function public.bf_cosmetic_set_sticker_position(uuid,numeric,numeric) from public,anon;
grant execute on function public.bf_cosmetic_set_sticker_position(uuid,numeric,numeric) to authenticated;

create or replace function public.bf_trade_transfer_card_cosmetics(
 p_owner uuid,p_destination uuid,p_source_card uuid,p_target_card uuid,p_snapshot jsonb
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare item record;ids jsonb:=coalesce(p_snapshot->'cosmetic_item_ids','[]'::jsonb);
 expected_count integer:=0;transferred_count integer:=0;outline_key text;sticker_count integer;
begin
 if p_destination is null or p_source_card is null or p_target_card is null then
   raise exception 'Card customization recipient is missing';
 end if;
 if p_destination=p_owner then return;end if;
 if jsonb_typeof(ids)<>'array' then raise exception 'Card customization snapshot is invalid';end if;
 expected_count:=jsonb_array_length(ids);
 for item in
   select i.id,i.kind
   from public.bf_cosmetic_items i
   where i.user_id=p_owner and i.card_id=p_source_card
     and i.id in (
       select value::uuid from jsonb_array_elements_text(ids) as saved(value)
     )
   order by i.kind,i.id
   for update
 loop
   if item.kind='sticker' then
     select count(*) into sticker_count
     from public.bf_cosmetic_items
     where user_id=p_destination and card_id=p_target_card and kind='sticker';
     if sticker_count>=3 then raise exception 'A card can have up to 3 stickers';end if;
   else
     update public.bf_cosmetic_items
       set card_id=null
       where user_id=p_destination and card_id=p_target_card
         and kind=item.kind and id<>item.id;
   end if;
   update public.bf_cosmetic_items
     set user_id=p_destination,card_id=p_target_card
     where id=item.id and user_id=p_owner and card_id=p_source_card;
   if not found then raise exception 'A card customization held in escrow is missing';end if;
   transferred_count:=transferred_count+1;
 end loop;
 if transferred_count<>expected_count then
   raise exception 'A card customization held in escrow is missing';
 end if;
 outline_key:=p_snapshot->>'free_outline_key';
 if outline_key is not null then
   if outline_key not in('outline-black','outline-white') then
     raise exception 'The saved card outline is invalid';
   end if;
   insert into public.bf_card_cosmetic_defaults(user_id,card_id,kind,key)
     values(p_destination,p_target_card,'name_outline',outline_key)
     on conflict(user_id,card_id,kind) do update
       set key=excluded.key,updated_at=clock_timestamp();
   delete from public.bf_card_cosmetic_defaults
     where user_id=p_owner and card_id=p_source_card and kind='name_outline';
   if not found then raise exception 'A card outline held in escrow is missing';end if;
 end if;
end
$$;
revoke all on function public.bf_trade_transfer_card_cosmetics(uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated;

notify pgrst,'reload schema';
commit;
