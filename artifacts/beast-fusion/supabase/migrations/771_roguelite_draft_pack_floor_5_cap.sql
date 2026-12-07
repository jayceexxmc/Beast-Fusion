begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $refresh_shop_patch$
declare
  v_definition text;
  v_old text:=$old$  return result;$old$;
  v_new text:=$new$  -- roguelite_draft_pack_floor_5_771: remove the coin draft offer after Floor 5.
  if r.level>5 then
    select coalesce(jsonb_agg(offer.value order by offer.ordinal),'[]'::jsonb)
      into result
    from jsonb_array_elements(coalesce(result,'[]'::jsonb))
      with ordinality as offer(value,ordinal)
    where offer.value->>'id' is distinct from 'draft_pack_16';
  end if;
  return result;$new$;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure);
  if strpos(v_definition,'roguelite_draft_pack_floor_5_771')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely add the Floor 5 Draft Pack shop cutoff.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$refresh_shop_patch$;

do $purchase_guard_patch$
declare
  v_definition text;
  v_old text:=$old$  elsif p_action='buy_shop_item' then
    item_id:=p_payload->>'item_id';$old$;
  v_new text:=$new$  elsif p_action='buy_shop_item' then
    item_id:=p_payload->>'item_id';
    -- rogue_draft_pack_floor_5_771
    if item_id='draft_pack_16' and r.level>5 then
      raise exception 'The 16-card Draft Pack is only available through Floor 5.';
    end if;$new$;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  if strpos(v_definition,'rogue_draft_pack_floor_5_771')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely add the Floor 5 Draft Pack purchase guard.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$purchase_guard_patch$;

update public.bf_complex_roguelite_runs r
set shop=(
  select coalesce(jsonb_agg(offer.value order by offer.ordinal),'[]'::jsonb)
  from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb))
    with ordinality as offer(value,ordinal)
  where offer.value->>'id' is distinct from 'draft_pack_16'
),
updated_at=clock_timestamp()
where r.level>5
  and r.status in ('active','awaiting_life')
  and exists(
    select 1
    from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) offer
    where offer->>'id'='draft_pack_16'
  );

do $verify$
declare
  v_refresh text;
  v_action text;
begin
  v_refresh:=pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure);
  v_action:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  if strpos(v_refresh,'roguelite_draft_pack_floor_5_771')=0
    or strpos(v_refresh,'r.level>5')=0
    or strpos(v_refresh,'draft_pack_16')=0 then
    raise exception 'The refreshed Roguelite shop does not enforce the Floor 5 Draft Pack cutoff.';
  end if;
  if strpos(v_action,'rogue_draft_pack_floor_5_771')=0
    or strpos(v_action,'r.level>5')=0 then
    raise exception 'Roguelite purchases do not enforce the Floor 5 Draft Pack cutoff.';
  end if;
  if exists(
    select 1
    from public.bf_complex_roguelite_runs r
    cross join lateral jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) offer
    where r.level>5
      and r.status in ('active','awaiting_life')
      and offer->>'id'='draft_pack_16'
  ) then
    raise exception 'An active run still has a Draft Pack offer after Floor 5.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
