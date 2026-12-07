begin;

do $migration$
declare
  definition text;
  old_fragment text;
  new_fragment text;
begin
  definition:=pg_get_functiondef('public.bf_trade_market_state_unchecked()'::regprocedure);

  old_fragment:=$old$from public.bf_card_grades grade_copy join public.cards card
  on card.id=grade_copy.card_id and card.owner_id=uid
 where grade_copy.owner_id=uid and grade_copy.trade_escrow_id is null and grade_copy.grade_status='graded'$old$;
  new_fragment:=$new$from (
  select grade_copy.*,
    row_number() over(partition by grade_copy.card_id order by grade_copy.created_at desc,grade_copy.id) as market_trade_rank
  from public.bf_card_grades grade_copy
  where grade_copy.owner_id=uid
    and grade_copy.trade_escrow_id is null
    and grade_copy.grade_status='graded'
 ) grade_copy
 join public.cards card on card.id=grade_copy.card_id and card.owner_id=uid
 where grade_copy.market_trade_rank <= greatest(
   0,
   card.copies - 1 - (
     select count(*)::integer
     from public.bf_card_grades escrowed_grade
     where escrowed_grade.card_id=card.id
       and escrowed_grade.owner_id=uid
       and escrowed_grade.trade_escrow_id is not null
   )
 )$new$;
  if position(new_fragment in definition)=0 then
    if position(old_fragment in definition)=0 then
      raise exception 'Could not locate graded-card inventory query in bf_trade_market_state_unchecked';
    end if;
    definition:=replace(definition,old_fragment,new_fragment);
  end if;

  old_fragment:=$old$from (select * from public.bf_trade_listings where seller_id=uid order by updated_at desc limit 50) l$old$;
  new_fragment:=$new$from (select * from public.bf_trade_listings where seller_id=uid and status<>'withdrawn' order by updated_at desc limit 50) l$new$;
  if position(new_fragment in definition)=0 then
    if position(old_fragment in definition)=0 then
      raise exception 'Could not locate own-listings query in bf_trade_market_state_unchecked';
    end if;
    definition:=replace(definition,old_fragment,new_fragment);
  end if;

  execute definition;
end
$migration$;

do $migration$
declare
  definition text;
  old_fragment text;
  new_fragment text;
begin
  definition:=pg_get_functiondef('public.bf_trade_card_art_preview_unchecked(uuid)'::regprocedure);

  old_fragment:=$old$select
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
    into can_view;$old$;
  new_fragment:=$new$select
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
        from public.bf_trade_listings l
        cross join lateral jsonb_array_elements(coalesce(l.assets->'graded_cards','[]'::jsonb)) item
        where l.status='active'
          and l.seller_id=c.owner_id
          and item->>'card_id'=c.id::text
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
        cross join lateral jsonb_array_elements(coalesce(o.buyer_assets->'graded_cards','[]'::jsonb)) item
        where (o.buyer_id=uid or o.seller_id=uid)
          and item->>'card_id'=c.id::text
      )
      or exists(
        select 1
        from public.bf_trade_offers o
        cross join lateral jsonb_array_elements(coalesce(o.seller_assets->'cards','[]'::jsonb)) item
        where (o.buyer_id=uid or o.seller_id=uid)
          and item->>'id'=c.id::text
      )
      or exists(
        select 1
        from public.bf_trade_offers o
        cross join lateral jsonb_array_elements(coalesce(o.seller_assets->'graded_cards','[]'::jsonb)) item
        where (o.buyer_id=uid or o.seller_id=uid)
          and item->>'card_id'=c.id::text
      )
    into can_view;$new$;
  if position(new_fragment in definition)=0 then
    if position(old_fragment in definition)=0 then
      raise exception 'Could not locate visibility checks in bf_trade_card_art_preview_unchecked';
    end if;
    definition:=replace(definition,old_fragment,new_fragment);
  end if;

  execute definition;
end
$migration$;

commit;
