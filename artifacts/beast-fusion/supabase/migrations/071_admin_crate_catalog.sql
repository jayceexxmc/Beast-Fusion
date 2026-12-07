begin;

-- Extend the existing catalog so all existing consumers (store, receipts,
-- inbox gifts, odds, and crate-opening calls) use one server-owned definition.
alter table public.bf_crate_types
 add column card_count integer not null default 3,
 add column guaranteed_new_cards integer not null default 1,
 add column guaranteed_duplicate_cards integer not null default 0,
 add column duplicate_chance integer not null default 30,
 add column bonus_copy_chance integer not null default 5,
 add column food_min integer not null default 1,
 add column food_max integer not null default 10,
 add column fusion_cell_chance integer not null default 5,
 add column coins_min integer not null default 0,
 add column coins_max integer not null default 0,
 add column image_path text,
 add column enabled boolean not null default true;
alter table public.bf_crate_types
 add constraint bf_crate_types_card_count_range check(card_count between 1 and 20),
 add constraint bf_crate_types_guaranteed_new_range check(guaranteed_new_cards between 0 and 20),
 add constraint bf_crate_types_guaranteed_duplicate_range check(guaranteed_duplicate_cards between 0 and 20),
 add constraint bf_crate_types_duplicate_chance_range check(duplicate_chance between 0 and 100),
 add constraint bf_crate_types_bonus_copy_chance_range check(bonus_copy_chance between 0 and 100),
 add constraint bf_crate_types_food_range check(food_min between 0 and 100000 and food_max between food_min and 100000),
 add constraint bf_crate_types_cell_chance_range check(fusion_cell_chance between 0 and 100),
 add constraint bf_crate_types_coins_range check(coins_min between 0 and 1000000 and coins_max between coins_min and 1000000),
 add constraint bf_crate_types_card_mix check(guaranteed_new_cards+guaranteed_duplicate_cards<=card_count),
 add constraint bf_crate_types_shared_image_path check(image_path is null or image_path like 'catalog/%');

do $$
declare c record;
begin
 for c in select conname,pg_get_constraintdef(oid) d from pg_constraint where conrelid='public.bf_crate_types'::regclass and contype='c'
 loop
  if c.d like '%array_length(rarity_weights, 1) = 5%' then execute format('alter table public.bf_crate_types drop constraint %I',c.conname);end if;
 end loop;
end$$;
create function public.bf_crate_weights_valid(p_weights integer[]) returns boolean
language sql immutable parallel safe as $$
 select p_weights is null or (array_length(p_weights,1) in(5,6) and 0<=all(p_weights) and
  coalesce(p_weights[1],0)+coalesce(p_weights[2],0)+coalesce(p_weights[3],0)+coalesce(p_weights[4],0)+
  coalesce(p_weights[5],0)+coalesce(p_weights[6],0)=10000)
$$;
alter table public.bf_crate_types add constraint bf_crate_types_rarity_weights_length
 check(public.bf_crate_weights_valid(rarity_weights));
update public.bf_crate_types set
 card_count=case when key='fusion' then 5 else 3 end,
 guaranteed_new_cards=case when key='fusion' then 0 else 1 end,
 guaranteed_duplicate_cards=case when key='fusion' then 5 else 0 end,
 duplicate_chance=case key when 'fusion' then 100 when 'enchanted' then 20 when 'mythic' then 10 when 'mythic_plus' then 10 else 30 end,
 bonus_copy_chance=case when key='fusion' then 0 else 5 end;

alter table public.bf_crate_openings
 add column crate_name text,
 add column crate_image_path text,
 add column bonus_coins integer not null default 0 check(bonus_coins between 0 and 1000000);
create unique index bf_crate_types_name_case_insensitive on public.bf_crate_types(lower(name));

alter function public.bf_crate_config(text) rename to bf_crate_config_before_admin_catalog;

create function public.bf_crate_config(p_key text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare cfg jsonb;c public.bf_crate_types;uid uuid:=auth.uid();unowned integer;capacity integer;ready boolean;
begin
 cfg:=public.bf_crate_config_before_admin_catalog(p_key);
 select * into c from public.bf_crate_types where key=p_key;
 if not found then raise exception 'Unknown crate';end if;
 select coalesce((cfg->>'unowned_count')::integer,0) into unowned;
 select coalesce(sum(99-k.copies),0)::integer into capacity
  from public.bf_crate_candidates(uid,p_key,true) a join public.cards k on k.id=a.card_id;
 ready:=case when c.guaranteed_new_cards>0 then unowned>=c.guaranteed_new_cards
  when c.guaranteed_duplicate_cards>0 then capacity>=c.guaranteed_duplicate_cards
  else unowned>0 or capacity>0 end;
 cfg:=cfg||jsonb_build_object(
  'name',c.name,'key',c.key,'cost',coalesce(c.fixed_cost,ceil((select crate_cost from public.bf_economy_rules)*c.cost_multiplier)::integer),
  'element',c.element,'card_count',c.card_count,'guaranteed_new_cards',c.guaranteed_new_cards,
  'guaranteed_duplicate_cards',c.guaranteed_duplicate_cards,'duplicate_chance',c.duplicate_chance,
  'new_card_chance',100-c.duplicate_chance,'bonus_copy_chance',c.bonus_copy_chance,
  'food_min',c.food_min,'food_max',c.food_max,'fusion_cell_chance',c.fusion_cell_chance,
  'coins_min',c.coins_min,'coins_max',c.coins_max,'image_path',c.image_path,'enabled',c.enabled,
  'available',coalesce((cfg->>'available')::boolean,false) and c.enabled and ready,
  'unavailable_reason',case when not c.enabled then 'This crate is not available right now.'
   when not ready and c.guaranteed_duplicate_cards>0 then 'There are not enough eligible copies available to fill this crate.'
   when not ready and c.guaranteed_new_cards>0 then 'There are not enough new eligible cards available to fill this crate.'
   when not coalesce((cfg->>'available')::boolean,false) then cfg->>'unavailable_reason'
   else null end,
  'draw_rule',case when c.key='fusion' then 'All cards are guaranteed extra copies; no new species are awarded.'
   else c.guaranteed_new_cards||' guaranteed new card(s), '||c.guaranteed_duplicate_cards||' guaranteed duplicate(s); remaining cards each roll '||
    c.duplicate_chance||'% duplicate / '||(100-c.duplicate_chance)||'% new. If new cards run out, remaining draws may be duplicates.' end);
 return cfg;
end$$;

-- The catalog row is the only trusted source for drop counts and guarantee order.
do $$
declare d text;old text;
begin
 d:=pg_get_functiondef('public.bf_grant_crate_cards(uuid,text)'::regprocedure);
 old:=$old$for i in 1..(cfg->>'card_count')::integer loop
  is_duplicate:=p_key='fusion' or (i>1 and public.bf_random_int(100)<(cfg->>'duplicate_chance')::integer);$old$;
 if strpos(d,old)=0 then raise exception 'Crate draw definition changed; review custom-card guarantees before migration';end if;
 d:=replace(d,old,$new$for i in 1..(cfg->>'card_count')::integer loop
  is_duplicate:=i<=(cfg->>'guaranteed_duplicate_cards')::integer or
   (i>(cfg->>'guaranteed_duplicate_cards')::integer+(cfg->>'guaranteed_new_cards')::integer
    and public.bf_random_int(100)<(cfg->>'duplicate_chance')::integer);$new$);
 execute d;
end$$;

create or replace function public.bf_crate_bonus_copy() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.cards;cfg jsonb;
begin
 cfg:=public.bf_crate_config(new.crate_key);
 if public.bf_random_int(100)<coalesce((cfg->>'bonus_copy_chance')::integer,5) then
  select * into c from public.cards where owner_id=new.user_id and copies<99 and id in
   (select (x->>'id')::uuid from jsonb_array_elements(new.cards) x) order by gen_random_uuid() limit 1 for update;
  if c.id is not null then
   update public.cards set copies=copies+1 where id=c.id returning * into c;
   update public.bf_crate_openings set cards=cards||jsonb_build_array(to_jsonb(c)),bonus_copy_card_id=c.id where id=new.id;
  end if;
 end if;
 return new;
end$$;

create function public.bf_snapshot_crate_catalog() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare cfg jsonb;
begin
 cfg:=public.bf_crate_config(new.crate_key);
 new.crate_name:=cfg->>'name';new.crate_image_path:=cfg->>'image_path';
 return new;
end$$;
create trigger bf_snapshot_crate_catalog before insert on public.bf_crate_openings
 for each row execute function public.bf_snapshot_crate_catalog();

alter function public.bf_economy_action(text,jsonb) rename to bf_economy_action_before_admin_crates;
create function public.bf_economy_action(p_action text,p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;cfg jsonb;o public.bf_crate_openings;uid uuid:=auth.uid();v_food integer;v_cells integer;v_coins integer;v_chance integer;
begin
 result:=public.bf_economy_action_before_admin_crates(p_action,p_payload);
 if p_action='buy_crate' and not coalesce((result->'change'->>'already_applied')::boolean,false)
   and result->'opening'->>'id' is not null then
  select * into o from public.bf_crate_openings where id=(result->'opening'->>'id')::uuid for update;
  cfg:=public.bf_crate_config(o.crate_key);
  v_food:=(cfg->>'food_min')::integer+public.bf_random_int((cfg->>'food_max')::integer-(cfg->>'food_min')::integer+1);
  if v_food<>o.food then
   update public.bf_care_wallets as w set food=w.food+v_food-o.food where w.user_id=uid;
   update public.bf_crate_openings set food=v_food where id=o.id returning * into o;
  end if;
  v_chance:=(cfg->>'fusion_cell_chance')::integer;
  if v_chance<>5 then
   v_cells:=case when public.bf_random_int(100)<v_chance then 1 else 0 end;
   if v_cells<>o.fusion_cells then
    update public.bf_care_wallets as w set fusion_cells=w.fusion_cells+v_cells-o.fusion_cells where w.user_id=uid;
    update public.bf_crate_openings set fusion_cells=v_cells where id=o.id returning * into o;
   end if;
  end if;
  v_coins:=(cfg->>'coins_min')::integer+public.bf_random_int((cfg->>'coins_max')::integer-(cfg->>'coins_min')::integer+1);
  if v_coins>0 then
   perform public.bf_credit_coins(uid,'crate-bonus:'||o.id,'crate',v_coins,jsonb_build_object('opening_id',o.id,'crate_key',o.crate_key,'reward','bonus_coins'));
   update public.bf_crate_openings set bonus_coins=v_coins where id=o.id returning * into o;
  end if;
  result:=result||jsonb_build_object('state',public.bf_economy_state(),'opening',to_jsonb(o));
 end if;
 return result;
end$$;

create or replace function public.bf_economy_state() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;items jsonb;
begin
 result:=public.bf_economy_state_base();
 result:=result||jsonb_build_object('battle_streak',(select jsonb_build_object('current',coalesce(s.current_streak,0),'next_bonus',(coalesce(s.current_streak,0)+1)*5)
  from (select auth.uid() uid) u left join public.bf_arena_streaks s on s.user_id=u.uid));
 select coalesce(jsonb_agg(e||jsonb_build_object('fusion_cells',o.fusion_cells,'food',o.food,'crate_key',o.crate_key,
  'crate_name',o.crate_name,'crate_image_path',o.crate_image_path,'bonus_coins',o.bonus_coins,
  'bonus_copy_card_id',o.bonus_copy_card_id,'variant',o.variant,'reward_source',o.reward_source)),'[]') into items
  from jsonb_array_elements(result->'openings') e join public.bf_crate_openings o on o.id=(e->>'id')::uuid;
 return result||jsonb_build_object(
  'crates',(select jsonb_agg(public.bf_crate_config(key) order by (key='mythic_plus'),name,key) from public.bf_crate_types),
  'openings',items,
  'fusion_cells',coalesce((select fusion_cells from public.bf_care_wallets where user_id=auth.uid()),0),
  'crate',public.bf_crate_config('wild'));
end$$;

create function public.bf_admin_crate_catalog() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare items jsonb;
begin
 if auth.uid() is null or not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('offer',public.bf_crate_config(c.key))
  order by (c.key='mythic_plus'),c.name,c.key),'[]'::jsonb) into items from public.bf_crate_types c;
 return jsonb_build_object('crates',items);
end$$;

create function public.bf_admin_save_crate(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
 uid uuid:=auth.uid();k text;v_name text;v_image text;v_element text;weights integer[];existing public.bf_crate_types;is_new boolean;
 v_cost integer;v_cards integer;v_new_count integer;v_duplicate_count integer;v_duplicate_chance integer;v_bonus_chance integer;
 v_food_min integer;v_food_max integer;v_cell_chance integer;v_coins_min integer;v_coins_max integer;v_enabled boolean;cols integer;
begin
 if uid is null or not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 perform pg_advisory_xact_lock(hashtextextended('bf-catalog-presentation',0));
 if jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid crate settings';end if;
 k:=nullif(p_payload->>'key','');v_name:=btrim(coalesce(p_payload->>'name',''));v_image:=nullif(p_payload->>'image_path','');v_element:=nullif(p_payload->>'element','');
 if k is null then k:='custom_'||replace(gen_random_uuid()::text,'-','');end if;
 select * into existing from public.bf_crate_types where key=k for update;
 is_new:=existing.key is null;
 if is_new and k!~'^custom_[0-9a-f]{32}$' then raise exception 'Invalid crate key';end if;
 if length(v_name) not between 2 and 64 then raise exception 'Give the crate a name from 2 to 64 characters';end if;
 if v_element not in('Air','Water','Earth') and v_element is not null then raise exception 'Choose all elements, Air, Water, or Earth';end if;
 if v_image is not null and (v_image!~'^catalog/[A-Za-z0-9_.-]+$' or not exists(
  select 1 from storage.objects where bucket_id='catalog-art' and storage.objects.name=v_image
   and metadata->>'mimetype' in('image/png','image/jpeg','image/webp')
   and (metadata->>'size')::bigint between 1 and 8388608)) then
  raise exception 'Upload valid administrator artwork to catalog-art first (PNG, JPEG, or WebP, maximum 8 MB)';
 end if;
 v_cost:=(p_payload->>'cost')::integer;v_cards:=(p_payload->>'card_count')::integer;
 v_new_count:=(p_payload->>'guaranteed_new_cards')::integer;v_duplicate_count:=(p_payload->>'guaranteed_duplicate_cards')::integer;
 v_duplicate_chance:=(p_payload->>'duplicate_chance')::integer;v_bonus_chance:=(p_payload->>'bonus_copy_chance')::integer;
 v_food_min:=(p_payload->>'food_min')::integer;v_food_max:=(p_payload->>'food_max')::integer;
 v_cell_chance:=(p_payload->>'fusion_cell_chance')::integer;v_coins_min:=(p_payload->>'coins_min')::integer;v_coins_max:=(p_payload->>'coins_max')::integer;
 v_enabled:=(p_payload->>'enabled')::boolean;
 if v_cost not between 1 and 1000000 or v_cards not between 1 and 20 or v_new_count not between 0 and 20 or v_duplicate_count not between 0 and 20
   or v_new_count+v_duplicate_count>v_cards or v_duplicate_chance not between 0 and 100 or v_bonus_chance not between 0 and 100
   or v_food_min not between 0 and 100000 or v_food_max not between v_food_min and 100000
   or v_cell_chance not between 0 and 100 or v_coins_min not between 0 and 1000000 or v_coins_max not between v_coins_min and 1000000
   or v_enabled is null then raise exception 'Check crate prices, counts, and reward amounts';end if;
 if not(p_payload ? 'rarity_weights') or p_payload->'rarity_weights'='null'::jsonb then weights:=null;
 else
  if jsonb_typeof(p_payload->'rarity_weights')<>'array' or jsonb_array_length(p_payload->'rarity_weights')<>6 then raise exception 'Choose six rarity weights or use the natural catalog mix';end if;
  select array_agg(x::integer order by ord),sum(x::integer) into weights,cols from
   jsonb_array_elements_text(p_payload->'rarity_weights') with ordinality a(x,ord);
  if cols<>10000 or array_position(weights,null) is not null or exists(select 1 from unnest(weights) x where x<0 or x>10000) then raise exception 'Rarity weights must total 100.00%%';end if;
 end if;
 if exists(select 1 from public.bf_crate_types as other_crate where lower(other_crate.name)=lower(v_name) and other_crate.key<>k) then raise exception 'Another crate already uses this name';end if;
 if is_new then
  insert into public.bf_crate_types(key,name,element,cost_multiplier,rarity_weights,fixed_cost,card_count,guaranteed_new_cards,guaranteed_duplicate_cards,duplicate_chance,bonus_copy_chance,food_min,food_max,fusion_cell_chance,coins_min,coins_max,image_path,enabled)
  values(k,v_name,v_element,1,weights,v_cost,v_cards,v_new_count,v_duplicate_count,v_duplicate_chance,v_bonus_chance,v_food_min,v_food_max,v_cell_chance,v_coins_min,v_coins_max,v_image,v_enabled);
 else
  update public.bf_crate_types as crate set name=v_name,element=v_element,rarity_weights=weights,fixed_cost=v_cost,card_count=v_cards,
   guaranteed_new_cards=v_new_count,guaranteed_duplicate_cards=v_duplicate_count,duplicate_chance=v_duplicate_chance,
   bonus_copy_chance=v_bonus_chance,food_min=v_food_min,food_max=v_food_max,fusion_cell_chance=v_cell_chance,
   coins_min=v_coins_min,coins_max=v_coins_max,image_path=v_image,enabled=v_enabled where crate.key=k;
 end if;
 return public.bf_admin_crate_catalog();
end$$;

create function public.bf_admin_crate_archive(p_key text,p_enabled boolean) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null or not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 if p_enabled is null then raise exception 'Choose whether the crate is available';end if;
 perform pg_advisory_xact_lock(hashtextextended('bf-catalog-presentation',0));
 if not exists(select 1 from public.bf_crate_types where key=p_key) then raise exception 'Crate not found';end if;
 if not p_enabled and not exists(select 1 from public.bf_crate_types where key<>p_key and key<>'mythic_plus' and enabled) then
  raise exception 'Keep at least one purchasable crate available';end if;
 update public.bf_crate_types set enabled=p_enabled where key=p_key;
 return public.bf_admin_crate_catalog();
end$$;

alter function public.bf_reward_odds() rename to bf_reward_odds_before_admin_crates;
create function public.bf_reward_odds() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;crates jsonb;
begin
 result:=public.bf_reward_odds_before_admin_crates();
 result:=jsonb_set(result,'{completion_card,note}',
  to_jsonb(coalesce(result#>>'{completion_card,note}','')||' Completed Checkers wins, losses and draws also qualify; resignations do not.'));
 select coalesce(jsonb_agg(public.bf_crate_config(c.key) order by (c.key='mythic_plus'),c.name,c.key),'[]'::jsonb)
 into crates from public.bf_crate_types c;
 return jsonb_set(result,'{crates}',crates,true);
end$$;

revoke all on public.bf_crate_types from public,anon,authenticated;
revoke all on function public.bf_crate_config(text),public.bf_crate_weights_valid(integer[]),
 public.bf_snapshot_crate_catalog(),public.bf_crate_bonus_copy() from public,anon,authenticated;
revoke all on function public.bf_admin_crate_catalog(),public.bf_admin_save_crate(jsonb),public.bf_admin_crate_archive(text,boolean) from public,anon,authenticated;
revoke all on function public.bf_reward_odds() from public,anon,authenticated;
revoke all on function public.bf_economy_state(),public.bf_economy_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_admin_crate_catalog(),public.bf_admin_save_crate(jsonb),public.bf_admin_crate_archive(text,boolean) to authenticated;
grant execute on function public.bf_reward_odds() to authenticated;
grant execute on function public.bf_economy_state(),public.bf_economy_action(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
