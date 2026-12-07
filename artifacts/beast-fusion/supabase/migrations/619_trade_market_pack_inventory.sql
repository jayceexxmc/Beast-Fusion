begin;

do $market_pack_inventory$
declare
  definition text;
  old_inventory text;
  new_inventory text;
  old_special_packs text;
  new_special_packs text;
begin
  definition := pg_get_functiondef('public.bf_trade_market_state_unchecked()'::regprocedure);
  old_inventory := $old$select coalesce(jsonb_agg(jsonb_build_object('key',c.key,'name',c.name,'quantity',i.quantity)
  order by c.name),'[]') into crate_items from public.bf_crate_inventory i
  join public.bf_crate_types c on c.key=i.crate_key where i.user_id=uid and i.quantity>0;$old$;
  new_inventory := $new$select coalesce(jsonb_agg(jsonb_build_object('key',available_packs.key,'name',available_packs.name,'quantity',available_packs.quantity)
  order by available_packs.name),'[]') into crate_items from (
  select c.key,c.name,coalesce(i.quantity,0) as quantity
   from public.bf_crate_types c
   left join public.bf_crate_inventory i on i.crate_key=c.key and i.user_id=uid
   where c.key not in ('mythic_plus','unique')
    and (coalesce(c.enabled,true) or coalesce(i.quantity,0)>0)
  union all
  select 'mythic_plus'::text,'Mythic+ Crate'::text,
   coalesce((select mythic_plus from public.bf_ranked_inventory where user_id=uid),0)
  union all
  select 'unique'::text,'Unique Crate'::text,
   coalesce((select unique_crates from public.bf_ranked_inventory where user_id=uid),0)
  ) available_packs;$new$;
  old_special_packs := $old$crate_items:=crate_items||jsonb_build_array(
  jsonb_build_object('key','mythic_plus','name','Mythic+ Crate','quantity',coalesce((select mythic_plus from public.bf_ranked_inventory where user_id=uid),0)),
  jsonb_build_object('key','unique','name','Unique Crate','quantity',coalesce((select unique_crates from public.bf_ranked_inventory where user_id=uid),0)));$old$;
  new_special_packs := '';

  if position(old_inventory in definition) > 0 and position(old_special_packs in definition) > 0 then
    definition := replace(definition, old_inventory, new_inventory);
    definition := replace(definition, old_special_packs, new_special_packs);
    execute definition;
  elsif position('left join public.bf_crate_inventory i on i.crate_key=c.key and i.user_id=uid' in definition) > 0
    and position("'unique'::text,'Unique Crate'::text" in definition) > 0 then
    null;
  else
    raise exception 'Could not safely locate the current Trading Market pack inventory query';
  end if;
end
$market_pack_inventory$;

commit;
