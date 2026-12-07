begin;

-- 075 was already applied. Qualify these columns to avoid PL/pgSQL name
-- collisions with the action's offer_id/listing_id variables. Migration 075
-- can already contain this repair, so accept either supported definition.
do $$
declare definition text; original text; needs_patch boolean;
begin
  select pg_get_functiondef('public.bf_trade_market_action(text,jsonb)'::regprocedure)
    into definition;
  original:=definition;
  needs_patch:=
    position('from public.bf_trade_escrow where offer_id=offer.id and owner_id=offer.buyer_id' in definition)>0
    and position('for offer in select * from public.bf_trade_offers where listing_id=listing.id and status in(''pending_seller'',''pending_buyer'') for update loop' in definition)>0
    and position('for new_offer in select * from public.bf_trade_offers where listing_id=listing.id and id<>offer.id' in definition)>0
    and position('    and status in(''pending_seller'',''pending_buyer'') for update loop' in definition)>0;
  if needs_patch then
    definition:=replace(
      definition,
      'if not exists(select 1 from public.bf_trade_escrow where offer_id=offer.id and owner_id=offer.buyer_id) then',
      'if not exists(select 1 from public.bf_trade_escrow e where e.offer_id=offer.id and e.owner_id=offer.buyer_id) then'
    );
    definition:=replace(
      definition,
      'for offer in select * from public.bf_trade_offers where listing_id=listing.id and status in(''pending_seller'',''pending_buyer'') for update loop',
      'for offer in select o.* from public.bf_trade_offers o where o.listing_id=listing.id and o.status in(''pending_seller'',''pending_buyer'') for update loop'
    );
    definition:=replace(
      definition,
      'for new_offer in select * from public.bf_trade_offers where listing_id=listing.id and id<>offer.id',
      'for new_offer in select o.* from public.bf_trade_offers o where o.listing_id=listing.id and o.id<>offer.id'
    );
    definition:=replace(
      definition,
      '    and status in(''pending_seller'',''pending_buyer'') for update loop',
      '    and o.status in(''pending_seller'',''pending_buyer'') for update loop'
    );
  elsif position('from public.bf_trade_escrow e where e.offer_id=offer.id and e.owner_id=offer.buyer_id' in definition)=0
    or position('for offer in select o.* from public.bf_trade_offers o where o.listing_id=listing.id and o.status in(''pending_seller'',''pending_buyer'') for update loop' in definition)=0
    or position('for new_offer in select o.* from public.bf_trade_offers o where o.listing_id=listing.id and o.id<>offer.id' in definition)=0
    or position('    and o.status in(''pending_seller'',''pending_buyer'') for update loop' in definition)=0 then
    raise exception 'Expected Trading Market function version was not found';
  end if;
  if definition<>original then execute definition; end if;
end $$;

commit;
