begin;

-- Return art metadata only after the viewer explicitly requests a card preview.
-- Private appearance overlays are resolved client-side for the card's owner only.
create or replace function public.bf_trade_card_art_preview(p_card uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid:=auth.uid();
  c public.cards;
  can_view boolean:=false;
begin
  if uid is null then raise exception 'Sign in to preview trade cards'; end if;
  select * into c from public.cards where id=p_card;
  if c.id is null then raise exception 'This card is no longer available for preview'; end if;

  if c.owner_id=uid then
    can_view:=true;
  else
    select
      exists(
        select 1
        from public.bf_trade_listings l
        cross join lateral jsonb_array_elements(coalesce(l.assets->'cards','[]'::jsonb)) item
        where l.status='active'
          and l.seller_id=c.owner_id
          and item->>'id'=c.id::text
      )
      or exists(
        select 1
        from public.bf_trade_offers o
        cross join lateral jsonb_array_elements(coalesce(o.buyer_assets->'cards','[]'::jsonb)) item
        where (o.buyer_id=uid or o.seller_id=uid)
          and item->>'id'=c.id::text
      )
      or exists(
        select 1
        from public.bf_trade_offers o
        cross join lateral jsonb_array_elements(coalesce(o.seller_assets->'cards','[]'::jsonb)) item
        where (o.buyer_id=uid or o.seller_id=uid)
          and item->>'id'=c.id::text
      )
    into can_view;
  end if;

  if not can_view then raise exception 'This card is not available for preview'; end if;
  return jsonb_build_object(
    'is_owner',c.owner_id=uid,
    'image_path',case when c.owner_id=uid then c.image_path else null end,
    'shared_image_path',c.shared_image_path
  );
end
$function$;

revoke all on function public.bf_trade_card_art_preview(uuid) from public, anon;
grant execute on function public.bf_trade_card_art_preview(uuid) to authenticated;

commit;
