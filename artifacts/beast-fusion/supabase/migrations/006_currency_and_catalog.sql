-- Earned game currency only. No payments; all writes and random draws are server-owned.
begin;
create table if not exists public.bf_economy_rules (
  singleton boolean primary key default true check(singleton),
  hourly integer not null default 25 check(hourly>0),
  daily integer not null default 75 check(daily>0),
  level_bonus integer not null default 100 check(level_bonus>0),
  win integer not null default 40 check(win>0),
  royale_win integer not null default 50 check(royale_win>0),
  loss integer not null default 15 check(loss>0),
  draw integer not null default 25 check(draw>0),
  crate_cost integer not null default 100 check(crate_cost>0),
  crate_cards integer not null default 3 check(crate_cards between 1 and 12)
);
insert into public.bf_economy_rules(singleton) values(true) on conflict do nothing;
create table if not exists public.bf_animal_catalog (
  id uuid primary key default gen_random_uuid(),
  name text not null check(length(name) between 2 and 80),
  element text not null check(element in ('Air','Water','Earth')),
  power integer not null check(power between 0 and 10),
  rarity text not null check(rarity in ('common','uncommon','rare','epic','mythical')),
  species text not null, art_seed integer not null,
  scientific_name text, source_url text
);
create unique index if not exists bf_animal_catalog_name on public.bf_animal_catalog(lower(name));
create index if not exists bf_animal_catalog_browse on public.bf_animal_catalog(name);
create index if not exists bf_animal_catalog_filter on public.bf_animal_catalog(element,rarity,name);
do $$ begin
  if not exists(select 1 from pg_constraint where conname='bf_cards_catalog_fk') then
    alter table public.cards add constraint bf_cards_catalog_fk foreign key(source_catalog_id)
      references public.bf_animal_catalog(id) on delete set null;
  end if;
end $$;
create unique index if not exists bf_owned_catalog_animal on public.cards(owner_id,source_catalog_id)
  where source_catalog_id is not null;
create table if not exists public.bf_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance bigint not null default 0 check(balance>=0),
  hourly_claimed_at timestamptz, daily_claimed_on date,
  updated_at timestamptz not null default now()
);
create table if not exists public.bf_coin_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_key text not null,
  kind text not null check(kind in ('match','level','hourly','daily','crate')),
  amount integer not null, details jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique(user_id,event_key)
);
create index if not exists bf_coin_events_history on public.bf_coin_events(user_id,created_at desc);
create table if not exists public.bf_crate_openings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null, cost integer not null,
  cards jsonb not null, created_at timestamptz not null default now(),
  unique(user_id,request_id)
);
alter table public.bf_economy_rules enable row level security;
alter table public.bf_animal_catalog enable row level security;
alter table public.bf_wallets enable row level security;
alter table public.bf_coin_events enable row level security;
alter table public.bf_crate_openings enable row level security;
revoke all on public.bf_economy_rules,public.bf_animal_catalog,public.bf_wallets,public.bf_coin_events,public.bf_crate_openings from public,anon,authenticated;
grant select on public.bf_animal_catalog,public.bf_wallets,public.bf_coin_events,public.bf_crate_openings to authenticated;
drop policy if exists bf_catalog_read on public.bf_animal_catalog;
create policy bf_catalog_read on public.bf_animal_catalog for select to authenticated using(true);
drop policy if exists bf_wallet_read on public.bf_wallets;
create policy bf_wallet_read on public.bf_wallets for select to authenticated using(user_id=auth.uid());
drop policy if exists bf_coin_read on public.bf_coin_events;
create policy bf_coin_read on public.bf_coin_events for select to authenticated using(user_id=auth.uid());
drop policy if exists bf_opening_read on public.bf_crate_openings;
create policy bf_opening_read on public.bf_crate_openings for select to authenticated using(user_id=auth.uid());

create or replace function public.bf_random_int(p_limit integer)
returns integer language plpgsql volatile set search_path=public,pg_temp as $$
declare b bytea:=public.bf_random_bytes(4); n bigint;
begin
  if p_limit<=0 then raise exception 'Random limit must be positive'; end if;
  n:=get_byte(b,0)::bigint*16777216+get_byte(b,1)::bigint*65536+get_byte(b,2)::bigint*256+get_byte(b,3);
  return mod(n,p_limit)::integer;
end $$;
-- Append-only catalog. Shuffle rarity independently of Power, never reroll existing cards.
-- Tier distribution is 70/20/8/1.8/0.2%; state reports actual catalog odds.
create or replace function public.bf_seed_animal_catalog(p_items jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare added integer; total integer;
begin
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)<1
    or (select count(distinct lower(x->>'name')) from jsonb_array_elements(p_items) x)<>jsonb_array_length(p_items)
    or exists(select 1 from jsonb_array_elements(p_items) x where
      coalesce(x->>'element','') not in ('Air','Water','Earth') or length(coalesce(x->>'name','')) not between 2 and 80) then
    raise exception 'Catalog seed must contain distinct valid animal names and elements';
  end if;
  perform pg_advisory_xact_lock(hashtext('beast_fusion_catalog_seed'));
  if exists(select 1 from jsonb_array_elements(p_items) x join public.bf_animal_catalog c
    on lower(c.name)=lower(x->>'name') where c.element<>x->>'element') then
    raise exception 'An existing animal has a different element; catalog expansion cannot rewrite existing cards';
  end if;
  with shuffled as (
    select x,row_number() over(order by gen_random_uuid()) n,count(*) over() size,public.bf_random_int(10000) roll from jsonb_array_elements(p_items) x
      where not exists(select 1 from public.bf_animal_catalog c where lower(c.name)=lower(x->>'name'))
  )
  insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed,scientific_name,source_url)
    select x->>'name',x->>'element',public.bf_random_int(11),
      case when mod(size,1000)=0 then
        case when n<=size*0.7 then 'common' when n<=size*0.9 then 'uncommon' when n<=size*0.98 then 'rare' when n<=size*0.998 then 'epic' else 'mythical' end
      else case when roll<7000 then 'common' when roll<9000 then 'uncommon' when roll<9800 then 'rare' when roll<9980 then 'epic' else 'mythical' end end,
      x->>'name',public.bf_random_int(2147483647),x->>'scientific_name',x->>'source_url' from shuffled;
  get diagnostics added=row_count;
  select count(*) into total from public.bf_animal_catalog;
  return jsonb_build_object('inserted',added,'total',total);
end $$;

create or replace function public.bf_credit_coins(p_user uuid,p_key text,p_kind text,p_amount integer,p_details jsonb)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare added integer;
begin
  if p_amount<=0 then raise exception 'Reward must be positive'; end if;
  insert into public.bf_wallets(user_id) values(p_user) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id=p_user for update;
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(p_user,p_key,p_kind,p_amount,p_details) on conflict do nothing;
  get diagnostics added=row_count;
  if added=1 then update public.bf_wallets set balance=balance+p_amount,updated_at=clock_timestamp() where user_id=p_user; end if;
end $$;
create or replace function public.bf_match_coin_reward()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare rules public.bf_economy_rules; uid uuid; mid uuid; room uuid; xp integer; outcome text; mode text; prefix text;
begin
  select * into rules from public.bf_economy_rules;
  if tg_table_name='matches' then
    if old.xp_awarded>0 or new.xp_awarded<=0 or new.status<>'completed' then return new; end if;
    uid:=new.owner_id; mid:=new.id; xp:=new.xp_awarded; outcome:=new.outcome; mode:=new.mode; prefix:='solo:';
  else
    uid:=new.user_id; mid:=new.match_id; xp:=new.xp; outcome:=new.outcome; prefix:='online:';
    select r.mode,r.id into mode,room from public.bf_matches m join public.bf_rooms r on r.id=m.room_id where m.id=mid;
  end if;
  perform public.bf_credit_coins(uid,prefix||mid,'match',
    case when outcome='draw' then rules.draw when outcome='loss' then rules.loss
      when mode='battle-royale' then rules.royale_win else rules.win end,
    jsonb_strip_nulls(jsonb_build_object('match_id',mid,'room_id',room,'mode',mode,'outcome',outcome,'xp',xp)));
  return new;
end $$;
drop trigger if exists bf_solo_coin_reward on public.matches;
create trigger bf_solo_coin_reward after update of xp_awarded on public.matches
  for each row execute function public.bf_match_coin_reward();
drop trigger if exists bf_online_coin_reward on public.bf_rewards;
create trigger bf_online_coin_reward after insert on public.bf_rewards
  for each row execute function public.bf_match_coin_reward();
create or replace function public.bf_level_coin_reward()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare lvl integer; bonus integer;
begin
  if new.level<=old.level then return new; end if;
  select level_bonus into bonus from public.bf_economy_rules;
  for lvl in old.level+1..new.level loop
    perform public.bf_credit_coins(new.id,'level:'||lvl,'level',bonus,jsonb_strip_nulls(jsonb_build_object('level',lvl,
      'match_id',nullif(current_setting('bf.reward_match_id',true),''),
      'room_id',nullif(current_setting('bf.reward_room_id',true),''))));
  end loop;
  return new;
end $$;
drop trigger if exists bf_level_coin_reward on public.profiles;
create trigger bf_level_coin_reward after update of level on public.profiles
  for each row execute function public.bf_level_coin_reward();
-- Attach level bonuses to the authoritative match receipt for accurate result displays.
do $$ declare body text; anchor text; begin
  body:=pg_get_functiondef('public.finish_match(uuid)'::regprocedure);
  if position('bf.reward_match_id' in body)=0 then
    anchor:='select level into v_level_before from public.profiles where id = auth.uid();';
    if position(anchor in body)=0 then raise exception 'Original solo reward function not found'; end if;
    body:=replace(body,anchor,$s$perform set_config('bf.reward_match_id',p_match_id::text,true);
  perform set_config('bf.reward_room_id','',true);
  $s$||anchor);
    execute body;
  end if;
  body:=pg_get_functiondef('public.bf_reward(uuid)'::regprocedure);
  if position('bf.reward_match_id' in body)=0 then
    anchor:='select level into before_level from public.profiles where id=s.user_id for update;';
    if position(anchor in body)=0 then raise exception 'Online reward function not found'; end if;
    body:=replace(body,anchor,$s$perform set_config('bf.reward_match_id',p_match::text,true);
    perform set_config('bf.reward_room_id',r.id::text,true);
    $s$||anchor);
    execute body;
  end if;
end $$;

create or replace function public.bf_economy_state()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); w public.bf_wallets; r public.bf_economy_rules; t timestamptz:=clock_timestamp(); today date;
  events jsonb; openings jsonb; odds jsonb; total integer;
begin
  if uid is null then raise exception 'Sign in to use the coin wallet'; end if;
  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  select * into w from public.bf_wallets where user_id=uid for share;
  select * into r from public.bf_economy_rules;
  today:=(t at time zone 'UTC')::date;
  select coalesce(jsonb_agg(to_jsonb(x)),'[]') into events from (
    select id,kind,amount,created_at,details from public.bf_coin_events where user_id=uid order by created_at desc,id desc limit 25
  ) x;
  select coalesce(jsonb_agg(to_jsonb(x)),'[]') into openings from (
    select id,request_id,cost,cards,created_at from public.bf_crate_openings where user_id=uid order by created_at desc,id desc limit 10
  ) x;
  select count(*) into total from public.bf_animal_catalog;
  select coalesce(jsonb_agg(jsonb_build_object('rarity',rarity,'percentage',percentage) order by tier),'[]') into odds from (
    select rarity,count(*)*100.0/greatest(total,1) percentage,array_position(array['common','uncommon','rare','epic','mythical'],rarity) tier
    from public.bf_animal_catalog group by rarity
  ) x;
  return jsonb_build_object('balance',w.balance,'server_time',t,
    'hourly',jsonb_build_object('amount',r.hourly,'available',w.hourly_claimed_at is null or w.hourly_claimed_at+interval '1 hour'<=t,'next_at',w.hourly_claimed_at+interval '1 hour'),
    'daily',jsonb_build_object('amount',r.daily,'available',w.daily_claimed_on is null or w.daily_claimed_on<today,'next_at',(today+1)::timestamp at time zone 'UTC'),
    'level_reward',r.level_bonus,'match_rewards',jsonb_build_object('win',r.win,'battle_royale_win',r.royale_win,'loss',r.loss,'draw',r.draw),
    'crate',jsonb_build_object('key','wild','name','Wild Crate','cost',r.crate_cost,'card_count',r.crate_cards,'catalog_size',total,'odds',odds),
    'events',events,'openings',openings);
end $$;

create or replace function public.bf_economy_action(p_action text,p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); req uuid; w public.bf_wallets; r public.bf_economy_rules;
  t timestamptz; today date; v_kind text; amount integer; event public.bf_coin_events;
  opening public.bf_crate_openings; template public.bf_animal_catalog; owned public.cards; cards jsonb:='[]';
begin
  if uid is null then raise exception 'Sign in to earn or spend coins'; end if;
  if p_action not in ('claim_hourly','claim_daily','buy_crate') then raise exception 'Unknown economy action'; end if;
  req:=nullif(p_payload->>'request_id','')::uuid;
  if req is null then raise exception 'A unique request ID is required'; end if;
  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  select * into w from public.bf_wallets where user_id=uid for update;
  select * into r from public.bf_economy_rules;
  t:=clock_timestamp(); today:=(t at time zone 'UTC')::date;
  if p_action='buy_crate' then
    if coalesce(p_payload->>'crate','')<>'wild' then raise exception 'Unknown crate'; end if;
    select * into opening from public.bf_crate_openings where user_id=uid and request_id=req;
    if opening.id is not null then
      return jsonb_build_object('state',public.bf_economy_state(),'opening',to_jsonb(opening),
        'change',jsonb_build_object('kind','crate','amount',-opening.cost,'already_applied',true));
    end if;
    if (select count(*) from public.bf_animal_catalog)<r.crate_cards then raise exception 'The animal catalog is not installed; contact the game administrator'; end if;
    if w.balance<r.crate_cost then raise exception 'Not enough coins to buy this crate'; end if;
    for template in select * from public.bf_animal_catalog order by gen_random_uuid() limit r.crate_cards loop
      select * into owned from public.cards where owner_id=uid and source_catalog_id=template.id for update;
      if owned.id is null then
        insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
          values(uid,template.name,template.element,template.power,'Animal',template.rarity,template.id,template.species,template.art_seed,
            'A wild '||template.name||' discovered in a crate. Rarity is cosmetic; Power never scales with rarity or level.')
          returning * into owned;
      else
        update public.cards set copies=copies+1 where id=owned.id returning * into owned;
      end if;
      cards:=cards||jsonb_build_array(to_jsonb(owned));
    end loop;
    insert into public.bf_crate_openings(user_id,request_id,cost,cards) values(uid,req,r.crate_cost,cards) returning * into opening;
    insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
      values(uid,'crate:'||req,'crate',-r.crate_cost,jsonb_build_object('opening_id',opening.id,'animals',r.crate_cards));
    update public.bf_wallets set balance=balance-r.crate_cost,updated_at=t where user_id=uid;
    v_kind:='crate'; amount:=-r.crate_cost;
  else
    v_kind:=replace(p_action,'claim_','');
    select * into event from public.bf_coin_events where user_id=uid and event_key=v_kind||':'||req;
    if event.id is not null then
      return jsonb_build_object('state',public.bf_economy_state(),'opening',null,
        'change',jsonb_build_object('kind',v_kind,'amount',event.amount,'already_applied',true));
    end if;
    if v_kind='hourly' then
      if w.hourly_claimed_at is not null and w.hourly_claimed_at+interval '1 hour'>t then raise exception 'Hourly reward is not ready yet'; end if;
      amount:=r.hourly;
      update public.bf_wallets set hourly_claimed_at=t where user_id=uid;
    else
      if w.daily_claimed_on>=today then raise exception 'Daily reward has already been claimed; resets at 00:00 UTC'; end if;
      amount:=r.daily;
      update public.bf_wallets set daily_claimed_on=today where user_id=uid;
    end if;
    perform public.bf_credit_coins(uid,v_kind||':'||req,v_kind,amount,jsonb_build_object('claimed_at',t));
  end if;
  return jsonb_build_object('state',public.bf_economy_state(),'opening',case when opening.id is null then null else to_jsonb(opening) end,
    'change',jsonb_build_object('kind',v_kind,'amount',amount,'already_applied',false));
end $$;
revoke all on function public.bf_random_int(integer),public.bf_seed_animal_catalog(jsonb),public.bf_credit_coins(uuid,text,text,integer,jsonb),
  public.bf_match_coin_reward(),public.bf_level_coin_reward(),public.bf_economy_state(),public.bf_economy_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_seed_animal_catalog(jsonb) to service_role;
grant execute on function public.bf_economy_state(),public.bf_economy_action(text,jsonb) to authenticated;
do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime')
    and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='bf_wallets') then
    alter publication supabase_realtime add table public.bf_wallets;
  end if;
end $$;
notify pgrst,'reload schema';
commit;
