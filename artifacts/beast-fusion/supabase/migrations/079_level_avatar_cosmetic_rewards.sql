begin;

create table public.bf_avatar_cosmetic_catalog (
  cosmetic_type text not null check (cosmetic_type in ('border','hat')),
  cosmetic_key text not null,
  display_name text not null,
  primary key (cosmetic_type, cosmetic_key)
);
alter table public.bf_avatar_cosmetic_catalog enable row level security;
create policy bf_avatar_cosmetic_catalog_read on public.bf_avatar_cosmetic_catalog
  for select to authenticated using (true);
revoke all on public.bf_avatar_cosmetic_catalog from public,anon,authenticated;
grant select on public.bf_avatar_cosmetic_catalog to authenticated;

insert into public.bf_avatar_cosmetic_catalog (cosmetic_type, cosmetic_key, display_name) values
 ('border','aurora','Aurora Ribbon'),('border','nebula','Nebula Drift'),('border','galaxy','Galaxy Stars'),
 ('border','solar-flare','Solar Flare'),('border','rainbow-prism','Rainbow Prism'),('border','candy-swirl','Candy Swirl'),
 ('border','neon-arcade','Neon Arcade'),('border','electric-reef','Electric Reef'),('border','dragonfire','Dragonfire'),
 ('border','emberglow','Ember Glow'),('border','lava-flow','Lava Flow'),('border','ocean-current','Ocean Current'),
 ('border','tropical-tide','Tropical Tide'),('border','glacier','Glacier Shard'),('border','arctic-aurora','Arctic Aurora'),
 ('border','blossom','Blossom Festival'),('border','sakura','Sakura Petals'),('border','rose-gold','Rose Gold'),
 ('border','rainbow-petal','Rainbow Petal'),('border','verdant-vines','Verdant Vines'),('border','mossy-grove','Mossy Grove'),
 ('border','emerald-crown','Emerald Crown'),('border','gold-rush','Gold Rush'),('border','silver-moon','Silver Moon'),
 ('border','copper-coil','Copper Coil'),('border','opal-shimmer','Opal Shimmer'),('border','hologram','Hologram Foil'),
 ('border','starlight','Starlight'),('border','moonbeam','Moonbeam'),('border','comet-trail','Comet Trail'),
 ('border','meteor-shower','Meteor Shower'),('border','sunburst','Sunburst'),('border','thundercloud','Thundercloud'),
 ('border','jellyfish-glow','Jellyfish Glow'),('border','bioluminescence','Bioluminescence'),('border','coral-reef','Coral Reef'),
 ('border','butterfly-wing','Butterfly Wing'),('border','honeycomb','Honeycomb Gold'),('border','berry-burst','Berry Burst'),
 ('border','cotton-candy','Cotton Candy'),('border','twilight','Twilight'),('border','desert-sunset','Desert Sunset'),
 ('border','alpine-sky','Alpine Sky'),('border','crystal-cave','Crystal Cave'),('border','peacock','Peacock Plume'),
 ('border','carnival','Carnival Lights'),('border','confetti','Confetti Pop'),('border','mystic-rune','Mystic Runes'),
 ('border','spirit-flame','Spirit Flame'),('border','arctic-fox','Arctic Fox'),
 ('hat','top-hat','Top Hat'),('hat','fedora','Fedora'),('hat','halo','Halo'),('hat','horns','Little Horns'),
 ('hat','snapback','Snapback'),('hat','turtle','Tiny Turtle'),('hat','nest-egg','Bird Nest & Egg'),
 ('hat','crown','Royal Crown'),('hat','flower-crown','Flower Crown'),('hat','wizard','Wizard Hat'),
 ('hat','party-hat','Party Hat'),('hat','beanie','Cozy Beanie'),('hat','pirate','Pirate Hat'),
 ('hat','cowboy','Cowboy Hat'),('hat','deer-antlers','Deer Antlers'),('hat','headphones','Headphones'),
 ('hat','rain-cloud','Rain Cloud'),('hat','butterfly','Butterfly Clip'),('hat','chef','Chef Toque'),
 ('hat','jester','Jester Cap'),('hat','propeller','Propeller Cap'),('hat','shell','Sea Shell'),
 ('hat','sprout','Little Sprout'),('hat','starry-veil','Starry Veil');

create table public.bf_avatar_cosmetics (
  user_id uuid not null references public.profiles(id) on delete cascade,
  cosmetic_type text not null,
  cosmetic_key text not null,
  source text not null default 'level' check (source in ('level','legacy')),
  source_level integer,
  unlocked_at timestamptz not null default clock_timestamp(),
  primary key (user_id, cosmetic_type, cosmetic_key),
  foreign key (cosmetic_type, cosmetic_key)
    references public.bf_avatar_cosmetic_catalog(cosmetic_type, cosmetic_key),
  check ((source='level' and source_level is not null and source_level>=5 and mod(source_level,5)=0)
      or (source='legacy' and source_level is null))
);
alter table public.bf_avatar_cosmetics enable row level security;
create policy bf_avatar_cosmetics_self on public.bf_avatar_cosmetics
  for select to authenticated using (user_id=auth.uid());
revoke all on public.bf_avatar_cosmetics from public, anon, authenticated;
grant select on public.bf_avatar_cosmetics to authenticated;

-- Preserve currently equipped looks; all other styles become milestone unlocks.
insert into public.bf_avatar_cosmetics(user_id,cosmetic_type,cosmetic_key,source)
select id,'border',avatar_border,'legacy' from public.profiles where avatar_border is not null
on conflict do nothing;
insert into public.bf_avatar_cosmetics(user_id,cosmetic_type,cosmetic_key,source)
select id,'hat',avatar_hat,'legacy' from public.profiles where avatar_hat is not null
on conflict do nothing;

create table public.bf_level_avatar_rewards (
  user_id uuid not null references public.profiles(id) on delete cascade,
  level integer not null check (level>=5 and mod(level,5)=0),
  status text not null default 'pending' check (status in ('pending','awarded')),
  cosmetic_type text,
  cosmetic_key text,
  awarded_at timestamptz,
  primary key (user_id,level),
  foreign key (user_id,cosmetic_type,cosmetic_key)
    references public.bf_avatar_cosmetics(user_id,cosmetic_type,cosmetic_key),
  check (status='pending' and cosmetic_type is null and cosmetic_key is null and awarded_at is null
      or status='awarded' and cosmetic_type is not null and cosmetic_key is not null and awarded_at is not null)
);
alter table public.bf_level_avatar_rewards enable row level security;
create policy bf_level_avatar_rewards_self on public.bf_level_avatar_rewards
  for select to authenticated using (user_id=auth.uid());
revoke all on public.bf_level_avatar_rewards from public,anon,authenticated;
grant select on public.bf_level_avatar_rewards to authenticated;

create function public.bf_level_avatar_record(p_user uuid,p_level integer) returns void
language sql security definer set search_path=public,pg_temp as $$
  insert into public.bf_level_avatar_rewards(user_id,level)
  select p_user,n from generate_series(5,p_level,5)n
  on conflict do nothing;
$$;
create function public.bf_level_avatar_record_trigger() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.level>old.level then
    perform public.bf_level_avatar_record(new.id,public.level_for_xp(new.total_xp));
  end if;
  return new;
end $$;
create trigger bf_level_avatar_milestones after update of level on public.profiles
  for each row execute function public.bf_level_avatar_record_trigger();

-- Backfill every already-earned five-level milestone; collection remains idempotent.
insert into public.bf_level_avatar_rewards(user_id,level)
select p.id,n
from public.profiles p
cross join lateral generate_series(5,public.level_for_xp(p.total_xp),5)n
on conflict do nothing;

create function public.bf_avatar_cosmetics_state() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in to view avatar cosmetics'; end if;
  return jsonb_build_object(
    'border_keys',coalesce((select jsonb_agg(cosmetic_key order by cosmetic_key)
      from public.bf_avatar_cosmetics where user_id=uid and cosmetic_type='border'),'[]'::jsonb),
    'hat_keys',coalesce((select jsonb_agg(cosmetic_key order by cosmetic_key)
      from public.bf_avatar_cosmetics where user_id=uid and cosmetic_type='hat'),'[]'::jsonb)
  );
end $$;

create function public.bf_level_avatar_state(p_cycle integer default null) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();xp integer;lvl integer;cy integer;start_at integer;items jsonb;
begin
  if uid is null then raise exception 'Sign in to view level rewards'; end if;
  select total_xp into xp from public.profiles where id=uid;
  if not found then raise exception 'Create your profile first'; end if;
  lvl:=public.level_for_xp(xp);
  cy:=coalesce(p_cycle,(lvl-1)/50+1);
  if cy<1 or cy>21474836 then raise exception 'Invalid reward cycle'; end if;
  start_at:=(cy-1)*50;
  select jsonb_agg(jsonb_build_object(
    'level',n,'kind','avatar',
    'status',coalesce(r.status,case when n<=lvl then 'pending' else 'locked' end),
    'cosmetic_type',r.cosmetic_type,'cosmetic_key',r.cosmetic_key,
    'cosmetic_name',c.display_name,'awarded_at',r.awarded_at
  ) order by n) into items
  from generate_series(start_at+5,start_at+50,5)n
  left join public.bf_level_avatar_rewards r on r.user_id=uid and r.level=n
  left join public.bf_avatar_cosmetic_catalog c on c.cosmetic_type=r.cosmetic_type and c.cosmetic_key=r.cosmetic_key;
  return jsonb_build_object(
    'milestones',coalesce(items,'[]'::jsonb),
    'pending_count',(select count(*) from public.bf_level_avatar_rewards where user_id=uid and status='pending'),
    'awarded_total',(select count(*) from public.bf_level_avatar_rewards where user_id=uid and status='awarded'),
    'available_count',(select count(*) from public.bf_avatar_cosmetic_catalog c
      where not exists(select 1 from public.bf_avatar_cosmetics i where i.user_id=uid
        and i.cosmetic_type=c.cosmetic_type and i.cosmetic_key=c.cosmetic_key))
  );
end $$;

create function public.bf_level_avatar_rewards_collect(p_summary boolean default false) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();lvl integer;r public.bf_level_avatar_rewards;c record;items jsonb:='[]'::jsonb;
begin
  if uid is null then raise exception 'Sign in to collect level rewards'; end if;
  perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
  select public.level_for_xp(total_xp) into lvl from public.profiles where id=uid;
  if not found then raise exception 'Create your profile first'; end if;
  perform public.bf_level_avatar_record(uid,lvl);
  for r in select * from public.bf_level_avatar_rewards
    where user_id=uid and status='pending' and level<=lvl order by level for update loop
    select catalog.cosmetic_type,catalog.cosmetic_key,catalog.display_name
      into c
    from public.bf_avatar_cosmetic_catalog catalog
    where not exists (
      select 1 from public.bf_avatar_cosmetics owned
      where owned.user_id=uid and owned.cosmetic_type=catalog.cosmetic_type
        and owned.cosmetic_key=catalog.cosmetic_key
    )
    order by gen_random_uuid()
    limit 1;
    if not found then continue; end if;
    insert into public.bf_avatar_cosmetics(user_id,cosmetic_type,cosmetic_key,source,source_level)
      values(uid,c.cosmetic_type,c.cosmetic_key,'level',r.level);
    update public.bf_level_avatar_rewards set status='awarded',
      cosmetic_type=c.cosmetic_type,cosmetic_key=c.cosmetic_key,awarded_at=clock_timestamp()
      where user_id=uid and level=r.level returning * into r;
    items:=items||jsonb_build_array(jsonb_build_object(
      'level',r.level,'kind','avatar','status',r.status,'cosmetic_type',r.cosmetic_type,
      'cosmetic_key',r.cosmetic_key,'cosmetic_name',c.display_name,'awarded_at',r.awarded_at
    ));
  end loop;
  if p_summary then return jsonb_build_object('newly_awarded_count',jsonb_array_length(items)); end if;
  return public.bf_level_avatar_state()||jsonb_build_object('just_awarded',items);
end $$;

create function public.bf_profile_avatar_cosmetic_guard() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.avatar_border is not null and not exists(
    select 1 from public.bf_avatar_cosmetics i
    where i.user_id=new.id and i.cosmetic_type='border' and i.cosmetic_key=new.avatar_border
  ) then
    raise exception 'Unlock this avatar border before equipping it' using errcode='42501';
  end if;
  if new.avatar_hat is not null and not exists(
    select 1 from public.bf_avatar_cosmetics i
    where i.user_id=new.id and i.cosmetic_type='hat' and i.cosmetic_key=new.avatar_hat
  ) then
    raise exception 'Unlock this avatar hat before equipping it' using errcode='42501';
  end if;
  return new;
end $$;
create trigger bf_profile_avatar_cosmetic_guard before insert or update of avatar_border,avatar_hat on public.profiles
  for each row execute function public.bf_profile_avatar_cosmetic_guard();

revoke all on function public.bf_level_avatar_record(uuid,integer),
  public.bf_level_avatar_record_trigger(),public.bf_avatar_cosmetics_state(),
  public.bf_level_avatar_state(integer),public.bf_level_avatar_rewards_collect(boolean),
  public.bf_profile_avatar_cosmetic_guard() from public,anon,authenticated;
grant execute on function public.bf_avatar_cosmetics_state(),
  public.bf_level_avatar_state(integer),public.bf_level_avatar_rewards_collect(boolean) to authenticated;

notify pgrst,'reload schema';
commit;
