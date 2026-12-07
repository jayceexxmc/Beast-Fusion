begin;

do $migration$
declare
  definition text;
  old_fragment text;
  new_fragment text;
begin
  definition:=pg_get_functiondef('public.bf_trade_market_action_unchecked(text,jsonb)'::regprocedure);
  old_fragment:=$old$if exists(select 1 from public.bf_trade_escrow where offer_id=offer.id) then
    raise exception 'An offer could not be refunded, so the listing was not withdrawn';
   end if;
   update public.bf_trade_offers set status='cancelled',updated_at=clock_timestamp(),settled_at=clock_timestamp() where id=offer.id;
  end loop;
  if exists(select 1 from public.bf_trade_escrow where listing_id=listing.id) then
   raise exception 'Listing items could not be returned, so the listing was not withdrawn';
  end if;
  if exists(select 1 from public.bf_trade_offers where listing_id=listing.id and status in('pending_seller','pending_buyer')) then
   raise exception 'An offer could not be cancelled, so the listing was not withdrawn';
  end if;$old$;
  new_fragment:=$new$if exists(select 1 from public.bf_trade_escrow escrowed_offer where escrowed_offer.offer_id=offer.id) then
    raise exception 'An offer could not be refunded, so the listing was not withdrawn';
   end if;
   update public.bf_trade_offers set status='cancelled',updated_at=clock_timestamp(),settled_at=clock_timestamp() where id=offer.id;
  end loop;
  if exists(select 1 from public.bf_trade_escrow listing_escrow where listing_escrow.listing_id=listing.id) then
   raise exception 'Listing items could not be returned, so the listing was not withdrawn';
  end if;
  if exists(select 1 from public.bf_trade_offers pending_offer where pending_offer.listing_id=listing.id and pending_offer.status in('pending_seller','pending_buyer')) then
   raise exception 'An offer could not be cancelled, so the listing was not withdrawn';
  end if;$new$;
  if position(new_fragment in definition)=0 then
    if position(old_fragment in definition)=0 then
      raise exception 'Could not locate the listing-withdrawal refund checks';
    end if;
    definition:=replace(definition,old_fragment,new_fragment);
  end if;
  execute definition;
end
$migration$;

commit;
