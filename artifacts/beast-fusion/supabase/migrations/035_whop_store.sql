begin;
create table public.bf_store_orders (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null, sku text not null check(sku in('coins-20000','custom-voucher')),
 quantity integer not null check(quantity between 1 and 10),
 price_cents integer not null check(price_cents>0),
 plan_id text not null, checkout_id text unique, checkout_url text,
 status text not null default 'creating' check(status in('creating','pending','fulfilled','error')),
 result jsonb, created_at timestamptz not null default now(), fulfilled_at timestamptz, checked_at timestamptz,
 unique(user_id,request_id),
 check(price_cents=500*quantity),
 check(sku='coins-20000' or quantity=1)
);
create index bf_store_pending on public.bf_store_orders(created_at) where status='pending';
create table public.bf_store_receipts(
 payment_id text primary key,order_id uuid not null unique references public.bf_store_orders(id) on delete cascade,
 buyer_id text,created_at timestamptz not null default now()
);
alter table public.bf_store_orders enable row level security;
alter table public.bf_store_receipts enable row level security;
revoke all on public.bf_store_orders,public.bf_store_receipts from public,anon,authenticated;
grant select on public.bf_store_orders to authenticated;
grant all on public.bf_store_orders,public.bf_store_receipts to service_role;
create policy bf_store_order_read on public.bf_store_orders for select to authenticated using(user_id=auth.uid());

-- Reuse the existing PG moderation and approval flow, without spending Fusion Cells.
alter table public.bf_ranked_custom_requests alter column month drop not null;
alter table public.bf_ranked_custom_requests add column source text not null default 'ranked'
 check(source in('ranked','paid'));
alter table public.bf_ranked_custom_requests add check((source='ranked' and month is not null) or (source='paid' and month is null));
alter table public.bf_ranked_custom_requests add column order_id uuid unique references public.bf_store_orders(id) on delete cascade;

alter table public.bf_coin_events drop constraint bf_coin_events_kind_check;
alter table public.bf_coin_events add constraint bf_coin_events_kind_check
 check(kind in('match','level','hourly','daily','crate','minigame','care','admin','paid_store'));

create function public.bf_store_state() returns jsonb
language sql security definer set search_path=public,pg_temp as $$
 select jsonb_build_object('orders',coalesce((select jsonb_agg(to_jsonb(x)) from
 (select id,sku,quantity,price_cents,status,checkout_url,result,created_at from public.bf_store_orders
 where user_id=auth.uid() order by created_at desc limit 50)x),'[]'::jsonb),
 'vouchers',coalesce((select jsonb_agg(to_jsonb(c)) from public.bf_ranked_custom_requests c
 where user_id=auth.uid() and source='paid'),'[]'::jsonb))
$$;

-- This function is NOT available to players. The API authenticates each user and
-- verifies the matching Whop payment before calling fulfill.
create function public.bf_store_server(p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare o public.bf_store_orders;inserted boolean;v uuid;amount integer;receipt text;bal bigint;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service only';end if;
 if p_action='create' then
  insert into public.bf_store_orders(user_id,request_id,sku,quantity,price_cents,plan_id)
  values((p_data->>'user_id')::uuid,(p_data->>'request_id')::uuid,p_data->>'sku',(p_data->>'quantity')::integer,
   (p_data->>'price_cents')::integer,p_data->>'plan_id') on conflict(user_id,request_id) do nothing returning * into o;
  inserted:=found;
  if not inserted then
   select * into o from public.bf_store_orders where user_id=(p_data->>'user_id')::uuid and request_id=(p_data->>'request_id')::uuid;
   if o.sku<>p_data->>'sku' or o.quantity<>(p_data->>'quantity')::integer or o.plan_id<>p_data->>'plan_id'
    then raise exception 'Request ID belongs to another purchase';end if;
  end if;return to_jsonb(o)||jsonb_build_object('claimed',inserted);
 elsif p_action='pending' then
  return coalesce((select jsonb_agg(to_jsonb(x)) from
   (select * from public.bf_store_orders where status='pending' order by coalesce(checked_at,created_at) limit 25)x),'[]'::jsonb);
 elsif p_action='find_checkout' then
  select * into o from public.bf_store_orders where checkout_id=p_data->>'checkout_id';return to_jsonb(o);
 end if;
 select * into o from public.bf_store_orders where id=(p_data->>'id')::uuid for update;
 if o.id is null then raise exception 'Purchase not found';end if;
 if p_action='get' then return to_jsonb(o);end if;
 if p_action='touch' then update public.bf_store_orders set checked_at=now() where id=o.id;return '{}';end if;
 if p_action='attach' then
  if o.status<>'creating' then raise exception 'Checkout is already attached';end if;
  update public.bf_store_orders set checkout_id=p_data->>'checkout_id',checkout_url=p_data->>'checkout_url',status='pending'
   where id=o.id returning * into o;return to_jsonb(o);
 elsif p_action='error' then
  update public.bf_store_orders set status='error' where id=o.id and status='creating';return '{}';
 elsif p_action='fulfill' then
  if o.status='fulfilled' then return o.result||jsonb_build_object('already_applied',true);end if;
  if o.status<>'pending' or o.checkout_id is distinct from p_data->>'checkout_id' then raise exception 'Wrong checkout';end if;
  receipt:=p_data->>'payment_id';
  if receipt is null or receipt not like 'pay_%' then raise exception 'Invalid payment';end if;
  insert into public.bf_store_receipts(payment_id,order_id,buyer_id) values(receipt,o.id,p_data->>'buyer_id');
  if o.sku='coins-20000' then
   amount:=20000*o.quantity;
   perform pg_advisory_xact_lock(hashtextextended('economy:'||o.user_id,0));
   insert into public.bf_wallets(user_id) values(o.user_id) on conflict do nothing;
   update public.bf_wallets set balance=balance+amount,updated_at=now() where user_id=o.user_id returning balance into bal;
   insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(o.user_id,'whop:'||receipt,'paid_store',amount,jsonb_build_object('order_id',o.id));
   o.result:=jsonb_build_object('coins',amount,'balance',bal);
  else
   insert into public.bf_ranked_custom_requests(user_id,month,source,order_id)
    values(o.user_id,null,'paid',o.id) returning id into v;
   o.result:=jsonb_build_object('voucher_id',v);
  end if;
  update public.bf_store_orders set status='fulfilled',result=o.result,fulfilled_at=now() where id=o.id;
  return o.result;
 else raise exception 'Unknown purchase action';end if;
end $$;
revoke all on function public.bf_store_server(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_store_server(text,jsonb) to service_role;
revoke all on function public.bf_store_state() from public,anon;
grant execute on function public.bf_store_state() to authenticated;
commit;
