begin;

alter table public.bf_store_orders
  drop constraint if exists bf_store_orders_sku_check;
alter table public.bf_store_orders
  add constraint bf_store_orders_sku_check check (
    sku = any(array[
      'coins-20000','custom-voucher','fusion-cells-5','fusion-cells-20',
      'fusion-cells-50','coin-shield-1','coin-shield-3','coin-shield-10',
      'daily-spin-paid','supporter-30','mythic-fusion'
    ])
  );

alter table public.bf_store_orders
  drop constraint if exists bf_store_orders_check;
alter table public.bf_store_orders
  add constraint bf_store_orders_check check (
    buyer_eligibility_confirmed_at is null or price_cents = case sku
      when 'coins-20000' then round(500::numeric * quantity * (100 - least(25, 5 * (quantity - 1))) / 100)::integer
      when 'custom-voucher' then round(500::numeric * quantity * (100 - least(25, 5 * (quantity - 1))) / 100)::integer
      when 'fusion-cells-5' then round(100::numeric * quantity * (100 - least(25, 5 * (quantity - 1))) / 100)::integer
      when 'fusion-cells-20' then round(300::numeric * quantity * (100 - least(25, 5 * (quantity - 1))) / 100)::integer
      when 'fusion-cells-50' then round(500::numeric * quantity * (100 - least(25, 5 * (quantity - 1))) / 100)::integer
      when 'coin-shield-1' then 100
      when 'coin-shield-3' then 200
      when 'coin-shield-10' then 500
      when 'daily-spin-paid' then round(100::numeric * quantity * (100 - 5 * (quantity - 1)) / 100)::integer
      when 'supporter-30' then 500
      when 'mythic-fusion' then 200
      else null
    end
  );

alter table public.bf_store_orders
  drop constraint if exists bf_store_orders_check1;
alter table public.bf_store_orders
  add constraint bf_store_orders_check1 check (
    case
      when sku = any(array['coin-shield-1','coin-shield-3','coin-shield-10','supporter-30','mythic-fusion'])
        then quantity = 1
      else quantity between 1 and 10
    end
  );

alter table public.bf_store_orders
  drop constraint if exists bf_store_orders_mythic_fusion_price_check;
alter table public.bf_store_orders
  add constraint bf_store_orders_mythic_fusion_price_check
  check (sku <> 'mythic-fusion' or (quantity = 1 and price_cents = 200));

do $patch_store$
declare
  definition text;
  anchor text;
  replacement text;
begin
  select pg_get_functiondef('public.bf_store_server(text,jsonb)'::regprocedure)
    into definition;

  anchor:='   when ''daily-spin-paid'' then base_price:=100;';
  if position('when ''mythic-fusion'' then base_price:=200;' in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Store SKU price anchor was not found'; end if;
    definition:=replace(definition,anchor,
      '   when ''mythic-fusion'' then base_price:=200;'||chr(10)||anchor);
  end if;

  anchor:='if p_data->>''sku'' in(''coin-shield-1'',''coin-shield-3'',''coin-shield-10'') then';
  replacement:='if p_data->>''sku'' in(''coin-shield-1'',''coin-shield-3'',''coin-shield-10'',''supporter-30'',''mythic-fusion'') then';
  if position('''coin-shield-10'',''supporter-30'',''mythic-fusion'') then' in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Store fixed-quantity anchor was not found'; end if;
    definition:=replace(definition,anchor,replacement);
  end if;

  anchor:='  insert into public.bf_store_orders(user_id,request_id,sku,quantity,price_cents,plan_id,buyer_eligibility_confirmed_at)';
  if position('p_data->>''sku''=''mythic-fusion'' and not public.bf_triple_mythic_fusion_available()' in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Store order-creation anchor was not found'; end if;
    definition:=replace(definition,anchor,
      '  if p_data->>''sku''=''mythic-fusion'' and not public.bf_triple_mythic_fusion_available() then'||chr(10)||
      '   raise exception ''No undiscovered triple-Mythic fusion is currently available'';'||chr(10)||
      '  end if;'||chr(10)||anchor);
  end if;

  anchor:='elsif o.sku=''supporter-30'' then';
  replacement:='elsif o.sku=''mythic-fusion'' then'||chr(10)||
    '    o.result:=jsonb_build_object(''mythic_fusion_pending'',true);'||chr(10)||anchor;
  if position('elsif o.sku=''mythic-fusion'' then' in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Store reward anchor was not found'; end if;
    definition:=replace(definition,anchor,replacement);
  end if;

  execute definition;
end $patch_store$;

create or replace function public.bf_paid_mythic_fusion_grant(p_uid uuid,p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare
  o public.bf_store_orders;
  c public.cards;
  fusion_receipt jsonb;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required'; end if;
  if p_uid is null or p_order_id is null then raise exception 'Verified user and payment reference are required'; end if;

  select * into o from public.bf_store_orders
    where id=p_order_id and user_id=p_uid and sku='mythic-fusion' and status='fulfilled'
    for update;
  if not found then raise exception 'A fulfilled, verified Mythic Fusion order is required'; end if;

  if coalesce(o.result,'{}'::jsonb) ? 'mythic_fusion' then
    return jsonb_build_object('fusion_card',o.result->'mythic_fusion','already_applied',true);
  end if;

  c:=public.bf_blessed_fusion(p_uid,p_order_id);
  if c.id is null then
    raise exception 'No undiscovered triple-Mythic recipe is currently available';
  end if;
  fusion_receipt:=jsonb_build_object(
    'id',c.id,'name',c.name,'element',c.element,'secondary_element',c.secondary_element,
    'tertiary_element',c.tertiary_element,'power',c.power,'rarity',c.rarity
  );
  update public.bf_store_orders
    set result=(coalesce(result,'{}'::jsonb)-'mythic_fusion_pending')
      ||jsonb_build_object('mythic_fusion',fusion_receipt)
    where id=p_order_id;
  return jsonb_build_object('fusion_card',fusion_receipt,'already_applied',false);
end
$function$;

revoke all on function public.bf_paid_mythic_fusion_grant(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_paid_mythic_fusion_grant(uuid,uuid) to service_role;

notify pgrst,'reload schema';
commit;
