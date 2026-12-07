begin;

create or replace function public.bf_trade_card_cosmetics_locked(p_owner uuid,p_card uuid)
returns boolean
language sql
stable
security definer
set search_path=public,pg_temp
as $function$
 select p_card is not null and exists(
  select 1 from public.bf_trade_escrow e
  where e.owner_id=p_owner and (
   (e.asset_type='card' and e.asset_id=p_card::text)
   or (e.asset_type='graded_card'
    and coalesce(e.snapshot->>'source_card_id',e.snapshot->>'id')=p_card::text)
  )
 )
$function$;

create or replace function public.bf_trade_card_cosmetic_snapshot(p_owner uuid,p_card uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $function$
declare styles jsonb;item_ids jsonb;outline_key text;
begin
 styles:=coalesce(public.bf_card_cosmetics(p_card),'{}'::jsonb);
 if styles='{}'::jsonb then
  return jsonb_build_object(
   'source_card_id',p_card,'cosmetics','{}'::jsonb,
   'cosmetic_item_ids','[]'::jsonb,'free_outline_key',null
  );
 end if;
 if public.bf_trade_card_cosmetics_locked(p_owner,p_card) then
  raise exception 'This customized card is already committed to another trade';
 end if;
 select coalesce(jsonb_agg(i.id order by i.id),'[]'::jsonb)
  into item_ids
  from public.bf_cosmetic_items i
  where i.user_id=p_owner and i.card_id=p_card;
 select d.key into outline_key
  from public.bf_card_cosmetic_defaults d
  where d.user_id=p_owner and d.card_id=p_card and d.kind='name_outline';
 return jsonb_build_object(
  'source_card_id',p_card,
  'cosmetics',styles,
  'cosmetic_item_ids',item_ids,
  'free_outline_key',outline_key
 );
end
$function$;

create or replace function public.bf_trade_transfer_card_cosmetics(
 p_owner uuid,p_destination uuid,p_source_card uuid,p_target_card uuid,p_snapshot jsonb
)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare item record;ids jsonb:=coalesce(p_snapshot->'cosmetic_item_ids','[]'::jsonb);
 expected_count integer:=0;transferred_count integer:=0;outline_key text;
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
    select value::uuid
    from jsonb_array_elements_text(ids) as saved(value)
   )
  order by i.kind,i.id
  for update
 loop
  update public.bf_cosmetic_items
   set card_id=null
   where user_id=p_destination and card_id=p_target_card
    and kind=item.kind and id<>item.id;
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
$function$;

revoke all on function public.bf_trade_card_cosmetics_locked(uuid,uuid) from public,anon,authenticated;
revoke all on function public.bf_trade_card_cosmetic_snapshot(uuid,uuid) from public,anon,authenticated;
revoke all on function public.bf_trade_transfer_card_cosmetics(uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated;

do $patch$
declare body text;old text;new text;
begin
 body:=pg_get_functiondef('public.bf_cosmetic_move(uuid,uuid)'::regprocedure);
 old:=$a$if item.id is null then raise exception 'You do not own this cosmetic';end if;
 if p_card is not null then$a$;
 new:=$b$if item.id is null then raise exception 'You do not own this cosmetic';end if;
 if public.bf_trade_card_cosmetics_locked(uid,item.card_id)
   or public.bf_trade_card_cosmetics_locked(uid,p_card) then
  raise exception 'Card cosmetics are locked while the card is in a trade';
 end if;
 if p_card is not null then$b$;
 if position(old in body)=0 then raise exception 'Unexpected cosmetic move implementation';end if;
 body:=replace(body,old,new);
 execute body;

 body:=pg_get_functiondef('public.bf_cosmetic_set_free_outline(uuid,text)'::regprocedure);
 old:=$a$if not found then raise exception 'Customize a card you own';end if;
 if p_key is null then$a$;
 new:=$b$if not found then raise exception 'Customize a card you own';end if;
 if public.bf_trade_card_cosmetics_locked(uid,p_card) then
  raise exception 'Card cosmetics are locked while the card is in a trade';
 end if;
 if p_key is null then$b$;
 if position(old in body)=0 then raise exception 'Unexpected free-outline implementation';end if;
 body:=replace(body,old,new);
 execute body;

 body:=pg_get_functiondef('public.bf_trade_hold_bundle(uuid,jsonb,uuid,uuid,boolean)'::regprocedure);
 old:=$a$trophies_out jsonb:='[]';$a$;
 new:=$b$trophies_out jsonb:='[]';cosmetic_snapshot jsonb;$b$;
 if position(old in body)=0 then raise exception 'Unexpected trade-hold declaration';end if;
 body:=replace(body,old,new);

 old:=$a$update public.cards set copies=copies-q where id=c.id;
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity,snapshot)
   values(p_listing,p_offer,uid,'card',c.id::text,q,to_jsonb(c));
  cards_out:=cards_out||jsonb_build_array(jsonb_build_object('id',c.id,'identity',$a$;
 new:=$b$cosmetic_snapshot:=public.bf_trade_card_cosmetic_snapshot(uid,c.id);
  update public.cards set copies=copies-q where id=c.id;
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity,snapshot)
   values(p_listing,p_offer,uid,'card',c.id::text,q,to_jsonb(c)||cosmetic_snapshot);
  cards_out:=cards_out||jsonb_build_array(jsonb_build_object('id',c.id,
   'cosmetics',cosmetic_snapshot->'cosmetics','identity',$b$;
 if position(old in body)=0 then raise exception 'Unexpected standard-card escrow implementation';end if;
 body:=replace(body,old,new);

 old:=$a$  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity,snapshot)
   values(p_listing,p_offer,uid,'graded_card',grade_copy.id::text,1,to_jsonb(c)||jsonb_build_object('grade_copy_id',grade_copy.id,'grade',grade_copy.grade,'grade_created_at',grade_copy.created_at))
   returning id into grade_escrow_id;$a$;
 new:=$b$  cosmetic_snapshot:=public.bf_trade_card_cosmetic_snapshot(uid,c.id);
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity,snapshot)
   values(p_listing,p_offer,uid,'graded_card',grade_copy.id::text,1,
    to_jsonb(c)||jsonb_build_object('grade_copy_id',grade_copy.id,'source_card_id',c.id,
     'grade',grade_copy.grade,'grade_created_at',grade_copy.created_at)||cosmetic_snapshot)
   returning id into grade_escrow_id;$b$;
 if position(old in body)=0 then raise exception 'Unexpected graded-card escrow implementation';end if;
 body:=replace(body,old,new);

 old:=$a$graded_cards_out:=graded_cards_out||jsonb_build_array(jsonb_build_object('id',grade_copy.id,'card_id',c.id,'name',$a$;
 new:=$b$graded_cards_out:=graded_cards_out||jsonb_build_array(jsonb_build_object('id',grade_copy.id,'card_id',c.id,
   'cosmetics',cosmetic_snapshot->'cosmetics','name',$b$;
 if position(old in body)=0 then raise exception 'Unexpected graded-card summary implementation';end if;
 body:=replace(body,old,new);
 execute body;

 body:=pg_get_functiondef('public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure);
 old:=$a$  elsif e.asset_type='card' then
   if not p_accept or dest=e.owner_id then$a$;
 new:=$b$  elsif e.asset_type='card' then
   target_card:=null;
   if not p_accept or dest=e.owner_id then$b$;
 if position(old in body)=0 then raise exception 'Unexpected standard-card settlement implementation';end if;
 body:=replace(body,old,new);

 old:=$a$update public.cards set copies=copies+e.quantity where id=existing.id;$a$;
 new:=$b$update public.cards set copies=copies+e.quantity where id=existing.id;
    target_card:=existing.id;$b$;
 if position(old in body)=0 then raise exception 'Unexpected existing-card settlement implementation';end if;
 body:=replace(body,old,new);

 old:=$a$returning * into newcard;$a$;
 new:=$b$returning * into newcard; target_card:=newcard.id;$b$;
 if position(old in body)=0 then raise exception 'Unexpected new-card settlement implementation';end if;
 body:=replace(body,old,new);

 old:=$a$  elsif e.asset_type='graded_card' then$a$;
 new:=$b$    if p_accept and dest<>e.owner_id then
     perform public.bf_trade_transfer_card_cosmetics(e.owner_id,dest,
      e.asset_id::uuid,target_card,snap);
    end if;
  elsif e.asset_type='graded_card' then$b$;
 if position(old in body)=0 then raise exception 'Unexpected standard-card transfer boundary';end if;
 body:=replace(body,old,new);

 old:=$a$update public.cards set copies=copies-1 where id=source_card.id and owner_id=e.owner_id;
    if not found then raise exception 'The original graded card copy could not be transferred';end if;$a$;
 new:=$b$update public.cards set copies=copies-1 where id=source_card.id and owner_id=e.owner_id;
    if not found then raise exception 'The original graded card copy could not be transferred';end if;
    perform public.bf_trade_transfer_card_cosmetics(e.owner_id,dest,
     source_card.id,target_card,snap);$b$;
 if position(old in body)=0 then raise exception 'Unexpected graded-card settlement implementation';end if;
 body:=replace(body,old,new);
 execute body;
end
$patch$;

notify pgrst,'reload schema';
commit;
