begin;

alter table public.bf_store_orders drop constraint if exists bf_store_orders_sku_check;
alter table public.bf_store_orders add constraint bf_store_orders_sku_check
 check(sku in('coins-20000','custom-voucher','fusion-cells-5','fusion-cells-20','fusion-cells-50',
  'coin-shield-1','coin-shield-3','coin-shield-10','daily-spin-paid'));

alter table public.bf_store_orders drop constraint if exists bf_store_orders_check;
alter table public.bf_store_orders add constraint bf_store_orders_check
 check(buyer_eligibility_confirmed_at is null or price_cents=case sku
  when 'coins-20000' then round(500::numeric*quantity*(100-least(25,5*(quantity-1)))/100)::integer
  when 'custom-voucher' then round(500::numeric*quantity*(100-least(25,5*(quantity-1)))/100)::integer
  when 'fusion-cells-5' then round(100::numeric*quantity*(100-least(25,5*(quantity-1)))/100)::integer
  when 'fusion-cells-20' then round(300::numeric*quantity*(100-least(25,5*(quantity-1)))/100)::integer
  when 'fusion-cells-50' then round(500::numeric*quantity*(100-least(25,5*(quantity-1)))/100)::integer
  when 'coin-shield-1' then 100
  when 'coin-shield-3' then 200
  when 'coin-shield-10' then 500
  when 'daily-spin-paid' then round(100::numeric*quantity*(100-5*(quantity-1))/100)::integer
  else null::integer
 end);

create table public.bf_paid_spinner_progress(
 user_id uuid primary key references public.profiles(id) on delete cascade,
 paid_spin_count bigint not null default 0 check(paid_spin_count>=0),
 updated_at timestamptz not null default clock_timestamp()
);
create table public.bf_paid_spinner_receipts(
 user_id uuid not null references public.profiles(id) on delete cascade,
 order_id uuid not null references public.bf_store_orders(id) on delete cascade,
 item_index integer not null check(item_index between 1 and 10),
 paid_spin_number bigint not null check(paid_spin_number>0),
 receipt jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 primary key(order_id,item_index),
 unique(user_id,paid_spin_number)
);
alter table public.bf_paid_spinner_progress enable row level security;
alter table public.bf_paid_spinner_receipts enable row level security;
revoke all on public.bf_paid_spinner_progress,public.bf_paid_spinner_receipts from public,anon,authenticated;

create or replace function public.bf_paid_spinner_award_card(p_user uuid,p_category text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare selected_rarity text; animal record; owned public.cards; card_json jsonb;
begin
 if p_user is null or p_category not in('common','rare','epic','legendary','mythic','mythic_bonus') then
  raise exception 'Invalid paid spinner card reward';
 end if;
 selected_rarity:=case when p_category in('mythic','mythic_bonus') then 'mythical' else p_category end;
 select * into animal from public.bf_completion_animal_pool(p_user) a
  where a.rarity=selected_rarity order by random() limit 1;
 if not found then raise exception 'No eligible % cards remain; the spin was not recorded',selected_rarity;end if;
 select * into owned from public.cards c
  where c.owner_id=p_user and c.source_catalog_id=animal.id and c.rarity=selected_rarity and c.copies<99
  order by c.created_at limit 1 for update;
 if found then
  update public.cards set copies=copies+1 where id=owned.id returning * into owned;
 else
  insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
  values(p_user,animal.name,animal.element,animal.power,'Animal',animal.rarity,animal.id,animal.species,animal.art_seed,
   'A card won from the paid Daily Spinner. Power and rarity are unchanged from the catalog.')
  returning * into owned;
 end if;
 select to_jsonb(owned)||jsonb_build_object(
   'shared_name',coalesce(shared.name,animal.name),'shared_image_path',shared.image_path)
  into card_json
  from (select 1) as one left join public.bf_shared_defaults shared
   on shared.identity='animal:'||animal.id;
 return jsonb_build_object('kind','card','category',p_category,'rarity',selected_rarity,'card',card_json);
end $$;
revoke all on function public.bf_paid_spinner_award_card(uuid,text) from public,anon,authenticated;

create or replace function public.bf_paid_spinner_one(p_user uuid,p_order_id uuid,p_item_index integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare prior jsonb; spin_number bigint; roll integer; category text; reward jsonb;
 variant public.bf_card_variants; variant_json jsonb; bonus jsonb; receipt jsonb;
begin
 if p_user is null or p_order_id is null or p_item_index not between 1 and 10 then
  raise exception 'Invalid paid spinner receipt';
 end if;
 select receipt into prior from public.bf_paid_spinner_receipts
  where order_id=p_order_id and item_index=p_item_index;
 if prior is not null then return prior;end if;

 insert into public.bf_paid_spinner_progress(user_id,paid_spin_count)
  values(p_user,0) on conflict(user_id) do nothing;
 select paid_spin_count+1 into spin_number from public.bf_paid_spinner_progress
  where user_id=p_user for update;
 update public.bf_paid_spinner_progress set paid_spin_count=spin_number,updated_at=clock_timestamp()
  where user_id=p_user;

 roll:=public.bf_random_int(6);
 category:=case roll
  when 0 then 'common' when 1 then 'rare' when 2 then 'epic'
  when 3 then 'legendary' when 4 then 'mythic' else 'variant'
 end;
 if category='variant' then
  select v.* into variant
  from public.bf_crate_variant_pool pool
  join public.bf_card_variants v on v.id=pool.id
  where not exists(select 1 from public.bf_variant_ownership o where o.user_id=p_user and o.variant_id=v.id)
   and public.bf_variant_parent(v.parent_identity) is not null
   and (v.parent_identity like 'animal:%'
    or exists(select 1 from public.cards base where base.discovery_identity=v.parent_identity))
  order by random() limit 1 for update of v skip locked;
  if variant.id is null then
   insert into public.bf_ranked_inventory(user_id,variant_tokens)
   values(p_user,1) on conflict(user_id) do update
    set variant_tokens=public.bf_ranked_inventory.variant_tokens+1;
   reward:=jsonb_build_object('kind','variant_token','category','variant','quantity',1);
  else
   perform public.bf_ranked_base_card(p_user,variant.parent_identity);
   if variant.discovered_at is null then
    update public.bf_card_variants
     set founder_id=p_user,founder_username=(select username from public.profiles where id=p_user),
      discovered_at=clock_timestamp()
     where id=variant.id and discovered_at is null;
   end if;
   insert into public.bf_variant_ownership(user_id,variant_id)
    values(p_user,variant.id) on conflict do nothing;
   variant_json:=public.bf_variant_info(variant.id);
   reward:=jsonb_build_object('kind','variant','category','variant','variant',variant_json);
  end if;
 else
  reward:=public.bf_paid_spinner_award_card(p_user,category);
 end if;

 if spin_number%5=0 then
  bonus:=public.bf_paid_spinner_award_card(p_user,'mythic_bonus');
 end if;
 receipt:=jsonb_build_object('paid_spin_number',spin_number,'category',category,
  'reward',reward,'bonus_mythic',bonus);
 insert into public.bf_paid_spinner_receipts(user_id,order_id,item_index,paid_spin_number,receipt)
  values(p_user,p_order_id,p_item_index,spin_number,receipt);
 return receipt;
end $$;
revoke all on function public.bf_paid_spinner_one(uuid,uuid,integer) from public,anon,authenticated;

create or replace function public.bf_store_server(p_action text,p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $function$
declare
 o public.bf_store_orders; inserted boolean; v uuid; voucher_ids uuid[]; i integer;
 amount integer; receipt text; bal bigint; q integer; expected integer; base_price integer; shield_count integer;
 spin_rewards jsonb; spin_reward jsonb; spin_count bigint;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service only';end if;
 if p_action='create' then
  q:=(p_data->>'quantity')::integer;
  if coalesce((p_data->>'buyer_eligibility_confirmed')::boolean,false) is not true then
   raise exception 'Buyer age and country eligibility confirmation is required';
  end if;
  case p_data->>'sku'
   when 'coins-20000' then base_price:=500;
   when 'custom-voucher' then base_price:=500;
   when 'fusion-cells-5' then base_price:=100;
   when 'fusion-cells-20' then base_price:=300;
   when 'fusion-cells-50' then base_price:=500;
   when 'coin-shield-1' then base_price:=100;
   when 'coin-shield-3' then base_price:=200;
   when 'coin-shield-10' then base_price:=500;
   when 'daily-spin-paid' then base_price:=100;
   else raise exception 'Unknown store item';
  end case;
  if q<1 or q>10 then raise exception 'Invalid item quantity';end if;
  if p_data->>'sku' in('coin-shield-1','coin-shield-3','coin-shield-10') then
   if q<>1 then raise exception 'Choose one fixed Coin Shield pack';end if;
   expected:=base_price;
  elsif p_data->>'sku'='daily-spin-paid' then
   expected:=round(base_price::numeric*q*(100-5*(q-1))/100)::integer;
  else
   expected:=round(base_price::numeric*q*(100-least(25,5*(q-1)))/100)::integer;
  end if;
  if (p_data->>'price_cents')::integer is distinct from expected then
   raise exception 'Store price does not match the server offer';
  end if;
  if p_data->>'sku'='daily-spin-paid' and exists(
   select 1 from (values('common'),('rare'),('epic'),('legendary'),('mythical')) as r(rarity)
   where not exists(select 1 from public.bf_completion_animal_pool((p_data->>'user_id')::uuid) a where a.rarity=r.rarity)
  ) then raise exception 'Paid spins are paused because a card rarity pool is unavailable';end if;
  insert into public.bf_store_orders(user_id,request_id,sku,quantity,price_cents,plan_id,buyer_eligibility_confirmed_at)
  values((p_data->>'user_id')::uuid,(p_data->>'request_id')::uuid,p_data->>'sku',q,expected,
   p_data->>'plan_id',clock_timestamp())
  on conflict(user_id,request_id) do nothing returning * into o;
  inserted:=found;
  if not inserted then
   select * into o from public.bf_store_orders where user_id=(p_data->>'user_id')::uuid
    and request_id=(p_data->>'request_id')::uuid;
   if o.sku is distinct from p_data->>'sku' or o.quantity<>q or o.price_cents<>expected
    or o.plan_id is distinct from p_data->>'plan_id' then
    raise exception 'Request ID belongs to another purchase';
   end if;
  end if;
  return to_jsonb(o)||jsonb_build_object('claimed',inserted);
 elsif p_action='pending' then
  return coalesce((select jsonb_agg(to_jsonb(x)) from
   (select * from public.bf_store_orders where status='pending'
    order by coalesce(checked_at,created_at) limit 25)x),'[]'::jsonb);
 elsif p_action='find_checkout' then
  select * into o from public.bf_store_orders where checkout_id=p_data->>'checkout_id';
  return to_jsonb(o);
 end if;
 select * into o from public.bf_store_orders where id=(p_data->>'id')::uuid for update;
 if o.id is null then raise exception 'Purchase not found';end if;
 if p_action='get' then return to_jsonb(o);end if;
 if p_action='touch' then update public.bf_store_orders set checked_at=now() where id=o.id;return '{}';end if;
 if p_action='attach' then
  if o.status<>'creating' then raise exception 'Checkout is already attached';end if;
  update public.bf_store_orders set checkout_id=p_data->>'checkout_id',
   checkout_url=p_data->>'checkout_url',status='pending' where id=o.id returning * into o;
  return to_jsonb(o);
 elsif p_action='error' then
  update public.bf_store_orders set status='error' where id=o.id and status='creating';return '{}';
 elsif p_action='fulfill' then
  if o.status='fulfilled' then return o.result||jsonb_build_object('already_applied',true);end if;
  if o.status<>'pending' or o.checkout_id is distinct from p_data->>'checkout_id' then raise exception 'Wrong checkout';end if;
  receipt:=p_data->>'payment_id';
  if receipt is null or receipt not like 'pay_%' then raise exception 'Invalid payment';end if;
  insert into public.bf_store_receipts(payment_id,order_id,buyer_id)
   values(receipt,o.id,p_data->>'buyer_id');
  if o.sku='coins-20000' then
   amount:=20000*o.quantity;
   perform pg_advisory_xact_lock(hashtextextended('economy:'||o.user_id,0));
   insert into public.bf_wallets(user_id) values(o.user_id) on conflict do nothing;
   update public.bf_wallets set balance=balance+amount,updated_at=now()
    where user_id=o.user_id returning balance into bal;
   insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(o.user_id,'whop:'||receipt,'paid_store',amount,jsonb_build_object('order_id',o.id));
   o.result:=jsonb_build_object('coins',amount,'balance',bal);
  elsif o.sku='custom-voucher' then
   voucher_ids:='{}'::uuid[];
   for i in 1..o.quantity loop
    insert into public.bf_ranked_custom_requests(user_id,month,source,order_id,order_item_index)
     values(o.user_id,null,'paid',o.id,i) returning id into v;
    voucher_ids:=array_append(voucher_ids,v);
   end loop;
   o.result:=case when o.quantity=1 then jsonb_build_object('voucher_id',voucher_ids[1])
    else jsonb_build_object('voucher_ids',to_jsonb(voucher_ids)) end;
  elsif o.sku like 'coin-shield-%' then
   shield_count:=case o.sku when 'coin-shield-1' then 1 when 'coin-shield-3' then 3 else 10 end;
   perform public.bf_coin_shield_record(o.user_id,'store:'||receipt,'paid_store',shield_count,
    jsonb_build_object('order_id',o.id,'payment_id',receipt));
   select balance into amount from public.bf_coin_shields where user_id=o.user_id;
   o.result:=jsonb_build_object('coin_shields',shield_count,'balance',amount);
  elsif o.sku='daily-spin-paid' then
   perform pg_advisory_xact_lock(hashtextextended('economy:'||o.user_id,0));
   spin_rewards:='[]'::jsonb;
   for i in 1..o.quantity loop
    spin_reward:=public.bf_paid_spinner_one(o.user_id,o.id,i);
    spin_rewards:=spin_rewards||jsonb_build_array(spin_reward);
   end loop;
   select paid_spin_count into spin_count from public.bf_paid_spinner_progress where user_id=o.user_id;
   o.result:=jsonb_build_object('daily_spin_rewards',spin_rewards,'paid_spin_count',spin_count);
  else
   amount:=case o.sku when 'fusion-cells-5' then 5 when 'fusion-cells-20' then 20 else 50 end*o.quantity;
   insert into public.bf_care_wallets(user_id) values(o.user_id) on conflict do nothing;
   update public.bf_care_wallets set fusion_cells=fusion_cells+amount
    where user_id=o.user_id returning fusion_cells into bal;
   o.result:=jsonb_build_object('fusion_cells',amount,'balance',bal);
  end if;
  update public.bf_store_orders set status='fulfilled',result=o.result,fulfilled_at=now() where id=o.id;
  return o.result;
 else
  raise exception 'Unknown purchase action';
 end if;
end $function$;

notify pgrst,'reload schema';
commit;
