begin;

-- Admin support gifts are recorded separately from paid Whop orders. The
-- product price remains metadata for the matching store offer; no checkout or
-- payment receipt is created for an admin gift.
alter table public.bf_store_orders
  add column if not exists source text not null default 'whop',
  add column if not exists gift_message_id uuid references public.bf_inbox_messages(id) on delete restrict,
  add column if not exists gift_index integer;

alter table public.bf_store_orders
  drop constraint if exists bf_store_orders_source_check,
  drop constraint if exists bf_store_orders_gift_source_check;
alter table public.bf_store_orders
  add constraint bf_store_orders_source_check check (source in ('whop','admin_gift')),
  add constraint bf_store_orders_gift_source_check check (
    (source='whop' and gift_message_id is null and gift_index is null)
    or (source='admin_gift' and gift_message_id is not null and gift_index between 1 and 8)
  );

create unique index if not exists bf_store_admin_gift_item_uq
  on public.bf_store_orders(user_id,gift_message_id,gift_index)
  where source='admin_gift';

create or replace function public.bf_admin_shop_item_label(p_sku text)
returns text language sql immutable parallel safe set search_path=public,pg_temp as $$
  select case p_sku
    when 'coins-20000' then '20,000 coins'
    when 'custom-voucher' then 'Custom-card voucher'
    when 'fusion-cells-5' then '5 Fusion Cells'
    when 'fusion-cells-20' then '20 Fusion Cells'
    when 'fusion-cells-50' then '50 Fusion Cells'
    when 'coin-shield-1' then '1 Coin Shield'
    when 'coin-shield-3' then '3 Coin Shields'
    when 'coin-shield-10' then '10 Coin Shields'
    when 'supporter-30' then '30-day Supporter Pack'
    when 'mythic-fusion' then 'Undiscovered Triple-Element Mythic Fusion'
    when 'devotional-pack-30' then '30 Day Devotional Generator Pack'
    when 'daily-spin-paid' then 'Additional daily spinner spin'
    when 'cloudflare-art-retries' then 'Cloudflare Art Retry Pack'
    else null
  end
$$;

create function public.bf_admin_shop_gift_grant(
  p_user uuid,p_message uuid,p_gift_index integer,p_sku text,p_quantity integer
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  sender uuid;
  message_title text;
  gift jsonb;
  request uuid;
  order_row public.bf_store_orders;
  unit_price integer;
  base_amount integer;
  bonus integer:=0;
  amount integer;
  balance bigint;
  voucher_ids uuid[]:='{}'::uuid[];
  voucher_id uuid;
  item_index integer;
  spin_rewards jsonb:='[]'::jsonb;
  spin_reward jsonb;
  item_result jsonb;
  added integer;
  previous_gift_order text;
begin
  if p_user is null or auth.uid() is distinct from p_user then
    raise exception 'Shop support gifts can only be claimed by their recipient';
  end if;
  if p_message is null or p_gift_index not between 1 and 8
    or p_quantity not between 1 and 10
    or public.bf_admin_shop_item_label(p_sku) is null then
    raise exception 'Invalid shop gift';
  end if;

  select m.sender_id,m.title,g.value
    into sender,message_title,gift
  from public.bf_inbox_messages m
  join public.bf_inbox_recipients r on r.message_id=m.id and r.user_id=p_user
  join public.bf_admin_users a on a.user_id=m.sender_id
  cross join lateral jsonb_array_elements(m.gifts) with ordinality as g(value,ord)
  where m.id=p_message and g.ord=p_gift_index;
  if sender is null or gift->>'kind'<>'shop_item'
    or gift->>'key' is distinct from p_sku
    or (gift->>'quantity')::integer is distinct from p_quantity then
    raise exception 'Shop gift does not match this Inbox message';
  end if;

  if p_sku in ('supporter-30','mythic-fusion','devotional-pack-30') and p_quantity<>1 then
    raise exception 'This shop offer can only be gifted one at a time';
  end if;
  if p_sku in ('supporter-30','mythic-fusion')
    and not public.bf_triple_mythic_fusion_available() then
    raise exception 'No undiscovered triple-Mythic fusion is available for this shop gift right now';
  end if;

  unit_price:=case p_sku
    when 'coins-20000' then 500
    when 'custom-voucher' then 500
    when 'fusion-cells-5' then 100
    when 'fusion-cells-20' then 300
    when 'fusion-cells-50' then 500
    when 'coin-shield-1' then 100
    when 'coin-shield-3' then 200
    when 'coin-shield-10' then 500
    when 'supporter-30' then 500
    when 'mythic-fusion' then 200
    when 'devotional-pack-30' then 1000
    when 'daily-spin-paid' then 100
    when 'cloudflare-art-retries' then 100
  end;
  request:=md5('admin-shop-gift:'||p_user::text||':'||p_message::text||':'||p_gift_index::text)::uuid;

  insert into public.bf_store_orders(
    user_id,request_id,sku,quantity,price_cents,plan_id,status,result,fulfilled_at,
    source,gift_message_id,gift_index
  )
  values(
    p_user,request,p_sku,p_quantity,unit_price*p_quantity,'admin-gift','fulfilled',
    jsonb_build_object('admin_gift',true,'message_id',p_message,'gift_index',p_gift_index),
    clock_timestamp(),'admin_gift',p_message,p_gift_index
  )
  on conflict(user_id,request_id) do nothing;

  select * into order_row from public.bf_store_orders
  where user_id=p_user and request_id=request for update;
  if not found or order_row.source<>'admin_gift'
    or order_row.gift_message_id is distinct from p_message
    or order_row.gift_index is distinct from p_gift_index
    or order_row.sku is distinct from p_sku
    or order_row.quantity is distinct from p_quantity then
    raise exception 'Shop gift receipt could not be verified';
  end if;
  if order_row.result ? 'admin_gift_complete' then
    return order_row.result->'admin_gift_receipt';
  end if;

  if p_sku='coins-20000' then
    base_amount:=20000*p_quantity;
    bonus:=round(base_amount::numeric*least(25,5*(p_quantity-1))/100)::integer;
    amount:=base_amount+bonus;
    perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user::text,0));
    insert into public.bf_wallets(user_id) values(p_user) on conflict do nothing;
    perform 1 from public.bf_wallets where user_id=p_user for update;
    insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(p_user,'admin-shop-gift:'||order_row.id::text,'paid_store',amount,
      jsonb_build_object('store_sku',p_sku,'order_id',order_row.id,'inbox_message_id',p_message,
        'base_coins',base_amount,'bonus_coins',bonus))
    on conflict do nothing;
    get diagnostics added=row_count;
    if added=1 then
      update public.bf_wallets w set balance=w.balance+amount,updated_at=clock_timestamp()
      where w.user_id=p_user;
    end if;
    select w.balance into balance from public.bf_wallets w where w.user_id=p_user;
    item_result:=jsonb_build_object('coins',amount,'base_coins',base_amount,'bonus_coins',bonus,'balance',balance);

  elsif p_sku='custom-voucher' then
    for item_index in 1..p_quantity loop
      insert into public.bf_ranked_custom_requests(user_id,month,source,order_id,order_item_index)
      values(p_user,null,'paid',order_row.id,item_index) returning id into voucher_id;
      voucher_ids:=array_append(voucher_ids,voucher_id);
    end loop;
    item_result:=case when p_quantity=1 then jsonb_build_object('voucher_id',voucher_ids[1])
      else jsonb_build_object('voucher_ids',to_jsonb(voucher_ids)) end;

  elsif p_sku in ('fusion-cells-5','fusion-cells-20','fusion-cells-50') then
    base_amount:=(case p_sku when 'fusion-cells-5' then 5 when 'fusion-cells-20' then 20 else 50 end)*p_quantity;
    bonus:=case when p_quantity>=7 then 5 when p_quantity>=4 then 3 when p_quantity>=2 then 1 else 0 end;
    amount:=base_amount+bonus;
    insert into public.bf_care_wallets(user_id) values(p_user) on conflict do nothing;
    update public.bf_care_wallets set fusion_cells=fusion_cells+amount
    where user_id=p_user returning fusion_cells into balance;
    item_result:=jsonb_build_object('fusion_cells',amount,'base_fusion_cells',base_amount,
      'bonus_fusion_cells',bonus,'balance',balance);

  elsif p_sku in ('coin-shield-1','coin-shield-3','coin-shield-10') then
    base_amount:=(case p_sku when 'coin-shield-1' then 1 when 'coin-shield-3' then 3 else 10 end)*p_quantity;
    bonus:=case when p_quantity>=7 then 5 when p_quantity>=4 then 3 when p_quantity>=2 then 1 else 0 end;
    amount:=base_amount+bonus;
    perform public.bf_coin_shield_record(p_user,'admin-shop-gift:'||order_row.id::text,
      'admin_shop_gift',amount,jsonb_build_object('store_sku',p_sku,'order_id',order_row.id,
        'base_coin_shields',base_amount,'bonus_coin_shields',bonus));
    select s.balance into balance from public.bf_coin_shields s where s.user_id=p_user;
    item_result:=jsonb_build_object('coin_shields',amount,'base_coin_shields',base_amount,
      'bonus_coin_shields',bonus,'balance',balance);

  elsif p_sku='daily-spin-paid' then
    perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user::text,0));
    for item_index in 1..p_quantity loop
      spin_reward:=public.bf_paid_spinner_one(p_user,order_row.id,item_index);
      spin_rewards:=spin_rewards||jsonb_build_array(spin_reward);
    end loop;
    select paid_spin_count into amount from public.bf_paid_spinner_progress where user_id=p_user;
    item_result:=jsonb_build_object('daily_spin_rewards',spin_rewards,'paid_spin_count',amount);

  elsif p_sku='supporter-30' then
    previous_gift_order:=current_setting('beastfusion.admin_shop_gift_order',true);
    perform set_config('beastfusion.admin_shop_gift_order',order_row.id::text,true);
    item_result:=public.bf_supporter_grant_whop(p_user,order_row.id);
    perform set_config('beastfusion.admin_shop_gift_order',coalesce(previous_gift_order,''),true);

  elsif p_sku='mythic-fusion' then
    item_result:=public.bf_paid_mythic_fusion_grant(p_user,order_row.id);

  elsif p_sku='devotional-pack-30' then
    item_result:=public.bf_ai_devotional_pack_grant(p_user,order_row.id);

  elsif p_sku='cloudflare-art-retries' then
    insert into public.bf_fusion_art_retry_wallet(user_id,credits)
    values(p_user,5*p_quantity)
    on conflict(user_id) do update set
      credits=public.bf_fusion_art_retry_wallet.credits+excluded.credits,
      updated_at=clock_timestamp()
    returning credits into balance;
    item_result:=jsonb_build_object('artwork_retry_credits',5*p_quantity,'balance',balance);
  end if;

  update public.bf_store_orders
  set result=coalesce(result,'{}'::jsonb)||jsonb_build_object(
    'admin_gift_complete',true,'admin_gift_receipt',item_result
  )
  where id=order_row.id;

  return jsonb_build_object(
    'sku',p_sku,'name',gift->>'name','quantity',p_quantity,'result',item_result
  );
end $$;
revoke all on function public.bf_admin_shop_item_label(text),
  public.bf_admin_shop_gift_grant(uuid,uuid,integer,text,integer)
  from public,anon,authenticated;

-- Reuse the existing, server-verified reward routines for the special pack
-- products. Admin gifts use a dedicated source and never require or create a
-- Whop receipt.
do $patch_supporter$
declare definition text;old_text text;new_text text;statement_start integer;statement_end integer;semicolon_offset integer;
begin
  definition:=pg_get_functiondef('public.bf_supporter_grant_whop(uuid,uuid)'::regprocedure);
  old_text:=$old$if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required'; end if;$old$;
  new_text:=$new$if coalesce(auth.role(),'')<>'service_role'
      and not exists(select 1 from public.bf_store_orders
        where id=p_order_id and user_id=p_uid and sku='supporter-30'
          and status='fulfilled' and source='admin_gift')
    then raise exception 'Service role or a validated admin support gift is required'; end if;$new$;
  if position(new_text in definition)=0 then
    if position(old_text in definition)=0 then raise exception 'Unexpected Supporter grant access check';end if;
    definition:=replace(definition,old_text,new_text);
  end if;
  old_text:=$old$username_effect_receipt jsonb;$old$;
  new_text:=$new$username_effect_receipt jsonb;
  admin_actor uuid;
  admin_reason text;$new$;
  if position('admin_actor uuid;' in definition)=0 then
    if position(old_text in definition)=0 then raise exception 'Unexpected Supporter grant declaration';end if;
    definition:=replace(definition,old_text,new_text);
  end if;
  old_text:=$old$select * into entitlement from public.bf_supporter_entitlements
     where source='whop' and source_order_id=p_order_id;$old$;
  new_text:=$new$if o.source='admin_gift' then
    select sender_id,title into admin_actor,admin_reason
      from public.bf_inbox_messages where id=o.gift_message_id;
    if admin_actor is null then raise exception 'Admin gift sender is unavailable';end if;
    select * into entitlement from public.bf_supporter_entitlements
      where source='admin' and actor_id=admin_actor and request_id=o.request_id;
  else
    select * into entitlement from public.bf_supporter_entitlements
      where source='whop' and source_order_id=p_order_id;
  end if;$new$;
  if position('where source=''admin'' and actor_id=admin_actor and request_id=o.request_id' in definition)=0 then
    statement_start:=position('select * into entitlement from public.bf_supporter_entitlements' in definition);
    if statement_start=0 then raise exception 'Unexpected Supporter entitlement lookup';end if;
    semicolon_offset:=position(';' in substring(definition from statement_start));
    if semicolon_offset=0 then raise exception 'Supporter entitlement lookup terminator was not found';end if;
    statement_end:=statement_start+semicolon_offset-1;
    definition:=substring(definition from 1 for statement_start-1)||new_text||
      substring(definition from statement_end+1);
  end if;
  old_text:=$old$insert into public.bf_supporter_entitlements(user_id,source,source_order_id,granted_at,expires_at)
      values(p_uid,'whop',p_order_id,clock_timestamp(),expiry)
      on conflict(source_order_id) do nothing;
    select * into entitlement from public.bf_supporter_entitlements
      where source='whop' and source_order_id=p_order_id;$old$;
  new_text:=$new$if o.source='admin_gift' then
      insert into public.bf_supporter_entitlements(user_id,source,actor_id,request_id,reason,granted_at,expires_at)
        values(p_uid,'admin',admin_actor,o.request_id,
          left('Shop support gift: '||coalesce(admin_reason,'Support'),240),clock_timestamp(),expiry)
        on conflict do nothing;
      select * into entitlement from public.bf_supporter_entitlements
        where source='admin' and actor_id=admin_actor and request_id=o.request_id;
    else
      insert into public.bf_supporter_entitlements(user_id,source,source_order_id,granted_at,expires_at)
        values(p_uid,'whop',p_order_id,clock_timestamp(),expiry)
        on conflict(source_order_id) do nothing;
      select * into entitlement from public.bf_supporter_entitlements
        where source='whop' and source_order_id=p_order_id;
    end if;$new$;
  if position(new_text in definition)=0 then
    if position(old_text in definition)=0 then raise exception 'Unexpected Supporter entitlement insert';end if;
    definition:=replace(definition,old_text,new_text);
  end if;
  execute definition;
end $patch_supporter$;

do $patch_temporary_username_guard$
declare definition text;old_text text;new_text text;
begin
  definition:=pg_get_functiondef('public.bf_guard_temporary_username_effect()'::regprocedure);
  old_text:=$old$and coalesce(auth.role(),'')<>'service_role' then$old$;
  new_text:=$new$and coalesce(auth.role(),'')<>'service_role'
     and not exists(
       select 1 from public.bf_store_orders gift_order
       where gift_order.id::text=coalesce(current_setting('beastfusion.admin_shop_gift_order',true),'')
         and gift_order.user_id=new.id and gift_order.sku='supporter-30'
         and gift_order.status='fulfilled' and gift_order.source='admin_gift'
     ) then$new$;
  if position(new_text in definition)=0 then
    if position(old_text in definition)=0 then
      raise exception 'Unexpected temporary username effect protection';
    end if;
    definition:=replace(definition,old_text,new_text);
    execute definition;
  end if;
end $patch_temporary_username_guard$;

do $patch_spinner_receipt_lookup$
declare definition text;old_text text;new_text text;
begin
  definition:=pg_get_functiondef('public.bf_paid_spinner_one(uuid,uuid,integer)'::regprocedure);
  old_text:=$old$select receipt into prior from public.bf_paid_spinner_receipts
  where order_id=p_order_id and item_index=p_item_index;$old$;
  new_text:=$new$select r.receipt into prior from public.bf_paid_spinner_receipts r
  where r.order_id=p_order_id and r.item_index=p_item_index;$new$;
  if position(new_text in definition)=0 then
    if position(old_text in definition)=0 then
      raise exception 'Unexpected paid spinner receipt lookup';
    end if;
    definition:=replace(definition,old_text,new_text);
    execute definition;
  end if;
end $patch_spinner_receipt_lookup$;

do $patch_mythic$
declare definition text;old_text text;new_text text;
begin
  definition:=pg_get_functiondef('public.bf_paid_mythic_fusion_grant(uuid,uuid)'::regprocedure);
  old_text:=$old$if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required'; end if;$old$;
  new_text:=$new$if coalesce(auth.role(),'')<>'service_role'
      and not exists(select 1 from public.bf_store_orders
        where id=p_order_id and user_id=p_uid and sku='mythic-fusion'
          and status='fulfilled' and source='admin_gift')
    then raise exception 'Service role or a validated admin support gift is required'; end if;$new$;
  if position(new_text in definition)=0 then
    if position(old_text in definition)=0 then raise exception 'Unexpected Mythic grant access check';end if;
    definition:=replace(definition,old_text,new_text);
  end if;
  execute definition;
end $patch_mythic$;

do $patch_devotional$
declare definition text;old_text text;new_text text;
begin
  definition:=pg_get_functiondef('public.bf_ai_devotional_pack_grant(uuid,uuid)'::regprocedure);
  old_text:=$old$or store_order.checkout_id is null
    or not exists(select 1 from public.bf_store_receipts where order_id=p_order)$old$;
  new_text:=$new$or store_order.source not in ('whop','admin_gift')
    or (store_order.source='whop' and (store_order.checkout_id is null
      or not exists(select 1 from public.bf_store_receipts where order_id=p_order)))$new$;
  if position(new_text in definition)=0 then
    if position(old_text in definition)=0 then raise exception 'Unexpected devotional purchase verification';end if;
    definition:=replace(definition,old_text,new_text);
  end if;
  execute definition;
end $patch_devotional$;

-- Validate and normalize admin-selected paid store SKUs in the existing
-- administrator-only Inbox composer.
do $patch_inbox_send$
declare definition text;old_text text;new_text text;
begin
  definition:=pg_get_functiondef('public.bf_inbox_send(jsonb)'::regprocedure);
  old_text:=$old$when 'card' then 99 when 'cosmetic' then 20 when 'crate' then 20 when 'trophy' then 99 else 0 end;$old$;
  new_text:=$new$when 'card' then 99 when 'cosmetic' then 20 when 'crate' then 20
    when 'trophy' then 99 when 'shop_item' then 10 else 0 end;$new$;
  if position(new_text in definition)=0 then
    if position(old_text in definition)=0 then raise exception 'Unexpected Inbox gift quantity allowlist';end if;
    definition:=replace(definition,old_text,new_text);
  end if;

  old_text:=$old$gift_name:=case g->>'kind' when 'coins' then 'Coins' when 'food' then 'Food' when 'fusion_cells' then 'Fusion Cells' end;$old$;
  new_text:=$new$gift_name:=case g->>'kind' when 'coins' then 'Coins' when 'food' then 'Food'
    when 'fusion_cells' then 'Fusion Cells' when 'shop_item' then public.bf_admin_shop_item_label(g->>'key') end;$new$;
  if position(new_text in definition)=0 then
    if position(old_text in definition)=0 then raise exception 'Unexpected Inbox gift label mapping';end if;
    definition:=replace(definition,old_text,new_text);
  end if;

  old_text:=$old$elsif g->>'kind'='trophy' then$old$;
  new_text:=$new$elsif g->>'kind'='shop_item' then
    if aud<>'player' then raise exception 'Paid shop support gifts can only be sent to one player at a time';end if;
    if public.bf_admin_shop_item_label(g->>'key') is null then raise exception 'Shop item not found';end if;
    if qty>10 then raise exception 'Shop gift quantity cannot exceed 10';end if;
    if g->>'key' in ('supporter-30','mythic-fusion','devotional-pack-30') and qty<>1 then
      raise exception 'This shop offer can only be gifted one at a time';end if;
    if g->>'key' in ('supporter-30','mythic-fusion')
      and not public.bf_triple_mythic_fusion_available() then
      raise exception 'No undiscovered triple-Mythic fusion is available for this shop gift right now';end if;
    gift_name:=public.bf_admin_shop_item_label(g->>'key');
    template:=jsonb_build_object('sku',g->>'key','support_gift',true);
    elsif g->>'kind'='trophy' then$new$;
  if position(new_text in definition)=0 then
    if position(old_text in definition)=0 then raise exception 'Unexpected Inbox trophy gift branch';end if;
    definition:=replace(definition,old_text,new_text);
  end if;
  execute definition;
end $patch_inbox_send$;

-- Claim the support gift through the same exactly-once Inbox transaction as
-- other gifts, then persist its detailed store-equivalent receipt.
do $patch_inbox_claim$
declare definition text;old_text text;new_text text;
begin
  definition:=pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
  old_text:=$old$cost integer;$old$;
  new_text:=$new$cost integer;shop_results jsonb:='[]'::jsonb;shop_result jsonb;$new$;
  if position('shop_results jsonb' in definition)=0 then
    if position(old_text in definition)=0 then raise exception 'Unexpected Inbox claim declarations';end if;
    definition:=replace(definition,old_text,new_text);
  end if;

  old_text:=$old$elsif g->>'kind'='cosmetic' then$old$;
  new_text:=$new$elsif g->>'kind'='shop_item' then
    shop_result:=public.bf_admin_shop_gift_grant(uid,m.id,idx,g->>'key',qty);
    shop_results:=shop_results||jsonb_build_array(shop_result);
   elsif g->>'kind'='cosmetic' then$new$;
  if position(new_text in definition)=0 then
    if position(old_text in definition)=0 then raise exception 'Unexpected Inbox cosmetic gift branch';end if;
    definition:=replace(definition,old_text,new_text);
  end if;

  old_text:=$old$update public.bf_inbox_recipients set claimed_at=clock_timestamp()$old$;
  new_text:=$new$if jsonb_array_length(shop_results)>0 then
    result:=result||jsonb_build_object('shop_items',shop_results);
   end if;
   update public.bf_inbox_recipients set claimed_at=clock_timestamp()$new$;
  if position(new_text in definition)=0 then
    if position(old_text in definition)=0 then raise exception 'Unexpected Inbox claim receipt update';end if;
    definition:=replace(definition,old_text,new_text);
  end if;
  execute definition;
end $patch_inbox_claim$;

-- Admin support gifts are delivered in the Inbox, not shown as paid Whop
-- purchases. Paid custom-card vouchers remain visible in their normal voucher
-- list because they are inventory issued through the existing review flow.
create or replace function public.bf_store_state()
returns jsonb language sql security definer set search_path=public,pg_temp as $$
  select jsonb_build_object(
    'orders',coalesce((
      select jsonb_agg(to_jsonb(x)) from (
        select id,sku,quantity,price_cents,status,checkout_url,result,created_at
        from public.bf_store_orders
        where user_id=auth.uid() and source='whop'
        order by created_at desc limit 50
      ) x
    ),'[]'::jsonb),
    'vouchers',coalesce((
      select jsonb_agg(to_jsonb(c)) from public.bf_ranked_custom_requests c
      where user_id=auth.uid() and source='paid'
    ),'[]'::jsonb)
  )
$$;

notify pgrst,'reload schema';
commit;
