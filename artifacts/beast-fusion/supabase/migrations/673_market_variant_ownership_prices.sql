begin;
set local lock_timeout='5s';

alter table public.bf_market_variant_purchases
  drop constraint if exists bf_market_variant_purchases_amount_check;
alter table public.bf_market_variant_purchases
  add constraint bf_market_variant_purchases_amount_check
  check (amount in (1250,2500,10000));

create or replace function public.bf_market_variant_price(p_variant uuid)
returns integer
language sql stable security definer
set search_path=public,pg_temp as $$
  select case
    when lower(coalesce(v.label,'')) ~ '(^|[^[:alpha:]])animated([^[:alpha:]]|$)'
      or right(lower(coalesce(v.image_path,'')),4)='.gif'
      then 10000
    when exists (
      select 1 from public.cards c
      where c.owner_id=auth.uid()
        and c.standalone_variant_id=v.id
        and c.copies>0
    ) then 1250
    else 2500
  end
  from public.bf_card_variants v
  where v.id=p_variant
$$;
revoke all on function public.bf_market_variant_price(uuid) from public,anon,authenticated;

do $market_state$
declare
  definition text;
  old_price text;
  new_price text;
  old_empty text;
  new_empty text;
begin
  definition:=pg_get_functiondef('public.bf_market_state()'::regprocedure);
  old_price:='''price'',coalesce(public.bf_market_variant_price(v.id),1250)';
  new_price:='''price'',coalesce(public.bf_market_variant_price(v.id),2500)';
  old_empty:='''price'',1250,''card'',null,''purchased'',false,''owned_copies'',0';
  new_empty:='''price'',2500,''card'',null,''purchased'',false,''owned_copies'',0';

  if position(old_price in definition)>0 then
    definition:=replace(definition,old_price,new_price);
  elsif position(new_price in definition)=0 then
    raise exception 'Unexpected Market Hub variant price expression; inspect bf_market_state';
  end if;
  if position(old_empty in definition)>0 then
    definition:=replace(definition,old_empty,new_empty);
  elsif position(new_empty in definition)=0 then
    raise exception 'Unexpected empty Market Hub variant slot; inspect bf_market_state';
  end if;
  execute definition;
end
$market_state$;

do $market_purchase$
declare
  definition text;
  old_order text;
  new_order text;
begin
  definition:=pg_get_functiondef('public.bf_market_purchase_variant(uuid)'::regprocedure);
  old_order:=
    '  variant_price:=public.bf_market_variant_price(v.id);'||chr(10)||
    '  select * into owned from public.cards where owner_id=uid and standalone_variant_id=v.id for update;';
  new_order:=
    '  select * into owned from public.cards where owner_id=uid and standalone_variant_id=v.id for update;'||chr(10)||
    '  variant_price:=public.bf_market_variant_price(v.id);';
  if position(old_order in definition)>0 then
    definition:=replace(definition,old_order,new_order);
  elsif position('variant_price:=public.bf_market_variant_price(v.id)' in definition)=0
    or position('select * into owned from public.cards where owner_id=uid and standalone_variant_id=v.id for update;' in definition)=0 then
    raise exception 'Unexpected Market Hub variant purchase pricing; inspect bf_market_purchase_variant';
  end if;
  execute definition;
end
$market_purchase$;

notify pgrst,'reload schema';
commit;
