begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create or replace function public.bf_cosmetics_memory_access()
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in required';end if;
  return jsonb_build_object(
    'revision',(select revision from public.bf_catalog_memory_revision where singleton and ready),
    'items',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',i.id,'key',i.key,'kind',c.kind,'name',c.name,'symbol',c.symbol,
      'card_id',i.card_id,'acquired_at',i.acquired_at) order by i.acquired_at desc),'[]'::jsonb)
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

commit;
