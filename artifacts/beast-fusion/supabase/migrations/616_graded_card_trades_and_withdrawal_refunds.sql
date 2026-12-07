begin;

do $migration$
declare
  definition text;
  old_fragment text;
  new_fragment text;
begin
  definition:=pg_get_functiondef('public.bf_trade_market_state_unchecked()'::regprocedure);
  old_fragment:=$old$card.copies - 1 - (
     select count(*)::integer
     from public.bf_card_grades escrowed_grade
     where escrowed_grade.card_id=card.id
       and escrowed_grade.owner_id=uid
       and escrowed_grade.trade_escrow_id is not null
   )$old$;
  new_fragment:=$new$card.copies - (
     select count(*)::integer
     from public.bf_card_grades escrowed_grade
     where escrowed_grade.card_id=card.id
       and escrowed_grade.owner_id=uid
       and escrowed_grade.trade_escrow_id is not null
   )$new$;
  if position(new_fragment in definition)=0 then
    if position(old_fragment in definition)=0 then
      raise exception 'Could not locate the graded-card availability calculation';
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
  definition:=pg_get_functiondef('public.bf_trade_hold_bundle(uuid,jsonb,uuid,uuid,boolean)'::regprocedure);
  old_fragment:=$old$if c.copies-grade_escrow_count<=1 then raise exception 'Keep at least one copy of every card in your collection';end if;$old$;
  new_fragment:=$new$if c.copies-grade_escrow_count<1 then raise exception 'This graded card no longer has an available copy';end if;$new$;
  if position(new_fragment in definition)=0 then
    if position(old_fragment in definition)=0 then
      raise exception 'Could not locate the graded-card escrow availability check';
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
  definition:=pg_get_functiondef('public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure);
  old_fragment:=$old$if source_card.id is null or source_card.copies<=1 then raise exception 'Keep one copy in your collection before trading a graded card';end if;$old$;
  new_fragment:=$new$if source_card.id is null or source_card.copies<1 then raise exception 'The graded card record is no longer available';end if;$new$;
  if position(new_fragment in definition)=0 then
    if position(old_fragment in definition)=0 then
      raise exception 'Could not locate the graded-card settlement copy check';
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
  definition:=pg_get_functiondef('public.bf_trade_market_action_unchecked(text,jsonb)'::regprocedure);
  old_fragment:=$old$  for offer in select o.* from public.bf_trade_offers o where o.listing_id=listing.id and o.status in('pending_seller','pending_buyer') for update loop
   perform public.bf_trade_settle(null,offer.id,false,null);
   update public.bf_trade_offers set status='cancelled',updated_at=clock_timestamp(),settled_at=clock_timestamp() where id=offer.id;
  end loop;
  update public.bf_trade_listings set status='withdrawn',updated_at=clock_timestamp() where id=listing.id;
  result:=jsonb_build_object('listing_id',listing.id,'message','Listing removed and its items returned.');$old$;
  new_fragment:=$new$  for offer in select o.* from public.bf_trade_offers o where o.listing_id=listing.id and o.status in('pending_seller','pending_buyer') for update loop
   perform public.bf_trade_settle(null,offer.id,false,null);
   if exists(select 1 from public.bf_trade_escrow escrowed_offer where escrowed_offer.offer_id=offer.id) then
    raise exception 'An offer could not be refunded, so the listing was not withdrawn';
   end if;
   update public.bf_trade_offers set status='cancelled',updated_at=clock_timestamp(),settled_at=clock_timestamp() where id=offer.id;
  end loop;
  if exists(select 1 from public.bf_trade_escrow listing_escrow where listing_escrow.listing_id=listing.id) then
   raise exception 'Listing items could not be returned, so the listing was not withdrawn';
  end if;
  if exists(select 1 from public.bf_trade_offers pending_offer where pending_offer.listing_id=listing.id and pending_offer.status in('pending_seller','pending_buyer')) then
   raise exception 'An offer could not be cancelled, so the listing was not withdrawn';
  end if;
  update public.bf_trade_listings set status='withdrawn',updated_at=clock_timestamp() where id=listing.id;
  result:=jsonb_build_object('listing_id',listing.id,'message','Listing removed. Escrowed items were returned and pending offers were cancelled and refunded.');$new$;
  if position(new_fragment in definition)=0 then
    if position(old_fragment in definition)=0 then
      raise exception 'Could not locate the listing-withdrawal refund sequence';
    end if;
    definition:=replace(definition,old_fragment,new_fragment);
  end if;
  execute definition;
end
$migration$;

commit;
