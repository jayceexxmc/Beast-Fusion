begin;
set local lock_timeout='5s';

-- Deliver crate entitlements, not ten nested purchases/openings. The recipient
-- row lock and final receipt keep coins, cosmetics and inventory atomic and
-- replay-safe. Existing claimed receipts and their opening history stay intact.
do $patch$
declare
 definition text;
 old_branch text:=$old$elsif g->>'kind'='crate' then
   t:=public.bf_crate_config(g->>'key');
   if not coalesce((t->>'available')::boolean,false) then raise exception 'Gift crate is temporarily unavailable';end if;
   cost:=(t->>'cost')::integer*qty;req:=md5('inbox:crate:'||uid||':'||m.id||':'||idx)::uuid;
   perform public.bf_credit_coins(uid,'inbox:crate-fund:'||m.id||':'||idx,'admin',cost,jsonb_build_object('message_id',m.id,'free_crate',g->>'key'));
   result:=public.bf_buy_crates(req,qty,g->>'key');
   update public.bf_crate_openings set reward_source='inbox' where user_id=uid and id in
    (select (x->>'id')::uuid from jsonb_array_elements(result->'openings')x);
   select jsonb_agg(to_jsonb(o) order by x.ord) into batch_openings from jsonb_array_elements(result->'openings') with ordinality x(value,ord)
    join public.bf_crate_openings o on o.id=(x.value->>'id')::uuid;
   update public.bf_crate_batches set openings=batch_openings where user_id=uid and request_id=req;
   openings:=openings||coalesce(batch_openings,'[]');$old$;
 new_branch text:=$new$elsif g->>'kind'='crate' then
   if qty is null or qty not between 1 and 20 then raise exception 'Invalid gift crate quantity';end if;
   if not exists(select 1 from public.bf_crate_types where key=g->>'key') then
    raise exception 'Gift crate type not found';
   end if;
   -- Pool availability belongs to opening, not collecting an already-issued
   -- gift. No shop rebuild, artificial purchase funding, or buy-ten bonus.
   insert into public.bf_crate_inventory(user_id,crate_key,quantity)
    values(uid,g->>'key',qty)
    on conflict(user_id,crate_key) do update
     set quantity=bf_crate_inventory.quantity+excluded.quantity,updated_at=clock_timestamp()
     where bf_crate_inventory.quantity<=1000000-excluded.quantity
    returning quantity into crate_stock;
   if not found then raise exception 'Crate inventory limit reached; open some crates before claiming';end if;
   stored_crates:=stored_crates||jsonb_build_array(
    jsonb_build_object('crate_key',g->>'key','name',g->>'name','quantity',qty));$new$;
 receipt_anchor text:=$receipt$,'openings',openings,'already_applied',false)$receipt$;
 receipt_replacement text:=$receipt$,'openings',openings,'stored_crates',stored_crates,'already_applied',false)$receipt$;
begin
 definition:=pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
 if position(new_branch in definition)>0 and position(receipt_replacement in definition)>0 then
  return;
 end if;
 if position(old_branch in definition)=0
   or position('cost integer;' in definition)=0
   or position(receipt_anchor in definition)=0 then
  raise exception 'Inspect the current Inbox claim function before applying this migration';
 end if;
 definition:=replace(definition,old_branch,new_branch);
 definition:=replace(definition,'cost integer;',
  'cost integer;stored_crates jsonb:=''[]'';crate_stock integer;');
 definition:=replace(definition,receipt_anchor,receipt_replacement);
 execute definition;
end $patch$;

notify pgrst,'reload schema';
commit;
