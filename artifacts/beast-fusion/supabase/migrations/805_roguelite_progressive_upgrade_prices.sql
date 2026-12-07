begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Rogue Run action function was not found.';
  end if;

  v_old:=$old$price:=10; modifier:=jsonb_set(modifier,'{power}',to_jsonb(amount+1),true);$old$;
  v_new:=$new$counter:=greatest(0,coalesce((r.upgrades->>'power_upgrade_purchases')::integer,0));
        price:=10*(counter+1);
        modifier:=jsonb_set(modifier,'{power}',to_jsonb(amount+1),true);$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count=1 then
    v_definition:=replace(v_definition,v_old,v_new);
  elsif strpos(v_definition,v_new)=0 then
    raise exception 'The expected Power upgrade price was not found; refusing to alter a changed Rogue Run action.';
  end if;

  v_old:=$old$when 'element' then
        price:=35;$old$;
  v_new:=$new$when 'element' then
        price:=70;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count=1 then
    v_definition:=replace(v_definition,v_old,v_new);
  elsif strpos(v_definition,v_new)=0 then
    raise exception 'The expected Add Element price was not found; refusing to alter a changed Rogue Run action.';
  end if;

  v_old:=$old$if r.rogue_points<price then raise exception 'You need % more Rogue Points for that upgrade.',price-r.rogue_points; end if;$old$;
  v_new:=$new$if p_payload ? 'expected_cost'
      and (p_payload->>'expected_cost')::integer<>price then
      raise exception 'The upgrade price changed. Reopen the confirmation to see the current cost.';
    end if;
    if r.rogue_points<price then raise exception 'You need % more Rogue Points for that upgrade.',price-r.rogue_points; end if;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count=1 then
    v_definition:=replace(v_definition,v_old,v_new);
  elsif strpos(v_definition,v_new)=0 then
    raise exception 'The upgrade price confirmation check was not found; refusing to alter a changed Rogue Run action.';
  end if;

  v_old:=$old$update public.bf_complex_roguelite_runs set rogue_points=rogue_points-price,
      card_modifiers=jsonb_set(card_modifiers,array[copy_uuid::text],modifier,true),updated_at=clock_timestamp() where id=r.id;$old$;
  v_new:=$new$update public.bf_complex_roguelite_runs set rogue_points=rogue_points-price,
      card_modifiers=jsonb_set(card_modifiers,array[copy_uuid::text],modifier,true),
      upgrades=case when p_payload->>'upgrade'='power'
        then jsonb_set(coalesce(upgrades,'{}'::jsonb),'{power_upgrade_purchases}',to_jsonb(counter+1),true)
        else upgrades end,
      updated_at=clock_timestamp() where id=r.id;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count=1 then
    v_definition:=replace(v_definition,v_old,v_new);
  elsif strpos(v_definition,v_new)=0 then
    raise exception 'The expected Rogue Run upgrade settlement was not found; refusing to alter a changed action.';
  end if;

  execute v_definition;
end
$migration$;

notify pgrst,'reload schema';
commit;
