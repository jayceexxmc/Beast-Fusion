begin;
create table public.bf_crate_types (
 key text primary key, name text not null, element text check(element in('Air','Water','Earth')),
 cost_multiplier numeric not null check(cost_multiplier>0),
 rarity_weights integer[] check(rarity_weights is null or (
  array_length(rarity_weights,1)=5 and 0<=all(rarity_weights) and
  rarity_weights[1]+rarity_weights[2]+rarity_weights[3]+rarity_weights[4]+rarity_weights[5]=10000))
);
alter table public.bf_crate_types enable row level security;
revoke all on public.bf_crate_types from public,anon,authenticated;
insert into public.bf_crate_types values
 ('wild','Wild Crate',null,1,null),('water','Water Crate','Water',1.5,null),
 ('air','Air Crate','Air',1.5,null),('earth','Earth Crate','Earth',1.5,null),
 ('enchanted','Enchanted Crate',null,3,array[5000,3000,1500,400,100]),
 ('mythic','Mythic Crate',null,7.5,array[3000,3500,2300,900,300]);
alter table public.bf_crate_openings add column crate_key text not null default 'wild' references public.bf_crate_types(key);
alter table public.bf_crate_batches add column crate_key text not null default 'wild' references public.bf_crate_types(key);

-- These helpers are private. The client sees offers only through its authenticated economy state.
create function public.bf_crate_config(p_key text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.bf_crate_types;r public.bf_economy_rules;n integer;counts integer[];odds jsonb:='[]';
 tiers text[]:=array['common','uncommon','rare','epic','mythical'];i integer;ready boolean;
begin
 select * into c from public.bf_crate_types where key=p_key;
 if not found then raise exception 'Unknown crate'; end if;
 select * into r from public.bf_economy_rules;
 select count(*),array[
  count(*) filter(where rarity='common'),count(*) filter(where rarity='uncommon'),
  count(*) filter(where rarity='rare'),count(*) filter(where rarity='epic'),
  count(*) filter(where rarity='mythical')]::integer[] into n,counts
 from public.bf_animal_catalog where c.element is null or element=c.element;
 ready:=n>=r.crate_cards;
 for i in 1..5 loop
  if c.rarity_weights is not null and c.rarity_weights[i]>0 and counts[i]=0 then ready:=false; end if;
  odds:=odds||jsonb_build_array(jsonb_build_object('rarity',tiers[i],'percentage',
   case when c.rarity_weights is null then counts[i]*100.0/greatest(n,1) else c.rarity_weights[i]/100.0 end));
 end loop;
 return jsonb_build_object('key',c.key,'name',c.name,'element',c.element,
  'cost',ceil(r.crate_cost*c.cost_multiplier)::integer,'card_count',r.crate_cards,
  'catalog_size',n,'odds',odds,'available',ready,
  'unavailable_reason',case when ready then null else 'This crate needs more eligible catalog animals. Contact the administrator.' end,
  'fusion_cell_chance',5);
end $$;

create function public.bf_crate_draw(p_key text,p_count integer) returns setof public.bf_animal_catalog
language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.bf_crate_types;cfg jsonb;i integer;j integer;roll integer;threshold integer;t public.bf_animal_catalog;
 tiers text[]:=array['common','uncommon','rare','epic','mythical'];
begin
 cfg:=public.bf_crate_config(p_key);
 if not (cfg->>'available')::boolean then raise exception '%',cfg->>'unavailable_reason'; end if;
 if p_count is null or p_count<>(cfg->>'card_count')::integer then raise exception 'Invalid crate card count'; end if;
 select * into c from public.bf_crate_types where key=p_key;
 if c.rarity_weights is null then
  return query select * from public.bf_animal_catalog a where c.element is null or a.element=c.element order by gen_random_uuid() limit p_count;
 else
  for i in 1..p_count loop
   roll:=public.bf_random_int(10000);threshold:=0;
   for j in 1..5 loop
    threshold:=threshold+c.rarity_weights[j];
    if roll<threshold then
     select * into t from public.bf_animal_catalog where rarity=tiers[j] order by gen_random_uuid() limit 1;
     if not found then raise exception 'Selected rarity is unavailable'; end if;
     return next t;exit;
    end if;
   end loop;
  end loop;
 end if;
end $$;
revoke all on function public.bf_crate_config(text),public.bf_crate_draw(text,integer) from public,anon,authenticated;

-- Extend the established settlement rather than bypassing its copy stacking, discovery,
-- food/cell wrapper, ownership checks, locking or ledger.
do $$
declare d text;old text;
begin
 d:=pg_get_functiondef('public.bf_economy_action_base(text,jsonb)'::regprocedure);
 old:='opening public.bf_crate_openings;';
 if position(old in d)=0 then raise exception 'Unexpected economy declaration'; end if;
 d:=replace(d,old,'cfg jsonb; opening public.bf_crate_openings;');
 old:='if coalesce(p_payload->>''crate'','''')<>''wild'' then raise exception ''Unknown crate''; end if;';
 if position(old in d)=0 then raise exception 'Unexpected crate validation'; end if;
 d:=replace(d,old,$s$cfg:=public.bf_crate_config(p_payload->>'crate');
    r.crate_cost:=(cfg->>'cost')::integer;
    r.crate_cards:=(cfg->>'card_count')::integer;$s$);
 old:='if opening.id is not null then';
 if position(old in d)=0 then raise exception 'Unexpected opening replay'; end if;
 d:=replace(d,old,$s$if opening.id is not null then
      if opening.crate_key<>p_payload->>'crate' then raise exception 'This purchase receipt has a different crate'; end if;$s$);
 old:='for template in select * from public.bf_animal_catalog order by gen_random_uuid() limit r.crate_cards loop';
 if position(old in d)=0 then raise exception 'Unexpected crate draw'; end if;
 d:=replace(d,old,'for template in select * from public.bf_crate_draw(p_payload->>''crate'',r.crate_cards) loop');
 old:='insert into public.bf_crate_openings(user_id,request_id,cost,cards) values(uid,req,r.crate_cost,cards)';
 if position(old in d)=0 then raise exception 'Unexpected crate receipt'; end if;
 d:=replace(d,old,'insert into public.bf_crate_openings(user_id,request_id,cost,cards,crate_key) values(uid,req,r.crate_cost,cards,p_payload->>''crate'')');
 execute d;
 d:=pg_get_functiondef('public.bf_economy_state()'::regprocedure);
 old:='return result||jsonb_build_object(';
 if position(old in d)=0 then raise exception 'Unexpected economy state'; end if;
 d:=replace(d,old,$s$return result||jsonb_build_object('crates',
  (select jsonb_agg(public.bf_crate_config(key) order by array_position(array['wild','water','air','earth','enchanted','mythic'],key)) from public.bf_crate_types),$s$);
 old:='''food'',o.food';
 if position(old in d)=0 then raise exception 'Unexpected opening history'; end if;
 d:=replace(d,old,'''food'',o.food,''crate_key'',o.crate_key');
 execute d;
end $$;

create function public.bf_buy_crates(p_request uuid,p_quantity integer,p_crate text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();receipt public.bf_crate_batches;wallet public.bf_wallets;cfg jsonb;
 result jsonb;openings jsonb:='[]';i integer;child uuid;cost integer;
begin
 if uid is null then raise exception 'Sign in to purchase crates'; end if;
 if p_request is null or p_quantity is null or p_quantity not between 1 and 10 then raise exception 'Choose 1 to 10 crates'; end if;
 cfg:=public.bf_crate_config(p_crate);
 perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
 insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
 select * into wallet from public.bf_wallets where user_id=uid for update;
 select * into receipt from public.bf_crate_batches where user_id=uid and request_id=p_request;
 if receipt.request_id is not null then
  if receipt.quantity<>p_quantity then raise exception 'This purchase receipt has a different quantity'; end if;
  if receipt.crate_key<>p_crate then raise exception 'This purchase receipt has a different crate'; end if;
  return jsonb_build_object('state',public.bf_economy_state(),'opening',receipt.openings->(p_quantity-1),
   'openings',receipt.openings,'change',jsonb_build_object('kind','crate','amount',-receipt.cost,'already_applied',true));
 end if;
 if not (cfg->>'available')::boolean then raise exception '%',cfg->>'unavailable_reason'; end if;
 cost:=(cfg->>'cost')::integer*p_quantity;
 if wallet.balance<cost then raise exception 'Not enough coins to buy these crates'; end if;
 for i in 1..p_quantity loop
  child:=md5('beast-fusion-crate-batch:'||uid||':'||p_request||':'||i)::uuid;
  result:=public.bf_economy_action('buy_crate',jsonb_build_object('request_id',child,'crate',p_crate));
  if coalesce((result->'change'->>'already_applied')::boolean,false) then raise exception 'Crate receipt collision; use a new purchase request'; end if;
  openings:=openings||jsonb_build_array(result->'opening');
 end loop;
 insert into public.bf_crate_batches(user_id,request_id,quantity,cost,openings,crate_key) values(uid,p_request,p_quantity,cost,openings,p_crate);
 return jsonb_build_object('state',public.bf_economy_state(),'opening',openings->(p_quantity-1),
  'openings',openings,'change',jsonb_build_object('kind','crate','amount',-cost,'already_applied',false));
end $$;
-- Existing clients and pending Wild purchases retain the original two-argument RPC.
create or replace function public.bf_buy_crates(p_request uuid,p_quantity integer) returns jsonb
language sql security definer set search_path=public,pg_temp as $$
 select public.bf_buy_crates(p_request,p_quantity,'wild');
$$;
revoke all on function public.bf_buy_crates(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.bf_buy_crates(uuid,integer,text) to authenticated;
notify pgrst,'reload schema';
commit;
