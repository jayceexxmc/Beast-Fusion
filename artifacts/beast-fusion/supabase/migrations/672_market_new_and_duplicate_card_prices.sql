begin;
set local lock_timeout='5s';

create or replace function public.bf_market_card_price(
  p_user uuid,
  p_catalog_id uuid,
  p_rarity text,
  p_at timestamptz
) returns bigint
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  price bigint;
begin
  if p_user is null then raise exception 'A player is required to price a Market Hub card'; end if;
  if p_rarity not in ('common','uncommon','rare','epic','legendary','mythical') then
    raise exception 'Unknown Market Hub rarity';
  end if;

  if exists (
    select 1 from public.cards
    where owner_id=p_user and source_catalog_id=p_catalog_id and copies>0
  ) then
    price:=case p_rarity
      when 'common' then 25
      when 'uncommon' then 50
      when 'rare' then 250
      when 'epic' then 500
      when 'legendary' then 800
      when 'mythical' then 2000
    end;
  else
    price:=case p_rarity
      when 'common' then 50
      when 'uncommon' then 100
      when 'rare' then 500
      when 'epic' then 1000
      when 'legendary' then 2000
      when 'mythical' then 5000
    end;
  end if;

  if p_rarity='mythical' then
    price:=price*(public.bf_market_mythic_daily_price(p_user,p_at)/2000);
  end if;
  return price;
end
$$;
revoke all on function public.bf_market_card_price(uuid,uuid,text,timestamptz) from public,anon,authenticated;

do $market_state$
declare
  definition text;
  old_price text;
  new_price text;
begin
  definition:=pg_get_functiondef('public.bf_market_state_before_variant_slot()'::regprocedure);
  old_price:='''price'',tier.price';
  new_price:='''price'',public.bf_market_card_price(uid,animal.id,tier.rarity,t)';
  if position(old_price in definition)>0 then
    definition:=replace(definition,old_price,new_price);
  elsif position(new_price in definition)=0 then
    raise exception 'Unexpected Market Hub state price expression; inspect bf_market_state_before_variant_slot';
  end if;
  execute definition;
end
$market_state$;

do $market_purchase$
declare
  definition text;
  old_block text;
  new_block text;
begin
  definition:=pg_get_functiondef('public.bf_market_purchase(uuid,text)'::regprocedure);
  old_block:=
    '  price:=case p_rarity'||chr(10)||
    '    when ''common'' then 25'||chr(10)||
    '    when ''uncommon'' then 50'||chr(10)||
    '    when ''rare'' then 200'||chr(10)||
    '    when ''epic'' then 500'||chr(10)||
    '    when ''legendary'' then 800'||chr(10)||
    '    when ''mythical'' then public.bf_market_mythic_daily_price(uid,t)'||chr(10)||
    '  end;'||chr(10)||
    '  if (select balance from public.bf_wallets where user_id=uid)<price then'||chr(10)||
    '    raise exception ''Not enough coins for this Market Hub card'';'||chr(10)||
    '  end if;'||chr(10)||chr(10)||
    '  select * into owned'||chr(10)||
    '  from public.cards'||chr(10)||
    '  where owner_id=uid and source_catalog_id=template.id'||chr(10)||
    '  for update;';
  new_block:=
    '  select * into owned'||chr(10)||
    '  from public.cards'||chr(10)||
    '  where owner_id=uid and source_catalog_id=template.id'||chr(10)||
    '  for update;'||chr(10)||
    '  price:=public.bf_market_card_price(uid,template.id,p_rarity,t);'||chr(10)||
    '  if (select balance from public.bf_wallets where user_id=uid)<price then'||chr(10)||
    '    raise exception ''Not enough coins for this Market Hub card'';'||chr(10)||
    '  end if;';
  if position(old_block in definition)>0 then
    definition:=replace(definition,old_block,new_block);
  elsif position('price:=public.bf_market_card_price(uid,template.id,p_rarity,t)' in definition)=0 then
    raise exception 'Unexpected Market Hub purchase price flow; inspect bf_market_purchase';
  end if;
  execute definition;
end
$market_purchase$;

notify pgrst,'reload schema';
commit;
