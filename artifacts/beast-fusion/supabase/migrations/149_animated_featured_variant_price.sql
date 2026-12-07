begin;

alter table public.bf_market_variant_purchases
  drop constraint if exists bf_market_variant_purchases_amount_check;
alter table public.bf_market_variant_purchases
  add constraint bf_market_variant_purchases_amount_check
  check (amount in (1250, 10000));

create or replace function public.bf_market_variant_price(p_variant uuid)
returns integer
language sql stable security definer
set search_path=public,pg_temp as $$
  select case when
    lower(coalesce(v.label,'')) ~ '(^|[^[:alpha:]])animated([^[:alpha:]]|$)'
    or right(lower(coalesce(v.image_path,'')),4)='.gif'
  then 10000 else 1250 end
  from public.bf_card_variants v
  where v.id=p_variant
$$;
revoke all on function public.bf_market_variant_price(uuid) from public,anon,authenticated;

do $market_state$
declare
  definition text;
  old_row text;
  new_row text;
begin
  definition:=pg_get_functiondef('public.bf_market_state()'::regprocedure);
  old_row:='  select jsonb_build_object('||chr(10)||
    '    ''price'',1250,'||chr(10)||
    '    ''card'',case when v.id';
  new_row:='  select jsonb_build_object('||chr(10)||
    '    ''price'',coalesce(public.bf_market_variant_price(v.id),1250),'||chr(10)||
    '    ''card'',case when v.id';
  if position(old_row in definition)>0 then
    definition:=replace(definition,old_row,new_row);
    execute definition;
  elsif position('public.bf_market_variant_price(v.id)' in definition)=0 then
    raise exception 'Unexpected Market Hub variant slot price; inspect bf_market_state before applying this migration';
  end if;
end
$market_state$;

do $market_purchase$
declare
  definition text;
  old_part text;
  new_part text;
begin
  definition:=pg_get_functiondef('public.bf_market_purchase_variant(uuid)'::regprocedure);
  if position('variant_price integer;' in definition)=0 then
    old_part:='  card_name text;';
    new_part:='  card_name text;'||chr(10)||'  variant_price integer;';
    if position(old_part in definition)=0 then raise exception 'Unexpected Market Hub purchase declarations';end if;
    definition:=replace(definition,old_part,new_part);

    old_part:='  stats:=public.bf_variant_effective_stats(v.id);'||chr(10)||
      '  if not public.bf_variant_stats_valid(stats) then raise exception ''This featured variant has invalid card stats'';end if;';
    new_part:=old_part||chr(10)||'  variant_price:=public.bf_market_variant_price(v.id);';
    if position(old_part in definition)=0 then raise exception 'Unexpected Market Hub variant stats validation';end if;
    definition:=replace(definition,old_part,new_part);

    old_part:='  if (select balance from public.bf_wallets where user_id=uid)<1250 then';
    new_part:='  if (select balance from public.bf_wallets where user_id=uid)<variant_price then';
    if position(old_part in definition)=0 then raise exception 'Unexpected Market Hub balance check';end if;
    definition:=replace(definition,old_part,new_part);

    old_part:='  values(uid,period,v.id,owned.id,p_request,1250,snapshot) returning * into purchase;';
    new_part:='  values(uid,period,v.id,owned.id,p_request,variant_price,snapshot) returning * into purchase;';
    if position(old_part in definition)=0 then raise exception 'Unexpected Market Hub purchase insert';end if;
    definition:=replace(definition,old_part,new_part);

    old_part:='  values(uid,event_key,''market'',-1250,jsonb_build_object(''variant_id'',v.id,''card_name'',card_name,''period_start'',period));';
    new_part:='  values(uid,event_key,''market'',-variant_price,jsonb_build_object(''variant_id'',v.id,''card_name'',card_name,''period_start'',period));';
    if position(old_part in definition)=0 then raise exception 'Unexpected Market Hub coin event';end if;
    definition:=replace(definition,old_part,new_part);

    old_part:='  update public.bf_wallets set balance=balance-1250,updated_at=t where user_id=uid;';
    new_part:='  update public.bf_wallets set balance=balance-variant_price,updated_at=t where user_id=uid;';
    if position(old_part in definition)=0 then raise exception 'Unexpected Market Hub wallet update';end if;
    definition:=replace(definition,old_part,new_part);

    old_part:='    ''purchase'',jsonb_build_object(''price'',1250,''variant'',snapshot),''already_applied'',false);';
    new_part:='    ''purchase'',jsonb_build_object(''price'',variant_price,''variant'',snapshot),''already_applied'',false);';
    if position(old_part in definition)=0 then raise exception 'Unexpected Market Hub purchase result';end if;
    definition:=replace(definition,old_part,new_part);
    execute definition;
  elsif position('public.bf_market_variant_price(v.id)' in definition)=0 then
    raise exception 'Market Hub purchase has a partial animated-price update; inspect bf_market_purchase_variant';
  end if;
end
$market_purchase$;

notify pgrst,'reload schema';
commit;
