begin;
set local lock_timeout='5s';

-- Historical receipts stay unchanged: only new purchases can earn this promotion.
alter table public.bf_crate_inventory_purchases
  add column if not exists bonus_quantity integer not null default 0;
alter table public.bf_crate_inventory_purchases
  drop constraint if exists bf_crate_inventory_purchases_bonus_quantity_check;
alter table public.bf_crate_inventory_purchases
  add constraint bf_crate_inventory_purchases_bonus_quantity_check
  check (bonus_quantity in (0,1) and (bonus_quantity=0 or quantity=10));

create or replace function public.bf_purchase_crate_inventory(p_request uuid,p_quantity integer,p_crate text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();cfg jsonb;cost integer;w public.bf_wallets;
 old public.bf_crate_inventory_purchases;old_batch public.bf_crate_batches;
 stock integer;bonus integer;received integer;
begin
 if uid is null then raise exception 'Sign in to buy crates';end if;
 if p_request is null or p_quantity is null or p_quantity not between 1 and 10
   then raise exception 'Choose 1 to 10 crates';end if;
 if p_crate is null or p_crate in('mythic_plus','unique')
   then raise exception 'This crate is not sold in the earned-coin shop';end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
 insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
 select * into w from public.bf_wallets where user_id=uid for update;
 select * into old from public.bf_crate_inventory_purchases where user_id=uid and request_id=p_request;
 if found then
  if old.quantity<>p_quantity or old.crate_key<>p_crate then raise exception 'This purchase receipt has different details';end if;
  return jsonb_build_object('state',public.bf_economy_state(),
   'purchase',jsonb_build_object('crate_key',old.crate_key,'paid_quantity',old.quantity,
     'bonus_quantity',old.bonus_quantity,'received_quantity',old.quantity+old.bonus_quantity),
   'change',jsonb_build_object('kind','crate_inventory','amount',-old.cost,'already_applied',true));
 end if;
 -- Never convert an old immediate-open receipt into another inventory purchase.
 select * into old_batch from public.bf_crate_batches where user_id=uid and request_id=p_request;
 if found then
  if old_batch.quantity<>p_quantity or old_batch.crate_key<>p_crate then raise exception 'This purchase receipt has different details';end if;
  return jsonb_build_object('state',public.bf_economy_state(),
   'change',jsonb_build_object('kind','crate','amount',-old_batch.cost,'already_applied',true));
 end if;
 cfg:=public.bf_crate_config(p_crate);
 if coalesce((cfg->>'reward_only')::boolean,false) then raise exception 'This crate is not sold in the earned-coin shop';end if;
 if not coalesce((cfg->>'available')::boolean,false) then raise exception '%',cfg->>'unavailable_reason';end if;
 cost:=(cfg->>'cost')::integer*p_quantity;
 bonus:=case when p_quantity=10 then 1 else 0 end;
 received:=p_quantity+bonus;
 if w.balance<cost then raise exception 'Not enough coins to buy these crates';end if;
 select quantity into stock from public.bf_crate_inventory where user_id=uid and crate_key=p_crate for update;
 if coalesce(stock,0)+received>1000000 then raise exception 'Crate inventory limit reached';end if;
 insert into public.bf_crate_inventory(user_id,crate_key,quantity) values(uid,p_crate,received)
  on conflict(user_id,crate_key) do update
   set quantity=bf_crate_inventory.quantity+excluded.quantity,updated_at=clock_timestamp()
  returning quantity into stock;
 if stock>1000000 then raise exception 'Crate inventory limit reached';end if;
 insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
  values(uid,'crate-inventory:'||p_request,'crate',-cost,
   jsonb_build_object('crate_key',p_crate,'quantity',p_quantity,'bonus_quantity',bonus,
     'received_quantity',received,'stored_unopened',true));
 update public.bf_wallets set balance=balance-cost,updated_at=clock_timestamp() where user_id=uid;
 insert into public.bf_crate_inventory_purchases(user_id,request_id,crate_key,quantity,cost,bonus_quantity)
  values(uid,p_request,p_crate,p_quantity,cost,bonus);
 return jsonb_build_object('state',public.bf_economy_state(),
  'purchase',jsonb_build_object('crate_key',p_crate,'paid_quantity',p_quantity,
    'bonus_quantity',bonus,'received_quantity',received),
  'change',jsonb_build_object('kind','crate_inventory','amount',-cost,'already_applied',false));
end $$;
revoke all on function public.bf_purchase_crate_inventory(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.bf_purchase_crate_inventory(uuid,integer,text) to authenticated;

-- The purchase is still capped at 10 paid crates, but "Open now" must handle all 11.
alter table public.bf_crate_inventory_opens
 drop constraint bf_crate_inventory_opens_quantity_check;
alter table public.bf_crate_inventory_opens
 add constraint bf_crate_inventory_opens_quantity_check check(quantity between 1 and 11);
do $patch$
declare definition text;old_guard text:='p_quantity not between 1 and 10';
begin
 definition:=pg_get_functiondef('public.bf_open_crate_inventory(uuid,integer,text)'::regprocedure);
 if position(old_guard in definition)>0 then
  definition:=replace(definition,old_guard,'p_quantity not between 1 and 11');
  definition:=replace(definition,'Choose 1 to 10 crates','Choose 1 to 11 crates');
  execute definition;
 elsif position('p_quantity not between 1 and 11' in definition)=0 then
  raise exception 'Inspect the current inventory opening function before applying this migration';
 end if;
 -- Keep the existing economy-state wrapper and its ACLs, exposing the promotion
 -- only after the server can actually honor it.
 definition:=pg_get_functiondef('public.bf_economy_state()'::regprocedure);
 if position('crate_purchase_bonus' in definition)=0 then
  if position('return result;' in definition)=0 then
   raise exception 'Inspect the current economy-state function before applying this migration';
  end if;
  execute replace(definition,'return result;',
   'return result||jsonb_build_object(''crate_purchase_bonus'',jsonb_build_object(''buy'',10,''free'',1));');
 end if;
end $patch$;
notify pgrst,'reload schema';
commit;
