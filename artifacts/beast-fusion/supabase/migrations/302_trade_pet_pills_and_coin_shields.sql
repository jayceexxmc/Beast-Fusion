begin;

alter table public.bf_trade_escrow
  drop constraint if exists bf_trade_escrow_asset_type_check;
alter table public.bf_trade_escrow
  add constraint bf_trade_escrow_asset_type_check
  check (asset_type in ('card','coins','fusion_cell','pet_pill','coin_shield',
    'variant','variant_token','crate','voucher','trophy'));

alter table public.bf_coin_shield_ledger
  drop constraint if exists bf_coin_shield_ledger_delta_check;
alter table public.bf_coin_shield_ledger
  add constraint bf_coin_shield_ledger_delta_check
  check (delta between -100000 and 100000);

create or replace function public.bf_trade_coin_shields_apply(
  p_user uuid, p_event_key text, p_delta integer, p_details jsonb default '{}'::jsonb
) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare inserted boolean; prior_delta integer;
begin
  if p_user is null or p_event_key is null or length(p_event_key) not between 1 and 240
    or p_delta not between -100000 and 100000 or p_delta=0 then
    raise exception 'Invalid Coin Shield trade event';
  end if;
  insert into public.bf_coin_shield_ledger(user_id,event_key,source,delta,details)
    values(p_user,p_event_key,'trade',p_delta,coalesce(p_details,'{}'::jsonb))
    on conflict(user_id,event_key) do nothing;
  inserted:=found;
  if not inserted then
    select delta into prior_delta from public.bf_coin_shield_ledger
     where user_id=p_user and event_key=p_event_key;
    if prior_delta is distinct from p_delta then
      raise exception 'Coin Shield trade event key reused';
    end if;
    return;
  end if;
  if p_delta>0 then
    insert into public.bf_coin_shields(user_id,balance,updated_at)
      values(p_user,p_delta,clock_timestamp())
      on conflict(user_id) do update
        set balance=public.bf_coin_shields.balance+excluded.balance,
            updated_at=clock_timestamp();
  else
    update public.bf_coin_shields
       set balance=balance+p_delta,updated_at=clock_timestamp()
     where user_id=p_user and balance>=-p_delta;
    if not found then raise exception 'Coin Shield balance changed';end if;
  end if;
end
$function$;
revoke all on function public.bf_trade_coin_shields_apply(uuid,text,integer,jsonb) from public,anon,authenticated;

do $migration$
declare
  definition text;
  old_fragment text;
  new_fragment text;
begin
  definition:=pg_get_functiondef('public.bf_trade_hold_bundle(uuid,jsonb,uuid,uuid,boolean)'::regprocedure);
  old_fragment:=$old$coins integer;cells integer;tokens integer;cards_out jsonb:='[]';variants_out jsonb:='[]';crates_out jsonb:='[]';vouchers_out jsonb:='[]';trophies_out jsonb:='[]';$old$;
  new_fragment:=$new$coins integer;cells integer;tokens integer;pill_qty integer;shield_qty integer;cards_out jsonb:='[]';variants_out jsonb:='[]';crates_out jsonb:='[]';vouchers_out jsonb:='[]';trophies_out jsonb:='[]';$new$;
  if position(old_fragment in definition)=0 then raise exception 'Could not locate trade bundle declarations';end if;
  definition:=replace(definition,old_fragment,new_fragment);

  old_fragment:=$old$b-ARRAY['cards','coins','cells','variants','variant_tokens','crates','vouchers','trophies']<>'{}'::jsonb$old$;
  new_fragment:=$new$b-ARRAY['cards','coins','cells','pet_pills','coin_shields','variants','variant_tokens','crates','vouchers','trophies']<>'{}'::jsonb$new$;
  if position(old_fragment in definition)=0 then raise exception 'Could not locate allowed trade bundle fields';end if;
  definition:=replace(definition,old_fragment,new_fragment);

  old_fragment:=$old$if coalesce(b->>'coins','0')!~'^[0-9]{1,7}$' or coalesce(b->>'cells','0')!~'^[0-9]{1,6}$'
   or coalesce(b->>'variant_tokens','0')!~'^[0-9]{1,6}$' then raise exception 'Trade quantities must be whole nonnegative numbers';end if;$old$;
  new_fragment:=$new$if coalesce(b->>'coins','0')!~'^[0-9]{1,7}$' or coalesce(b->>'cells','0')!~'^[0-9]{1,6}$'
   or coalesce(b->>'pet_pills','0')!~'^[0-9]{1,6}$' or coalesce(b->>'coin_shields','0')!~'^[0-9]{1,6}$'
   or coalesce(b->>'variant_tokens','0')!~'^[0-9]{1,6}$' then raise exception 'Trade quantities must be whole nonnegative numbers';end if;$new$;
  if position(old_fragment in definition)=0 then raise exception 'Could not locate trade bundle quantity validation';end if;
  definition:=replace(definition,old_fragment,new_fragment);

  old_fragment:=$old$coins:=coalesce((b->>'coins')::integer,0);cells:=coalesce((b->>'cells')::integer,0);tokens:=coalesce((b->>'variant_tokens')::integer,0);
 if coins>1000000 or cells>100000 or tokens>100000 then raise exception 'Trade amount exceeds the allowed limit';end if;$old$;
  new_fragment:=$new$coins:=coalesce((b->>'coins')::integer,0);cells:=coalesce((b->>'cells')::integer,0);
 pill_qty:=coalesce((b->>'pet_pills')::integer,0);shield_qty:=coalesce((b->>'coin_shields')::integer,0);
 tokens:=coalesce((b->>'variant_tokens')::integer,0);
 if coins>1000000 or cells>100000 or pill_qty>100000 or shield_qty>100000 or tokens>100000 then
  raise exception 'Trade amount exceeds the allowed limit';end if;$new$;
  if position(old_fragment in definition)=0 then raise exception 'Could not locate trade bundle amount limits';end if;
  definition:=replace(definition,old_fragment,new_fragment);

  old_fragment:=$old$if cells>0 then
  update public.bf_care_wallets set fusion_cells=fusion_cells-cells where user_id=uid and fusion_cells>=cells;
  if not found then raise exception 'Not enough Fusion Cells to escrow this offer';end if;
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity)
   values(p_listing,p_offer,uid,'fusion_cell','cells',cells);
 end if;$old$;
  new_fragment:=$new$if cells>0 then
  update public.bf_care_wallets set fusion_cells=fusion_cells-cells where user_id=uid and fusion_cells>=cells;
  if not found then raise exception 'Not enough Fusion Cells to escrow this offer';end if;
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity)
   values(p_listing,p_offer,uid,'fusion_cell','cells',cells);
 end if;
 if pill_qty>0 then
  update public.bf_care_wallets w set pet_pills=w.pet_pills-pill_qty
   where w.user_id=uid and w.pet_pills>=pill_qty;
  if not found then raise exception 'Not enough Pet Pills to escrow this offer';end if;
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity)
   values(p_listing,p_offer,uid,'pet_pill','pills',pill_qty);
 end if;
 if shield_qty>0 then
  perform public.bf_trade_coin_shields_apply(uid,
   'trade:escrow:'||coalesce(p_listing,p_offer)::text||':'||uid::text||':'||gen_random_uuid()::text,
   -shield_qty,jsonb_build_object('listing_id',p_listing,'offer_id',p_offer,'action','escrow'));
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity)
   values(p_listing,p_offer,uid,'coin_shield','shields',shield_qty);
 end if;$new$;
  if position(old_fragment in definition)=0 then raise exception 'Could not locate Fusion Cell escrow block';end if;
  definition:=replace(definition,old_fragment,new_fragment);

  old_fragment:=$old$return jsonb_build_object('coins',coins,'cells',cells,'variant_tokens',tokens,
  'cards',cards_out,'variants',variants_out,'crates',crates_out,'vouchers',vouchers_out,'trophies',trophies_out);$old$;
  new_fragment:=$new$return jsonb_build_object('coins',coins,'cells',cells,'pet_pills',pill_qty,'coin_shields',shield_qty,'variant_tokens',tokens,
  'cards',cards_out,'variants',variants_out,'crates',crates_out,'vouchers',vouchers_out,'trophies',trophies_out);$new$;
  if position(old_fragment in definition)=0 then raise exception 'Could not locate trade bundle response';end if;
  execute replace(definition,old_fragment,new_fragment);
end
$migration$;

do $migration$
declare
  definition text;
  old_fragment text;
  new_fragment text;
begin
  definition:=pg_get_functiondef('public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure);
  old_fragment:=$old$v_id uuid;target_card uuid;xp_suppressed text;$old$;
  new_fragment:=$new$v_id uuid;target_card uuid;xp_suppressed text;$new$;
  if position(old_fragment in definition)=0 then raise exception 'Could not locate settlement declaration';end if;
  definition:=replace(definition,old_fragment,new_fragment);

  old_fragment:=$old$elsif e.asset_type='fusion_cell' then
   insert into public.bf_care_wallets(user_id) values(dest) on conflict do nothing;
   update public.bf_care_wallets set fusion_cells=fusion_cells+e.quantity where user_id=dest;
  elsif e.asset_type='variant_token' then$old$;
  new_fragment:=$new$elsif e.asset_type='fusion_cell' then
   insert into public.bf_care_wallets(user_id) values(dest) on conflict do nothing;
   update public.bf_care_wallets set fusion_cells=fusion_cells+e.quantity where user_id=dest;
  elsif e.asset_type='pet_pill' then
   insert into public.bf_care_wallets(user_id) values(dest) on conflict do nothing;
   update public.bf_care_wallets set pet_pills=pet_pills+e.quantity where user_id=dest;
  elsif e.asset_type='coin_shield' then
   perform public.bf_trade_coin_shields_apply(dest,
    'trade:settle:'||e.id::text,e.quantity,
    jsonb_build_object('listing_id',p_listing,'offer_id',p_offer,
     'action',case when p_accept then 'transfer_received' else 'escrow_returned' end));
  elsif e.asset_type='variant_token' then$new$;
  if position(old_fragment in definition)=0 then raise exception 'Could not locate settlement currency branches';end if;
  execute replace(definition,old_fragment,new_fragment);
end
$migration$;

do $migration$
declare
  definition text;
  old_fragment text;
  new_fragment text;
begin
  definition:=pg_get_functiondef('public.bf_trade_market_state_unchecked()'::regprocedure);
  old_fragment:=$old$'cells',coalesce((select fusion_cells from public.bf_care_wallets where user_id=uid),0),
  'variant_tokens',coalesce((select variant_tokens from public.bf_ranked_inventory where user_id=uid),0),$old$;
  new_fragment:=$new$'cells',coalesce((select fusion_cells from public.bf_care_wallets where user_id=uid),0),
  'pet_pills',coalesce((select pet_pills from public.bf_care_wallets where user_id=uid),0),
  'coin_shields',coalesce((select balance from public.bf_coin_shields where user_id=uid),0),
  'variant_tokens',coalesce((select variant_tokens from public.bf_ranked_inventory where user_id=uid),0),$new$;
  if position(old_fragment in definition)=0 then raise exception 'Could not locate Trading Market inventory resources';end if;
  execute replace(definition,old_fragment,new_fragment);
end
$migration$;

commit;
