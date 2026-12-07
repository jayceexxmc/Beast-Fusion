begin;
insert into public.bf_crate_types(key,name,cost_multiplier,rarity_weights,fixed_cost)
values('mythic_plus','Mythic+ Crate',1,array[2381,2778,1826,715,2300],100);
alter table public.bf_crate_openings drop constraint bf_crate_openings_reward_source_check;
alter table public.bf_crate_openings add check(reward_source in('care_level','inbox','ranked'));
alter function public.bf_variant_info(uuid) rename to bf_variant_info_before_ranked;
create function public.bf_variant_info(p_id uuid) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
 select public.bf_variant_info_before_ranked(p_id)||jsonb_build_object('ranked_prize',ranked_prize)
 from public.bf_card_variants where id=p_id
$$;
alter function public.bf_crate_config(text) rename to bf_crate_config_before_ranked;
create function public.bf_crate_config(p_key text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare c jsonb;allowed boolean;
begin
 c:=public.bf_crate_config_before_ranked(p_key);
 if p_key='mythic_plus' then
  allowed:=coalesce(current_setting('bf.rank_crate_open',true),'')=auth.uid()::text;
  c:=c||jsonb_build_object('reward_only',true,'duplicate_chance',10,'new_card_chance',90);
  if not allowed then c:=c||jsonb_build_object('available',false,'unavailable_reason','Earn Mythic+ crates in Ranked. Open stored rewards on the Ranked page.');end if;
 end if;return c;
end $$;
do $$declare d text;begin
 d:=rtrim(pg_get_viewdef('public.bf_crate_variant_pool'::regclass,true),E'; \n');
 execute 'create or replace view public.bf_crate_variant_pool as select pool.* from ('||d||') pool join public.bf_card_variants cv on cv.id=pool.id where not cv.ranked_prize';
 d:=pg_get_functiondef('public.bf_grant_crate_cards(uuid,text)'::regprocedure);
 d:=replace(d,'when ''mythic'' then 10','when ''mythic'' then 10 when ''mythic_plus'' then 10');execute d;
end $$;
create table public.bf_ranked_inventory(
 user_id uuid primary key references public.profiles(id) on delete cascade,
 mythic_plus integer not null default 0 check(mythic_plus>=0),
 unique_crates integer not null default 0 check(unique_crates>=0),
 variant_tokens integer not null default 0 check(variant_tokens>=0),
 milestones integer not null default 0 check(milestones>=0)
);
create table public.bf_ranked_actions(
 user_id uuid references public.profiles(id) on delete cascade,
 request_id uuid,action text not null,payload jsonb not null,result jsonb not null,
 primary key(user_id,request_id)
);
create table public.bf_ranked_effects(key text primary key,name text not null);
insert into public.bf_ranked_effects values
 ('aurora_wave','Aurora Wave'),('solar_shimmer','Solar Shimmer'),('galaxy_pulse','Galaxy Pulse'),
 ('ocean_wave','Ocean Wave'),('emerald_shimmer','Emerald Shimmer'),('ember_pulse','Ember Pulse'),
 ('starlight_shimmer','Starlight Shimmer'),('prism_wave','Prism Wave'),('eternal_pulse','Eternal Pulse'),('violet_shimmer','Violet Shimmer');
create table public.bf_ranked_effect_ownership(
 user_id uuid references public.profiles(id) on delete cascade,
 effect_key text references public.bf_ranked_effects(key),primary key(user_id,effect_key)
);
create table public.bf_ranked_seasons(month date primary key,settled_at timestamptz not null,results jsonb not null);
create table public.bf_ranked_custom_requests(
 id uuid primary key default gen_random_uuid(),user_id uuid references public.profiles(id) on delete cascade,
 month date not null,status text not null default 'available' check(status in('available','pending','approved','rejected')),
 name text,description text,power integer check(power between 0 and 10),element text check(element in('Air','Water','Earth')),
 admin_note text,card_id uuid references public.cards(id),unique(user_id,month)
);
do $$declare t text;begin
 foreach t in array array['bf_ranked_inventory','bf_ranked_actions','bf_ranked_effect_ownership','bf_ranked_custom_requests'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('create policy own_read on public.%I for select to authenticated using(user_id=auth.uid())',t);
  execute format('grant select on public.%I to authenticated',t);
 end loop;
end $$;
alter table public.bf_ranked_effects enable row level security;
alter table public.bf_ranked_seasons enable row level security;
create policy effect_metadata on public.bf_ranked_effects for select to authenticated using(true);
grant select on public.bf_ranked_effects to authenticated;
create function public.bf_rank_effect_guard() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.username_effect is not null and not exists(select 1 from public.bf_ranked_effect_ownership where user_id=new.id and effect_key=new.username_effect) then raise exception 'Earn this username effect first';end if;
 return new;
end $$;
create trigger bf_username_effect_ownership before insert or update on public.profiles for each row execute function public.bf_rank_effect_guard();

create function public.bf_ranked_base_card(p_user uuid,p_identity text) returns public.cards
language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.bf_animal_catalog;c public.cards;source public.cards;previous text;
begin
 select * into c from public.cards where owner_id=p_user and discovery_identity=p_identity limit 1;
 if c.id is not null then return c;end if;
 if p_identity like 'animal:%' then
  select * into a from public.bf_animal_catalog where id=substring(p_identity,8)::uuid;
  if a.id is not null then
   insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed)
   values(p_user,a.name,a.element,a.power,'Animal',a.rarity,a.id,a.species,a.art_seed) returning * into c;
   return c;
  end if;
 end if;
 select * into source from public.cards where discovery_identity=p_identity order by created_at limit 1;
 if source.id is not null and public.bf_variant_parent(p_identity) is not null then
  previous:=coalesce(current_setting('bf.rank_reward_grant',true),'');perform set_config('bf.rank_reward_grant',p_user::text,true);
  insert into public.cards(owner_id,name,element,secondary_element,tertiary_element,power,category,rarity,description,recipe,discovery_identity)
  values(p_user,coalesce(source.shared_name,public.bf_variant_parent(p_identity)),source.element,source.secondary_element,
   source.tertiary_element,source.power,source.category,source.rarity,'Base card restored for an earned variant.',source.recipe,p_identity) returning * into c;
  perform set_config('bf.rank_reward_grant',previous,true);return c;
 end if;
 raise exception 'This variant needs a supported animal base card';
end $$;
create function public.bf_ranked_variant(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.bf_card_variants;c public.cards;
begin
 select cv.* into v from public.bf_card_variants cv where cv.active and not cv.ranked_prize and cv.discovered_at is null
 and (cv.parent_identity like 'animal:%' or exists(select 1 from public.cards base where base.discovery_identity=cv.parent_identity))
 and (not(select art_only from public.bf_catalog_presentation) or cv.image_path is not null)
 order by gen_random_uuid() limit 1 for update skip locked;
 if v.id is null then return null;end if;
 c:=public.bf_ranked_base_card(p_user,v.parent_identity);
 update public.bf_card_variants set founder_id=p_user,founder_username=(select username from public.profiles where id=p_user),discovered_at=clock_timestamp()
 where id=v.id and discovered_at is null;
 insert into public.bf_variant_ownership(user_id,variant_id) values(p_user,v.id) on conflict do nothing;
 return public.bf_variant_info(v.id);
end $$;
create function public.bf_ranked_special_fusion(p_user uuid,p_name text,p_description text) returns public.cards
language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.cards;previous text:=coalesce(current_setting('bf.rank_reward_grant',true),'');
begin
 perform set_config('bf.rank_reward_grant',p_user::text,true);
 insert into public.cards(owner_id,name,element,secondary_element,tertiary_element,power,category,rarity,description,recipe,discovery_identity)
 values(p_user,p_name,'Air','Earth','Water',public.bf_random_int(11),'Fusion','mythical',p_description,
  jsonb_build_object('parents','[]'::jsonb,'reward','ranked_unique'),'ranked-unique:'||gen_random_uuid()) returning * into c;
 perform set_config('bf.rank_reward_grant',previous,true);return c;
end $$;
create function public.bf_ranked_payout(p_position integer) returns jsonb
language sql immutable as $$
 select jsonb_build_object('coins',case p_position when 1 then 100000 when 2 then 50000 when 3 then 25000 when 4 then 15000 when 5 then 10000
  else case when p_position<=10 then 3000 when p_position<=25 then 1500 else 750 end end,
 'fusion_cells',case when p_position=1 then 20 when p_position<=3 then 12 when p_position<=10 then 6 when p_position<=25 then 3 else 1 end,
 'mythic_plus',case when p_position=1 then 10 when p_position<=3 then 6 when p_position<=10 then 3 when p_position<=25 then 2 else 1 end,
 'unique_crates',case when p_position=1 then 10 else 0 end)
$$;
create function public.bf_ranked_settle() returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare mo date;results jsonb;entry record;payout jsonb;v uuid;parent text;a public.bf_animal_catalog;done integer:=0;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('bf-ranked-season-settle',0)) then return 0;end if;
 for mo in select distinct date_trunc('month',completed_at at time zone 'UTC')::date from public.bf_ranked_wins
 where completed_at<date_trunc('month',clock_timestamp() at time zone 'UTC') at time zone 'UTC'
 and not exists(select 1 from public.bf_ranked_seasons s where s.month=date_trunc('month',completed_at at time zone 'UTC')::date)
 order by 1 limit 12 loop
  results:='[]';
  select * into a from public.bf_animal_catalog order by (rarity='mythical') desc,id limit 1;
  if a.id is null then raise exception 'Install the animal catalog before settling Ranked rewards';end if;
  parent:='animal:'||a.id;
  insert into public.bf_card_variants(parent_identity,label,active,create_request,ranked_prize)
  values(parent,'Ranked Champion · '||to_char(mo,'YYYY-MM'),true,gen_random_uuid(),true) returning id into v;
  for entry in select row_number() over(order by count(*) desc,max(w.completed_at),w.user_id)::integer position,w.user_id,count(*)::integer wins
   from public.bf_ranked_wins w where w.completed_at>=mo::timestamp at time zone 'UTC'
   and w.completed_at<(mo+interval '1 month')::timestamp at time zone 'UTC'
   group by w.user_id order by count(*) desc,max(w.completed_at),w.user_id limit 100 loop
   payout:=public.bf_ranked_payout(entry.position);
   perform public.bf_credit_coins(entry.user_id,'ranked-month:'||mo,'admin',(payout->>'coins')::integer,
    jsonb_build_object('ranked_month',mo,'position',entry.position));
   insert into public.bf_care_wallets(user_id) values(entry.user_id) on conflict do nothing;
   update public.bf_care_wallets set fusion_cells=fusion_cells+(payout->>'fusion_cells')::integer where user_id=entry.user_id;
   insert into public.bf_ranked_inventory(user_id,mythic_plus,unique_crates)
   values(entry.user_id,(payout->>'mythic_plus')::integer,(payout->>'unique_crates')::integer)
   on conflict(user_id) do update set mythic_plus=bf_ranked_inventory.mythic_plus+excluded.mythic_plus,
    unique_crates=bf_ranked_inventory.unique_crates+excluded.unique_crates;
   perform public.bf_ranked_base_card(entry.user_id,parent);
   insert into public.bf_variant_ownership(user_id,variant_id) values(entry.user_id,v) on conflict do nothing;
   update public.bf_card_variants set founder_id=entry.user_id,founder_username=(select username from public.profiles where id=entry.user_id),
    discovered_at=clock_timestamp() where id=v and discovered_at is null;
   if entry.position=1 then insert into public.bf_ranked_custom_requests(user_id,month) values(entry.user_id,mo) on conflict do nothing;end if;
   results:=results||jsonb_build_array(to_jsonb(entry)||payout);
  end loop;
  insert into public.bf_ranked_seasons values(mo,clock_timestamp(),results);done:=done+1;
 end loop;return done;
end $$;

create function public.bf_ranked_state() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();wins integer;inv public.bf_ranked_inventory;leaderboard jsonb;month_start date;
 effects jsonb;requests jsonb;cfg jsonb;previous text:=coalesce(current_setting('bf.rank_crate_open',true),'');
begin
 if uid is null then raise exception 'Sign in to view Ranked';end if;
 insert into public.bf_ranked_inventory(user_id) values(uid) on conflict do nothing;
 select * into inv from public.bf_ranked_inventory where user_id=uid for update;
 select count(*) into wins from public.bf_ranked_wins where user_id=uid;
 if wins/30>inv.milestones then
  update public.bf_ranked_inventory set mythic_plus=mythic_plus+(wins/30-milestones),milestones=wins/30 where user_id=uid returning * into inv;
 end if;
 month_start:=date_trunc('month',clock_timestamp() at time zone 'UTC')::date;
 select coalesce(jsonb_agg(to_jsonb(x) order by position),'[]') into leaderboard from(
  select row_number() over(order by count(*) desc,max(w.completed_at),w.user_id) position,w.user_id,p.username,p.username_effect,count(*) wins
  from public.bf_ranked_wins w join public.profiles p on p.id=w.user_id
  where w.completed_at>=month_start::timestamp at time zone 'UTC' group by w.user_id,p.username,p.username_effect
  order by count(*) desc,max(w.completed_at),w.user_id limit 100)x;
 select coalesce(jsonb_agg(jsonb_build_object('key',e.key,'name',e.name,'owned',o.user_id is not null,
  'equipped',e.key=p.username_effect) order by e.key),'[]') into effects
 from public.bf_ranked_effects e left join public.bf_ranked_effect_ownership o on o.effect_key=e.key and o.user_id=uid
 join public.profiles p on p.id=uid where length(e.key)<=30 or o.user_id is not null;
 select coalesce(jsonb_agg(to_jsonb(c) order by month desc),'[]') into requests from public.bf_ranked_custom_requests c where user_id=uid;
 perform set_config('bf.rank_crate_open',uid::text,true);cfg:=public.bf_crate_config('mythic_plus');
 perform set_config('bf.rank_crate_open',previous,true);
 return jsonb_build_object('wins',wins,'league',(array['Rookie','Novice','Pro','Master','Eternal'])[least(wins/30,4)+1],
  'progress',mod(wins,30),'next_reward_at',(wins/30+1)*30,'wins_to_reward',30-mod(wins,30),
  'next_league',case when wins<120 then (array['Novice','Pro','Master','Eternal'])[wins/30+1] else null end,
  'month',to_char(month_start,'YYYY-MM'),'leaderboard',leaderboard,
  'own_month_wins',(select count(*) from public.bf_ranked_wins where user_id=uid and completed_at>=month_start::timestamp at time zone 'UTC'),
  'inventory',to_jsonb(inv),'effects',effects,'custom_requests',requests,'mythic_plus_offer',cfg,
  'monthly_rewards',(select jsonb_agg(public.bf_ranked_payout(n)||jsonb_build_object('from',n,'to',case n when 6 then 10 when 11 then 25 when 26 then 100 else n end))
   from unnest(array[1,2,3,4,5,6,11,26])n));
end $$;

create function public.bf_ranked_action(p_action text,p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();inv public.bf_ranked_inventory;req uuid;old public.bf_ranked_actions;result jsonb;variant jsonb;
 c public.cards;effect text;amount integer;openings jsonb;batch jsonb;cfg jsonb;previous text;voucher public.bf_ranked_custom_requests;
begin
 if uid is null then raise exception 'Sign in required';end if;
 req:=nullif(p_payload->>'request_id','')::uuid;if req is null then raise exception 'A request ID is required';end if;
 perform pg_advisory_xact_lock(hashtextextended('ranked-action:'||uid,0));
 select * into old from public.bf_ranked_actions where user_id=uid and request_id=req;
 if old.request_id is not null then
  if old.action<>p_action or old.payload<>p_payload then raise exception 'Request ID belongs to another action';end if;
  return old.result||jsonb_build_object('state',public.bf_ranked_state(),'already_applied',true);
 end if;
 if p_action='set_effect' then
  effect:=nullif(p_payload->>'key','');
  if effect is not null and not exists(select 1 from public.bf_ranked_effect_ownership where user_id=uid and effect_key=effect) then raise exception 'Earn this effect first';end if;
  update public.profiles set username_effect=effect where id=uid;result:='{}';
 elsif p_action='submit_custom' then
  select * into voucher from public.bf_ranked_custom_requests where user_id=uid and id=(p_payload->>'id')::uuid for update;
  if voucher.id is null or voucher.status not in('available','rejected') then raise exception 'A first-place custom card entitlement is required';end if;
  if nullif(p_payload->>'power','') is null or nullif(p_payload->>'element','') is null
   or length(trim(coalesce(p_payload->>'name',''))) not between 1 and 80 or length(trim(coalesce(p_payload->>'description',''))) not between 1 and 1000
   or (p_payload->>'power')::integer not between 0 and 10 or p_payload->>'element' not in('Air','Water','Earth') then raise exception 'Supply a PG name, description, element and Power 0–10';end if;
  update public.bf_ranked_custom_requests set status='pending',name=trim(p_payload->>'name'),description=trim(p_payload->>'description'),
   power=(p_payload->>'power')::integer,element=p_payload->>'element',admin_note=null where id=voucher.id;
  result:='{}';
 else
  perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id=uid for update;
  perform public.bf_care_tick();perform public.bf_ranked_state();
  select * into inv from public.bf_ranked_inventory where user_id=uid for update;
  if p_action='open_mythic_plus' then
   amount:=coalesce((p_payload->>'quantity')::integer,1);
   if amount not between 1 and 10 or inv.mythic_plus<amount then raise exception 'Not enough stored Mythic+ crates';end if;
   previous:=coalesce(current_setting('bf.rank_crate_open',true),'');perform set_config('bf.rank_crate_open',uid::text,true);
   cfg:=public.bf_crate_config('mythic_plus');
   if not(cfg->>'available')::boolean then raise exception '%',cfg->>'unavailable_reason';end if;
   perform public.bf_credit_coins(uid,'ranked-crate-credit:'||req,'admin',(cfg->>'cost')::integer*amount,'{"reward":"ranked"}');
   batch:=public.bf_buy_crates(req,amount,'mythic_plus');
   update public.bf_crate_openings set reward_source='ranked' where user_id=uid and id in(select (x->>'id')::uuid from jsonb_array_elements(batch->'openings')x);
   select jsonb_agg(to_jsonb(o) order by o.created_at,o.id) into openings from public.bf_crate_openings o where o.user_id=uid
    and o.id in(select (x->>'id')::uuid from jsonb_array_elements(batch->'openings')x);
   update public.bf_ranked_inventory set mythic_plus=mythic_plus-amount where user_id=uid;
   perform set_config('bf.rank_crate_open',previous,true);result:=jsonb_build_object('openings',openings);
  elsif p_action in('open_unique','redeem_variant_token') then
   if p_action='open_unique' and inv.unique_crates<1 then raise exception 'No Unique Crates available';end if;
   if p_action='redeem_variant_token' and inv.variant_tokens<1 then raise exception 'No variant tokens available';end if;
   variant:=public.bf_ranked_variant(uid);
   if p_action='redeem_variant_token' and variant is null then raise exception 'No eligible undiscovered variant is available. Your token is kept.';end if;
   if p_action='open_unique' then
    update public.bf_ranked_inventory set unique_crates=unique_crates-1,variant_tokens=variant_tokens+case when variant is null then 1 else 0 end where user_id=uid;
    c:=public.bf_ranked_special_fusion(uid,'Eternal Fusion · '||substring(req::text,1,6),'A triple-element Mythic fusion awarded by a Ranked Unique Crate.');
    select key into effect from public.bf_ranked_effects e where length(e.key)<=30 and not exists(select 1 from public.bf_ranked_effect_ownership o where o.user_id=uid and o.effect_key=e.key) order by gen_random_uuid() limit 1;
    if effect is null then
     effect:=(array['eternal_shimmer_','eternal_pulse_','eternal_wave_'])[public.bf_random_int(3)+1]||gen_random_uuid();
     insert into public.bf_ranked_effects values(effect,'Eternal Effect · '||substring(effect from length(effect)-5));
    end if;
    insert into public.bf_ranked_effect_ownership values(uid,effect) on conflict do nothing;
   else update public.bf_ranked_inventory set variant_tokens=variant_tokens-1 where user_id=uid;end if;
   result:=jsonb_build_object('reward',jsonb_build_object('variant',variant,'variant_token',variant is null,'fusion',case when c.id is null then null else to_jsonb(c) end,'effect',effect));
  else raise exception 'Unknown Ranked action';end if;
 end if;
 result:=result||jsonb_build_object('state',public.bf_ranked_state());
 insert into public.bf_ranked_actions values(uid,req,p_action,p_payload,result);return result;
end $$;

create function public.bf_ranked_admin_requests() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 return(select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('username',p.username) order by c.month),'[]')
 from public.bf_ranked_custom_requests c join public.profiles p on p.id=c.user_id where status='pending');
end $$;
create function public.bf_ranked_custom_review(p_id uuid,p_approve boolean,p_note text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_ranked_custom_requests;c public.cards;
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 select * into r from public.bf_ranked_custom_requests where id=p_id for update;
 if r.id is null then raise exception 'Proposal not found';end if;
 if r.status in('approved','rejected') then return;end if;
 if r.status<>'pending' then raise exception 'Proposal must be submitted first';end if;
 if not p_approve and length(trim(coalesce(p_note,'')))=0 then raise exception 'Explain the PG revision required';end if;
 if p_approve then
  insert into public.cards(owner_id,name,element,power,category,description,rarity)
  values(r.user_id,r.name,r.element,r.power,'Animal',r.description,'mythical') returning * into c;
 end if;
 update public.bf_ranked_custom_requests set status=case when p_approve then 'approved' else 'rejected' end,
  admin_note=left(p_note,1000),card_id=c.id where id=r.id;
end $$;
alter function public.bf_worker_tick() rename to bf_worker_tick_before_ranked;
alter function public.bf_public_lobbies(text) rename to bf_public_lobbies_before_ranked;
create function public.bf_public_lobbies(p_game text default null) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce(jsonb_agg(x||jsonb_build_object('ranked',coalesce((select ranked from public.bf_rooms where id=(x->>'id')::uuid and x->>'game'='arena'),false))),'[]')
 from jsonb_array_elements(public.bf_public_lobbies_before_ranked(p_game))x
$$;
create function public.bf_worker_tick() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r jsonb;begin r:=public.bf_worker_tick_before_ranked();return r||jsonb_build_object('ranked_seasons_settled',public.bf_ranked_settle());end $$;

revoke all on function public.bf_crate_config_before_ranked(text),public.bf_ranked_base_card(uuid,text),
 public.bf_ranked_variant(uuid),public.bf_ranked_special_fusion(uuid,text,text),public.bf_ranked_settle(),
 public.bf_worker_tick_before_ranked(),public.bf_worker_tick(),public.bf_rank_effect_guard() from public,anon,authenticated;
revoke all on function public.bf_public_lobbies_before_ranked(text),public.bf_public_lobbies(text) from public,anon;
grant execute on function public.bf_public_lobbies(text) to authenticated;
grant execute on function public.bf_worker_tick() to service_role;
revoke all on function public.bf_ranked_state(),public.bf_ranked_action(text,jsonb),public.bf_ranked_admin_requests(),
 public.bf_ranked_custom_review(uuid,boolean,text) from public,anon;
grant execute on function public.bf_ranked_state(),public.bf_ranked_action(text,jsonb),public.bf_ranked_admin_requests(),
 public.bf_ranked_custom_review(uuid,boolean,text) to authenticated;
notify pgrst,'reload schema';
commit;
