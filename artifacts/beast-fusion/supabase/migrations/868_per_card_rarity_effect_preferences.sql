begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create table if not exists public.bf_card_rarity_effect_preferences(
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id uuid not null references public.cards(id) on delete cascade,
  updated_at timestamptz not null default clock_timestamp(),
  primary key(user_id,card_id)
);
alter table public.bf_card_rarity_effect_preferences enable row level security;
revoke all on public.bf_card_rarity_effect_preferences from public,anon,authenticated;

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
   || case
     when exists(
       select 1 from public.bf_card_rarity_effect_preferences pref
       join public.cards c on c.id=pref.card_id and c.owner_id=pref.user_id
       where pref.card_id=p_card
     )
     then jsonb_build_object('rarity_effects','off')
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
     from public.bf_card_rarity_border_preferences pref where pref.user_id=auth.uid()),
   'rarity_effects_off_card_ids',(select coalesce(jsonb_agg(pref.card_id order by pref.card_id),'[]')
     from public.bf_card_rarity_effect_preferences pref where pref.user_id=auth.uid())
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
     from public.bf_card_rarity_border_preferences pref where pref.user_id=uid),
   'rarity_effects_off_card_ids',(select coalesce(jsonb_agg(pref.card_id order by pref.card_id),'[]'::jsonb)
     from public.bf_card_rarity_effect_preferences pref where pref.user_id=uid)
 );
end
$$;
revoke all on function public.bf_cosmetics_memory_access() from public,anon;
grant execute on function public.bf_cosmetics_memory_access() to authenticated,service_role;

create or replace function public.bf_cosmetic_set_rarity_effects(p_card uuid,p_visible boolean) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_visible is null then raise exception 'Choose whether to show rarity effects';end if;
 perform 1 from public.profiles where id=uid for update;
 perform 1 from public.cards where id=p_card and owner_id=uid and copies>0 for update;
 if not found then raise exception 'Customize a card you own';end if;
 if public.bf_trade_card_cosmetics_locked(uid,p_card) then
  raise exception 'Card cosmetics are locked while the card is in a trade';
 end if;
 if p_visible then
  delete from public.bf_card_rarity_effect_preferences where user_id=uid and card_id=p_card;
 else
  insert into public.bf_card_rarity_effect_preferences(user_id,card_id)
  values(uid,p_card) on conflict(user_id,card_id) do update set updated_at=clock_timestamp();
 end if;
 return public.bf_cosmetics_state();
end
$$;
revoke all on function public.bf_cosmetic_set_rarity_effects(uuid,boolean) from public,anon;
grant execute on function public.bf_cosmetic_set_rarity_effects(uuid,boolean) to authenticated;

notify pgrst,'reload schema';
commit;
