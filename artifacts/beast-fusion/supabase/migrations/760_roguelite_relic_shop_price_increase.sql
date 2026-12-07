begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $roguelite_relic_shop_price_increase_760$
declare
  v_definition text;
  v_cost_start text:=$old$'cost',case picked.id$old$;
  v_cost_start_new text:=$new$'cost',(case picked.id$new$;
  v_cost_end text:=$old$else 30 end$old$;
  v_cost_end_new text:=$new$else 30 end)+30 /* roguelite_relic_price_increase_760 */$new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite shop refresh function was not found.';
  end if;

  if strpos(v_definition,'roguelite_relic_price_increase_760')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_cost_start,'')))/length(v_cost_start);
    if v_count<>1 then
      raise exception 'Could not safely locate the Roguelite relic-price expression.';
    end if;
    v_definition:=replace(v_definition,v_cost_start,v_cost_start_new);

    v_count:=(length(v_definition)-length(replace(v_definition,v_cost_end,'')))/length(v_cost_end);
    if v_count<>1 then
      raise exception 'Could not safely close the Roguelite relic-price expression.';
    end if;
    execute replace(v_definition,v_cost_end,v_cost_end_new);
  end if;
end
$roguelite_relic_shop_price_increase_760$;

update public.bf_complex_roguelite_runs r
set shop=(
  select coalesce(jsonb_agg(
    case
      when offer->>'kind'='relic'
        and not coalesce((offer->>'purchased')::boolean,false)
        then jsonb_set(
          case
            when offer ? 'original_cost'
              then jsonb_set(
                offer,
                '{original_cost}',
                to_jsonb((offer->>'original_cost')::integer+30),
                true
              )
            else offer
          end,
          '{cost}',
          to_jsonb((offer->>'cost')::integer+30),
          true
        )
      else offer
    end
    order by ordinal
  ),'[]'::jsonb)
  from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb))
    with ordinality as shop_offer(offer,ordinal)
)
where r.status in ('active','awaiting_life')
  and exists(
    select 1
    from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) offer
    where offer->>'kind'='relic'
      and not coalesce((offer->>'purchased')::boolean,false)
  );

do $verify_roguelite_relic_shop_price_increase_760$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure)
    into v_definition;
  if strpos(v_definition,'roguelite_relic_price_increase_760')=0
    or strpos(v_definition,'''cost'',(case picked.id')=0
    or strpos(v_definition,'else 30 end)+30')=0 then
    raise exception 'Roguelite relic shop prices were not increased by 30 Rogue Points.';
  end if;
end
$verify_roguelite_relic_shop_price_increase_760$;

notify pgrst,'reload schema';
commit;
