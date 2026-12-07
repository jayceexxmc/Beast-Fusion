begin;

create unique index if not exists bf_inbox_trade_delivery_once
  on public.bf_inbox_messages (target_id, (request_payload->>'offer_id'))
  where audience='player' and request_payload->>'kind'='trade_delivery';

create or replace function public.bf_trade_delivery_gifts(
  p_listing uuid,
  p_offer uuid,
  p_recipient uuid
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  listing public.bf_trade_listings;
  offer public.bf_trade_offers;
  e record;
  gifts jsonb:='[]'::jsonb;
  gift jsonb;
  item_name text;
  standard_quantity integer;
  invaluable_quantity integer;
  monochrome_quantity integer;
begin
  select * into listing from public.bf_trade_listings where id=p_listing;
  select * into offer from public.bf_trade_offers where id=p_offer;
  if listing.id is null or offer.id is null or offer.listing_id<>listing.id
    or listing.status<>'completed' or listing.accepted_offer_id<>offer.id
    or offer.status<>'accepted' then
    raise exception 'This trade is not ready to claim';
  end if;
  if p_recipient not in (listing.seller_id,offer.buyer_id) then
    raise exception 'You are not a participant in this trade';
  end if;

  for e in
    select escrow.*
    from public.bf_trade_escrow escrow
    where
      (escrow.listing_id=p_listing and p_recipient=listing.buyer_id)
      or
      (escrow.offer_id=p_offer and (
        (escrow.owner_id=offer.buyer_id and p_recipient=offer.seller_id)
        or (escrow.owner_id=offer.seller_id and p_recipient=offer.buyer_id)
      ))
    order by escrow.created_at,escrow.id
  loop
    if e.asset_type='coins' then
      gift:=jsonb_build_object('kind','coins','quantity',e.quantity,'name','Coins');
      gifts:=gifts||jsonb_build_array(gift);
    elsif e.asset_type='fusion_cell' then
      gift:=jsonb_build_object('kind','fusion_cells','quantity',e.quantity,'name','Fusion Cells');
      gifts:=gifts||jsonb_build_array(gift);
    elsif e.asset_type='pet_pill' then
      gift:=jsonb_build_object('kind','pet_pills','quantity',e.quantity,'name','Pet Pills');
      gifts:=gifts||jsonb_build_array(gift);
    elsif e.asset_type='coin_shield' then
      gift:=jsonb_build_object('kind','coin_shields','quantity',e.quantity,'name','Coin Shields');
      gifts:=gifts||jsonb_build_array(gift);
    elsif e.asset_type='variant_token' then
      gift:=jsonb_build_object('kind','variant_tokens','quantity',e.quantity,'name','Variant Tokens');
      gifts:=gifts||jsonb_build_array(gift);
    elsif e.asset_type='crate' then
      if e.asset_id='unique' then
        item_name:='Unique Crate';
      elsif e.asset_id='mythic_plus' then
        item_name:='Mythic+ Crate';
      else
        select crate.name into item_name from public.bf_crate_types crate where crate.key=e.asset_id;
        if item_name is null then raise exception 'A crate in this trade is no longer available'; end if;
      end if;
      gift:=jsonb_build_object('kind','crate','key',e.asset_id,'quantity',e.quantity,'name',item_name);
      gifts:=gifts||jsonb_build_array(gift);
    elsif e.asset_type='card' then
      gift:=jsonb_strip_nulls(jsonb_build_object(
        'kind','card',
        'key',nullif(e.snapshot->>'source_catalog_id',''),
        'quantity',e.quantity,
        'name',coalesce(nullif(e.snapshot->>'shared_name',''),nullif(e.snapshot->>'name',''),'Card'),
        'finish',case
          when coalesce((e.snapshot->>'is_golden')::boolean,false) then 'golden'
          when coalesce((e.snapshot->>'is_monochrome')::boolean,false) then 'monochrome'
          else 'standard'
        end
      ));
      gifts:=gifts||jsonb_build_array(gift);
    elsif e.asset_type='variant' then
      select jsonb_build_object(
        'kind','variant',
        'key',variant.id,
        'quantity',e.quantity,
        'name',coalesce(public.bf_variant_parent(variant.parent_identity),'Card')||' · '||variant.label
      ) into gift
      from public.bf_card_variants variant
      where variant.id=e.asset_id::uuid;
      if gift is null then raise exception 'A variant in this trade is no longer available'; end if;
      gifts:=gifts||jsonb_build_array(gift);
    elsif e.asset_type='voucher' then
      if not exists(select 1 from public.bf_ranked_custom_requests where id=e.asset_id::uuid) then
        raise exception 'A custom-card voucher in this trade is no longer available';
      end if;
      gift:=jsonb_build_object(
        'kind','custom_voucher','key',e.asset_id,'quantity',e.quantity,'name','Custom-card voucher'
      );
      gifts:=gifts||jsonb_build_array(gift);
    elsif e.asset_type='trophy' then
      select trophy.name into item_name
      from public.bf_trophy_catalog trophy where trophy.id=e.asset_id::uuid;
      if item_name is null then raise exception 'A trophy in this trade is no longer available'; end if;
      invaluable_quantity:=coalesce((e.snapshot->>'invaluable_quantity')::integer,0);
      monochrome_quantity:=coalesce((e.snapshot->>'monochrome_quantity')::integer,0);
      standard_quantity:=greatest(e.quantity-invaluable_quantity-monochrome_quantity,0);
      if standard_quantity>0 then
        gifts:=gifts||jsonb_build_array(jsonb_build_object(
          'kind','trophy','key',e.asset_id,'quantity',standard_quantity,'name',item_name,'form','standard'
        ));
      end if;
      if invaluable_quantity>0 then
        gifts:=gifts||jsonb_build_array(jsonb_build_object(
          'kind','trophy','key',e.asset_id,'quantity',invaluable_quantity,'name',item_name,'form','invaluable'
        ));
      end if;
      if monochrome_quantity>0 then
        gifts:=gifts||jsonb_build_array(jsonb_build_object(
          'kind','trophy','key',e.asset_id,'quantity',monochrome_quantity,'name',item_name,'form','monochrome'
        ));
      end if;
    else
      raise exception 'A trade item cannot be shown in the Inbox yet';
    end if;
  end loop;
  return gifts;
end
$$;

create or replace function public.bf_trade_create_delivery_messages(
  p_listing uuid,
  p_offer uuid,
  p_actor uuid
)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  listing public.bf_trade_listings;
  offer public.bf_trade_offers;
  recipient uuid;
  gifts jsonb;
  request_key uuid;
  message_id uuid;
  message_title text;
  message_body text;
begin
  select * into listing from public.bf_trade_listings where id=p_listing;
  select * into offer from public.bf_trade_offers where id=p_offer;
  if listing.id is null or offer.id is null or offer.listing_id<>listing.id
    or listing.status<>'completed' or listing.accepted_offer_id<>offer.id
    or offer.status<>'accepted' then
    raise exception 'Cannot create Inbox messages for an incomplete trade';
  end if;
  if p_actor not in (listing.seller_id,offer.buyer_id) then
    raise exception 'Only a trade participant can complete this trade';
  end if;

  foreach recipient in array array[listing.seller_id,offer.buyer_id] loop
    gifts:=public.bf_trade_delivery_gifts(listing.id,offer.id,recipient);
    request_key:=md5('beast-fusion:trade-delivery:'||offer.id::text||':'||recipient::text)::uuid;
    if jsonb_array_length(gifts)>0 then
      message_title:='Trade completed — items ready to claim';
      message_body:='Your items from the completed Trading Market trade are ready to claim below. They will be added to your account when you claim this message.';
    else
      message_title:='Trade completed';
      message_body:='The Trading Market trade is complete. You did not receive items to claim in this trade.';
    end if;

    insert into public.bf_inbox_messages(
      sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload
    )
    values(
      null,'Trading Market',request_key,'player',recipient,message_title,message_body,gifts,
      jsonb_build_object('kind','trade_delivery','listing_id',listing.id,'offer_id',offer.id,'recipient_id',recipient)
    )
    on conflict do nothing
    returning id into message_id;

    if message_id is null then
      select message.id into message_id
      from public.bf_inbox_messages message
      where message.audience='player' and message.target_id=recipient
        and message.request_payload->>'kind'='trade_delivery'
        and message.request_payload->>'offer_id'=offer.id::text;
    end if;
    if message_id is null then raise exception 'Could not create a trade Inbox message'; end if;
    insert into public.bf_inbox_recipients(user_id,message_id)
    values(recipient,message_id)
    on conflict do nothing;
  end loop;
end
$$;

create or replace function public.bf_trade_claim_delivery(
  p_message uuid,
  p_user uuid
)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  message public.bf_inbox_messages;
  recipient public.bf_inbox_recipients;
  listing public.bf_trade_listings;
  offer public.bf_trade_offers;
  other_owner uuid;
begin
  if auth.uid() is distinct from p_user then raise exception 'Sign in to claim this trade'; end if;
  select * into message from public.bf_inbox_messages where id=p_message for update;
  if message.id is null or message.sender_id is not null or message.sender_name<>'Trading Market'
    or message.audience<>'player' or message.target_id<>p_user
    or message.request_payload->>'kind'<>'trade_delivery'
    or message.request_id<>md5(
      'beast-fusion:trade-delivery:'||
      (message.request_payload->>'offer_id')||':'||p_user::text
    )::uuid then
    raise exception 'This is not a valid trade delivery';
  end if;
  select * into recipient from public.bf_inbox_recipients
  where message_id=p_message and user_id=p_user for update;
  if recipient.message_id is null or recipient.claimed_at is not null then
    raise exception 'This trade message has already been claimed';
  end if;

  select * into offer from public.bf_trade_offers
  where id=(message.request_payload->>'offer_id')::uuid for update;
  select * into listing from public.bf_trade_listings
  where id=(message.request_payload->>'listing_id')::uuid for update;
  if listing.id is null or offer.id is null or offer.listing_id<>listing.id
    or listing.status<>'completed' or listing.accepted_offer_id<>offer.id
    or offer.status<>'accepted'
    or p_user not in (listing.seller_id,offer.buyer_id)
    or message.request_payload->>'recipient_id'<>p_user::text then
    raise exception 'This trade is not ready to claim';
  end if;

  if message.gifts is distinct from public.bf_trade_delivery_gifts(listing.id,offer.id,p_user) then
    raise exception 'The trade items changed. Refresh the Inbox before claiming';
  end if;
  if jsonb_array_length(message.gifts)=0 then return; end if;

  other_owner:=case when p_user=offer.buyer_id then offer.seller_id else offer.buyer_id end;
  perform public.bf_trade_settle(listing.id,offer.id,true,other_owner);
end
$$;

revoke all on function public.bf_trade_delivery_gifts(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.bf_trade_create_delivery_messages(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.bf_trade_claim_delivery(uuid,uuid) from public,anon,authenticated;

do $patch_trade_completion$
declare
  definition text;
  old_completion text:= $old$
   perform public.bf_trade_settle(listing.id,offer.id,true,null);
   update public.bf_trade_offers set status='accepted',updated_at=clock_timestamp(),settled_at=clock_timestamp() where id=offer.id;
$old$;
  new_completion text:= $new$
   update public.bf_trade_offers set status='accepted',updated_at=clock_timestamp(),settled_at=clock_timestamp() where id=offer.id;
   perform public.bf_trade_create_delivery_messages(listing.id,offer.id,uid);
$new$;
  old_message text:='Trade completed. Both players’ items were transferred.';
  new_message text:='Trade completed. Items are waiting in each player’s Inbox to claim.';
begin
  definition:=pg_get_functiondef('public.bf_trade_market_action_unchecked(text,jsonb)'::regprocedure);
  if position('bf_trade_create_delivery_messages(listing.id,offer.id,uid)' in definition)>0 then
    return;
  end if;
  if position(old_completion in definition)=0 then
    raise exception 'Could not find the current trade-completion settlement block';
  end if;
  definition:=replace(definition,old_completion,new_completion);
  if position(old_message in definition)=0 then
    raise exception 'Could not find the current trade-completion response';
  end if;
  definition:=replace(definition,old_message,new_message);
  execute definition;
end
$patch_trade_completion$;

do $patch_inbox_trade_claim$
declare
  definition text;
  old_loop text:='for g in select value from jsonb_array_elements(m.gifts) loop';
  new_branch text:= $branch$
  if m.request_payload->>'kind'='trade_delivery' then
   perform public.bf_trade_claim_delivery(p_message,uid);
   result:=jsonb_build_object(
    'gifts',(select coalesce(jsonb_agg(x.value-'template'),'[]') from jsonb_array_elements(m.gifts)x),
    'openings',openings,'stored_crates',stored_crates,'already_applied',false,'trade_delivery',true
   );
   update public.bf_inbox_recipients set claimed_at=clock_timestamp(),
    read_at=coalesce(read_at,clock_timestamp()),rewards=result
    where user_id=uid and message_id=p_message;
   return result;
  end if;
$branch$;
begin
  definition:=pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
  if position('bf_trade_claim_delivery(p_message,uid)' in definition)>0 then
    return;
  end if;
  if position(old_loop in definition)=0 then
    raise exception 'Could not find the current Inbox gift-claim loop';
  end if;
  execute replace(definition,old_loop,new_branch||old_loop);
end
$patch_inbox_trade_claim$;

commit;
