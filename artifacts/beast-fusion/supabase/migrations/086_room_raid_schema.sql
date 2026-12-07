begin;
-- Room raids are independent of the weekly global raid and preserve its calendar.
create table public.bf_room_raid_catalog(
 id uuid primary key default gen_random_uuid(),name text not null check(length(name) between 1 and 80),
 base_hp bigint not null check(base_hp between 1 and 1000000000),available boolean not null default false,
 parent_identity text not null,variant_id uuid unique references public.bf_card_variants(id),
 boss jsonb not null,base_snapshot jsonb not null,background_path text,
 boosted_elements text[] not null default '{}' check(boosted_elements<@array['Air','Water','Earth']::text[]),
 injury_odds jsonb not null default '{"fatigued":3,"injured":1.5,"wounded":0.5}',
 rewards jsonb not null,created_by uuid references auth.users(id) on delete set null,created_at timestamptz not null default clock_timestamp()
);
alter table public.bf_card_variants add column room_raid_template_id uuid unique references public.bf_room_raid_catalog(id);
alter table public.bf_care_wallets add column pet_pills integer not null default 0 check(pet_pills>=0);
create table public.bf_room_raids(
 id uuid primary key default gen_random_uuid(),template_id uuid not null references public.bf_room_raid_catalog(id),
 title text not null check(length(title) between 1 and 80),raid jsonb not null,
 visibility text not null check(visibility in('public','private')),code text not null unique,
 host_id uuid references auth.users(id) on delete set null,status text not null default 'active' check(status in('active','defeated','abandoned')),
 base_hp bigint not null,max_hp bigint not null,total_damage bigint not null default 0,
 created_at timestamptz not null default clock_timestamp(),last_tick_at timestamptz not null,completed_at timestamptz,
 check(max_hp>=base_hp and base_hp>0),check(total_damage>=0)
);
create table public.bf_room_raid_members(
 room_id uuid not null references public.bf_room_raids(id),user_id uuid not null references auth.users(id) on delete cascade,
 card_id uuid references public.cards(id) on delete set null,pet jsonb not null,
 status text not null default 'active' check(status in('active','resigned')),reserved boolean not null default true,
 joined_at timestamptz not null default clock_timestamp(),enrolled_at timestamptz not null default clock_timestamp(),
 damage bigint not null default 0,manual_taps bigint not null default 0,auto_taps bigint not null default 0,
 tap_tokens numeric not null default 100,tap_token_at timestamptz not null default clock_timestamp(),
 primary key(room_id,user_id),check(damage>=0 and manual_taps>=0 and auto_taps>=0)
);
create unique index room_raid_one_pet on public.bf_room_raid_members(card_id) where reserved and card_id is not null;
create index room_raid_mine on public.bf_room_raid_members(user_id,room_id);
create table public.bf_room_raid_rates(
 id bigint generated always as identity primary key,room_id uuid not null references public.bf_room_raids(id),
 user_id uuid not null,effective_at timestamptz not null,pet jsonb not null,active boolean not null
);
create index room_raid_rate_history on public.bf_room_raid_rates(room_id,user_id,effective_at desc,id desc);
create table public.bf_room_raid_taps(
 room_id uuid not null references public.bf_room_raids(id),user_id uuid not null,hour_at timestamptz not null,
 taps integer not null default 0 check(taps between 0 and 28800),primary key(room_id,user_id,hour_at)
);
create table public.bf_room_raid_ticks(
 room_id uuid not null references public.bf_room_raids(id),user_id uuid not null,tick_at timestamptz not null,
 pet jsonb not null,manual_taps integer not null,auto_taps integer not null,damage bigint not null,
 primary key(room_id,user_id,tick_at)
);
create table public.bf_room_raid_injuries(
 id uuid primary key default gen_random_uuid(),room_id uuid not null references public.bf_room_raids(id),
 user_id uuid not null,card_id uuid not null,kind text not null check(kind in('fatigued','injured','wounded')),
 food integer not null check(food between 1 and 30),injured_at timestamptz not null,recover_at timestamptz not null,paid_at timestamptz,
 unique(room_id,user_id,injured_at)
);
create index room_raid_pet_injuries on public.bf_room_raid_injuries(card_id,recover_at);
create table public.bf_room_raid_awards(
 room_id uuid not null references public.bf_room_raids(id),user_id uuid not null,
 card_id uuid references public.cards(id) on delete set null,claimed_at timestamptz,receipt jsonb,
 primary key(room_id,user_id)
);
create table public.bf_room_raid_requests(
 user_id uuid not null references auth.users(id) on delete cascade,request_id uuid not null,
 payload jsonb not null,result jsonb not null,primary key(user_id,request_id)
);
create table public.bf_pet_pill_receipts(
 user_id uuid not null references auth.users(id) on delete cascade,request_id uuid not null,card_id uuid not null,result jsonb not null,
 primary key(user_id,request_id)
);
do $$declare t text;begin
 foreach t in array array['bf_room_raid_catalog','bf_room_raids','bf_room_raid_members','bf_room_raid_rates','bf_room_raid_taps',
 'bf_room_raid_ticks','bf_room_raid_injuries','bf_room_raid_awards','bf_room_raid_requests','bf_pet_pill_receipts'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
end $$;

create function public.bf_room_raid_template(p_id uuid) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object('id',c.id,'name',c.name,'base_hp',c.base_hp,'available',c.available,'boss',c.boss,
 'variant',jsonb_build_object('id',v.id,'label',v.label,'parent_identity',v.parent_identity,'parent_name',public.bf_variant_parent(v.parent_identity),'image_path','shared:'||v.image_path),
 'background_path',case when c.background_path is null then null else 'shared:'||c.background_path end,
 'boosted_elements',c.boosted_elements,'injury_odds',c.injury_odds,'rewards',c.rewards,'created_at',c.created_at)
 from public.bf_room_raid_catalog c join public.bf_card_variants v on v.id=c.variant_id where c.id=p_id
$$;
create function public.bf_room_raid_pet(p_card uuid,p_user uuid) returns jsonb
language sql volatile security definer set search_path=public,pg_temp as $$
 select public.bf_raid_pet(p_card,p_user,null)
$$;
create function public.bf_room_raid_info(p_room uuid,p_user uuid) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object('id',r.id,'title',r.title,'raid',r.raid,'visibility',r.visibility,
 'code',case when exists(select 1 from public.bf_room_raid_members where room_id=r.id and user_id=p_user) or public.bf_is_admin() then r.code else null end,
 'host_id',r.host_id,'status',r.status,'base_hp',r.base_hp,'max_hp',r.max_hp,'total_damage',r.total_damage,
 'participant_count',(select count(*) from public.bf_room_raid_members where room_id=r.id and status='active'),
 'created_at',r.created_at,'completed_at',r.completed_at,
 'next_tick_at',case when r.status='active' then greatest(r.last_tick_at+interval '1 hour',date_trunc('hour',clock_timestamp())+interval '1 hour') else null end)
 from public.bf_room_raids r where r.id=p_room
$$;
create function public.bf_room_raid_variant_guard() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare tid uuid;
begin
 if tg_table_name='bf_variant_ownership' then
  select room_raid_template_id into tid from public.bf_card_variants where id=new.variant_id;
  if tid is not null and not exists(select 1 from public.bf_room_raid_awards a join public.bf_room_raids r on r.id=a.room_id
   where a.user_id=new.user_id and r.template_id=tid and r.status='defeated' and a.claimed_at is null
    and r.id::text=current_setting('bf.room_raid_claim',true)) then
   raise exception 'This variant is obtainable only by claiming a completed room raid';
  end if;
  return new;
 end if;
 if old.room_raid_template_id is not null then
  if tg_op='DELETE' then raise exception 'Raid variants are retained for raid history';end if;
  if new.room_raid_template_id is distinct from old.room_raid_template_id or new.raid_event_id is not null or new.ranked_prize then
   raise exception 'Room raid variants cannot be reassigned';
  end if;
  if (new.parent_identity,new.label,new.image_path,new.active) is distinct from (old.parent_identity,old.label,old.image_path,old.active)
   and current_setting('bf.room_raid_admin',true) is distinct from old.room_raid_template_id::text then
   raise exception 'Manage this exclusive variant in the Raid Catalog';
  end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger room_raid_variant_acquisition before insert or update on public.bf_variant_ownership for each row execute function public.bf_room_raid_variant_guard();
create trigger room_raid_variant_config before update or delete on public.bf_card_variants for each row execute function public.bf_room_raid_variant_guard();
-- Guard all existing crate/token/paid random paths, not only the new UI.
do $$declare d text;begin
 d:=regexp_replace(pg_get_viewdef('public.bf_crate_variant_pool'::regclass,true),';[[:space:]]*$','');
 execute 'create or replace view public.bf_crate_variant_pool as select pool.* from ('||d||')pool join public.bf_card_variants source on source.id=pool.id where source.room_raid_template_id is null';
 d:=pg_get_functiondef('public.bf_ranked_variant(uuid)'::regprocedure);
 if position('cv.raid_event_id is null' in d)=0 then raise exception 'Expected event-exclusive variant filter missing';end if;
 execute replace(d,'cv.raid_event_id is null','cv.raid_event_id is null and cv.room_raid_template_id is null');
end $$;
revoke all on function public.bf_room_raid_template(uuid),public.bf_room_raid_pet(uuid,uuid),public.bf_room_raid_info(uuid,uuid),public.bf_room_raid_variant_guard() from public,anon,authenticated;
commit;
