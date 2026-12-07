begin;

do $market_variant_duplicates$
declare
  definition text;
  old_part text;
  new_part text;
begin
  definition:=pg_get_functiondef('public.bf_market_purchase_variant(uuid)'::regprocedure);

  old_part:=
    '  select * into owned from public.cards where owner_id=uid and standalone_variant_id=v.id for update;'||chr(10)||
    '  if owned.id is not null then raise exception ''You already own this variant; the next one will appear at the next hourly refresh'';end if;';
  new_part:='  select * into owned from public.cards where owner_id=uid and standalone_variant_id=v.id for update;';
  if position(old_part in definition)>0 then
    definition:=replace(definition,old_part,new_part);
  elsif position('You already own this variant; the next one will appear at the next hourly refresh' in definition)>0 then
    raise exception 'Market Hub variant ownership check changed; inspect bf_market_purchase_variant';
  end if;

  old_part:=
    '  perform public.bf_variant_make_card(uid,v.id,false);'||chr(10)||
    '  select * into owned from public.cards where owner_id=uid and standalone_variant_id=v.id for update;';
  new_part:=
    '  if owned.id is null then'||chr(10)||
    '    perform public.bf_variant_make_card(uid,v.id,false);'||chr(10)||
    '    select * into owned from public.cards where owner_id=uid and standalone_variant_id=v.id for update;'||chr(10)||
    '  else'||chr(10)||
    '    if owned.copies>=99 then raise exception ''This variant is at its 99-copy limit'';end if;'||chr(10)||
    '    update public.cards set copies=copies+1 where id=owned.id returning * into owned;'||chr(10)||
    '  end if;';
  if position(old_part in definition)>0 then
    definition:=replace(definition,old_part,new_part);
  elsif position('update public.cards set copies=copies+1 where id=owned.id returning * into owned;' in definition)=0 then
    raise exception 'Market Hub variant delivery changed; inspect bf_market_purchase_variant';
  end if;
  execute definition;

  definition:=pg_get_functiondef('public.bf_market_state()'::regprocedure);
  old_part:='''owned_copies'',(select count(*)::integer from public.cards c where c.owner_id=uid and c.standalone_variant_id=v.id)';
  new_part:='''owned_copies'',coalesce((select c.copies from public.cards c where c.owner_id=uid and c.standalone_variant_id=v.id),0)';
  if position(old_part in definition)>0 then
    definition:=replace(definition,old_part,new_part);
  elsif position(new_part in definition)=0 then
    raise exception 'Market Hub owned variant count changed; inspect bf_market_state';
  end if;
  execute definition;
end
$market_variant_duplicates$;

notify pgrst,'reload schema';
commit;
