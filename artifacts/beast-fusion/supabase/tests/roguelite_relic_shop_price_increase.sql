\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_shop_definition text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure)
    into v_shop_definition;

  if strpos(v_shop_definition,'roguelite_relic_price_increase_760')=0
    or strpos(v_shop_definition,'''cost'',(case picked.id')=0
    or strpos(v_shop_definition,'else 30 end)+50 /* roguelite_relic_price_increase_760 */ /* roguelite_relic_price_increase_808 */')=0
    or strpos(v_shop_definition,'''price_version'',808,''kind'',''relic''')=0
    or strpos(v_shop_definition,'when ''victory_dividend'' then 150')=0
    or strpos(v_shop_definition,'else 30 end')=0 then
    raise exception 'Every Rogue Run relic price must include the additional 20 Rogue Points.';
  end if;
end
$test$;
rollback;
