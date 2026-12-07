begin;
create table public.bf_crate_batches (
 user_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null,quantity integer not null check(quantity between 1 and 10),
 cost integer not null check(cost>0),openings jsonb not null check(jsonb_typeof(openings)='array'),
 created_at timestamptz not null default now(),primary key(user_id,request_id)
);
alter table public.bf_crate_batches enable row level security;
revoke all on public.bf_crate_batches from public,anon,authenticated;
create function public.bf_buy_crates(p_request uuid,p_quantity integer) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();receipt public.bf_crate_batches;wallet public.bf_wallets;
 rules public.bf_economy_rules;result jsonb;openings jsonb:='[]';i integer;child uuid;cost integer;
begin
 if uid is null then raise exception 'Sign in to purchase crates'; end if;
 if p_request is null or p_quantity is null or p_quantity not between 1 and 10 then raise exception 'Choose 1 to 10 crates'; end if;
 -- Same ordering/lock as single purchases and care: all-or-nothing batch settlement.
 perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
 insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
 select * into wallet from public.bf_wallets where user_id=uid for update;
 select * into receipt from public.bf_crate_batches where user_id=uid and request_id=p_request;
 if receipt.request_id is not null then
  if receipt.quantity<>p_quantity then raise exception 'This purchase receipt has a different quantity'; end if;
  return jsonb_build_object('state',public.bf_economy_state(),'opening',receipt.openings->(p_quantity-1),
    'openings',receipt.openings,'change',jsonb_build_object('kind','crate','amount',-receipt.cost,'already_applied',true));
 end if;
 select * into rules from public.bf_economy_rules;
 cost:=rules.crate_cost*p_quantity;
 if wallet.balance<cost then raise exception 'Not enough coins to buy these crates'; end if;
 for i in 1..p_quantity loop
  child:=md5('beast-fusion-crate-batch:'||uid||':'||p_request||':'||i)::uuid;
  result:=public.bf_economy_action('buy_crate',jsonb_build_object('request_id',child,'crate','wild'));
  if coalesce((result->'change'->>'already_applied')::boolean,false) then raise exception 'Crate receipt collision; use a new purchase request'; end if;
  openings:=openings||jsonb_build_array(result->'opening');
 end loop;
 insert into public.bf_crate_batches(user_id,request_id,quantity,cost,openings) values(uid,p_request,p_quantity,cost,openings);
 return jsonb_build_object('state',public.bf_economy_state(),'opening',openings->(p_quantity-1),
  'openings',openings,'change',jsonb_build_object('kind','crate','amount',-cost,'already_applied',false));
end $$;
revoke all on function public.bf_buy_crates(uuid,integer) from public,anon,authenticated;
grant execute on function public.bf_buy_crates(uuid,integer) to authenticated;
commit;
