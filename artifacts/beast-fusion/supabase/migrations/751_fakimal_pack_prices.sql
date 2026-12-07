begin;
set local lock_timeout='5s';

do $prices$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_old:=$old$'prices',jsonb_build_object('coins',10000,'medals',500,'gems',100,'rp',0)$old$;
  v_new:=$new$'prices',jsonb_build_object('coins',5000,'medals',1000,'gems',200,'rp',0)$new$;
  select pg_get_functiondef('public.bf_fakimal_shop_state()'::regprocedure) into v_definition;
  if (length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old)<>1 then
    raise exception 'Fakimal shop price response changed; inspect before updating its prices';
  end if;
  execute replace(v_definition,v_old,v_new);

  v_old:=$old$v_cost:=case p_currency when 'coins' then 10000 when 'medals' then 500 when 'gems' then 100 else 0 end;$old$;
  v_new:=$new$v_cost:=case p_currency when 'coins' then 5000 when 'medals' then 1000 when 'gems' then 200 else 0 end;$new$;
  select pg_get_functiondef('public.bf_buy_fakimal_pack(uuid,text)'::regprocedure) into v_definition;
  if (length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old)<>1 then
    raise exception 'Fakimal pack charge logic changed; inspect before updating its prices';
  end if;
  execute replace(v_definition,v_old,v_new);
end
$prices$;

notify pgrst,'reload schema';
commit;
