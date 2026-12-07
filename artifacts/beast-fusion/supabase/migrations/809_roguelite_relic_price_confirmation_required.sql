begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $roguelite_relic_price_confirmation_required_809$
declare
  v_definition text;
  v_old text:=$old$if (item_id='mythic_pack' or item->>'kind' in ('ability_mythic_pack','relic'))
      and p_payload ? 'expected_cost'
      and (p_payload->>'expected_cost')::integer<>price then
      raise exception 'The item price changed. Refresh the shop before buying.';$old$;
  v_new text:=$new$if item->>'kind'='relic' and not (p_payload ? 'expected_cost') then -- roguelite_relic_price_confirmation_required_809
      raise exception 'The relic price is unconfirmed. Refresh the shop before buying.';
    end if;
    if (item_id='mythic_pack' or item->>'kind' in ('ability_mythic_pack','relic'))
      and p_payload ? 'expected_cost'
      and (p_payload->>'expected_cost')::integer<>price then
      raise exception 'The item price changed. Refresh the shop before buying.';$new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Rogue Run action function was not found.';
  end if;

  if strpos(v_definition,'roguelite_relic_price_confirmation_required_809')=0 then
    if strpos(v_definition,'roguelite_relic_price_confirmation_808')=0 then
      raise exception 'The previous Rogue Run relic price confirmation is missing.';
    end if;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely require the displayed Rogue Run relic price.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  elsif strpos(v_definition,'not (p_payload ? ''expected_cost'')')=0 then
    raise exception 'Rogue Run relic price confirmation is only partially installed.';
  end if;
end
$roguelite_relic_price_confirmation_required_809$;

notify pgrst,'reload schema';
commit;
