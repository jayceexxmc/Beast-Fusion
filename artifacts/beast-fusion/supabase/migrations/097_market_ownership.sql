begin;

-- Preserve the inspected live Market Hub routine and its auth/stock/art rules.
do $$
declare body text;anchor text;replacement text;
begin
 body:=pg_get_functiondef('public.bf_market_state()'::regprocedure);
 anchor:='''purchased'',purchase.id is not null';
 if strpos(body,anchor)=0 or strpos(body,'''owned_copies''')>0 then
  raise exception 'Unexpected Market Hub ownership definition; inspect before applying';
 end if;
 replacement:=anchor||',
      ''owned_copies'',coalesce((select sum(owned.copies) from public.cards owned
        where owned.owner_id=uid and owned.source_catalog_id=animal.id),0)';
 execute replace(body,anchor,replacement);
end $$;

notify pgrst,'reload schema';
commit;
