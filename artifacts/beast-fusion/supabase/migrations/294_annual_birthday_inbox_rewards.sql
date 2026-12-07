begin;

-- Birthday dates are private, optional, and stored without a birth year.
create table public.bf_player_birthdays(
  user_id uuid primary key references public.profiles(id) on delete cascade,
  birthday_month integer not null check(birthday_month between 1 and 12),
  birthday_day integer not null check(birthday_day between 1 and 31),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check(make_date(2000,birthday_month,birthday_day) is not null)
);
alter table public.bf_player_birthdays enable row level security;
revoke all on public.bf_player_birthdays from public,anon,authenticated;

create table public.bf_birthday_reward_deliveries(
  user_id uuid not null references public.profiles(id) on delete cascade,
  reward_year integer not null check(reward_year between 2000 and 9999),
  message_id uuid unique references public.bf_inbox_messages(id) on delete restrict,
  delivered_at timestamptz not null default clock_timestamp(),
  primary key(user_id,reward_year)
);
alter table public.bf_birthday_reward_deliveries enable row level security;
revoke all on public.bf_birthday_reward_deliveries from public,anon,authenticated;

create function public.bf_profile_birthday_state()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();birthday public.bf_player_birthdays;game_year integer;
begin
  if uid is null then raise exception 'Sign in to view birthday settings';end if;
  game_year:=extract(year from (clock_timestamp() at time zone 'America/New_York'))::integer;
  select * into birthday from public.bf_player_birthdays where user_id=uid;
  return jsonb_build_object(
    'birthday_month',birthday.birthday_month,
    'birthday_day',birthday.birthday_day,
    'reward_sent_this_year',exists(
      select 1 from public.bf_birthday_reward_deliveries d
      where d.user_id=uid and d.reward_year=game_year
    )
  );
end $$;

create function public.bf_profile_birthday_set(p_month integer,p_day integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in to save birthday settings';end if;
  if (p_month is null)<>(p_day is null) then raise exception 'Choose both a month and a day, or clear both';end if;
  if p_month is null then
    delete from public.bf_player_birthdays where user_id=uid;
  else
    if p_month not between 1 and 12 or p_day not between 1 and 31 then
      raise exception 'Choose a valid month and day';
    end if;
    begin
      perform make_date(2000,p_month,p_day);
    exception when datetime_field_overflow then
      raise exception 'That month does not have this day';
    end;
    insert into public.bf_player_birthdays(user_id,birthday_month,birthday_day)
    values(uid,p_month,p_day)
    on conflict(user_id) do update set
      birthday_month=excluded.birthday_month,
      birthday_day=excluded.birthday_day,
      updated_at=clock_timestamp();
  end if;
  return public.bf_profile_birthday_state();
end $$;

-- One annual gift per profile, sent during the birthday's Eastern calendar day.
-- February 29 birthdays receive the gift on February 28 in non-leap years.
create function public.bf_birthday_rewards_deliver()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  today date:=(clock_timestamp() at time zone 'America/New_York')::date;
  game_year integer;
  recipient record;
  v_message_id uuid;
  request_id uuid;
  sent integer:=0;
begin
  game_year:=extract(year from today)::integer;
  for recipient in
    select b.user_id
    from public.bf_player_birthdays b
    where b.birthday_month=extract(month from today)::integer
      and b.birthday_day=least(
        b.birthday_day,
        extract(day from (date_trunc('month',today)::date+interval '1 month - 1 day'))::integer
      )
      and not exists(
        select 1 from public.bf_birthday_reward_deliveries d
        where d.user_id=b.user_id and d.reward_year=game_year
      )
    order by b.user_id
  loop
    insert into public.bf_birthday_reward_deliveries(user_id,reward_year)
    values(recipient.user_id,game_year)
    on conflict(user_id,reward_year) do nothing;
    if not found then continue;end if;

    v_message_id:=gen_random_uuid();
    request_id:=md5('birthday-inbox:'||recipient.user_id::text||':'||game_year::text)::uuid;
    insert into public.bf_inbox_messages(
      id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload
    ) values(
      v_message_id,'Beast Fusion',request_id,'player',recipient.user_id,
      'Happy Birthday!',
      'Claim your exclusive Birthday Party Hat, Birthday Cake Sticker, and animated Confetti Birthday card border. Equip the hat in Settings; find the card cosmetics in your collection.',
      jsonb_build_array(
        jsonb_build_object(
          'kind','avatar_cosmetic','cosmetic_type','hat','key','birthday-party-hat',
          'quantity',1,'name','Birthday Party Hat',
          'template',jsonb_build_object('cosmetic_type','hat','cosmetic_key','birthday-party-hat','display_name','Birthday Party Hat')
        ),
        jsonb_build_object(
          'kind','cosmetic','key','birthday-cake-sticker','quantity',1,'name','Birthday Cake Sticker',
          'template',jsonb_build_object('key','birthday-cake-sticker','kind','sticker','name','Birthday Cake Sticker','symbol','🎂','exclusive',true)
        ),
        jsonb_build_object(
          'kind','cosmetic','key','birthday-confetti-border','quantity',1,'name','Confetti Birthday Border',
          'template',jsonb_build_object('key','birthday-confetti-border','kind','border','name','Confetti Birthday Border','symbol','🎊','exclusive',true)
        )
      ),
      jsonb_build_object('kind','birthday_reward','reward_year',game_year)
    );
    insert into public.bf_inbox_recipients(user_id,message_id)
    values(recipient.user_id,v_message_id);
    update public.bf_birthday_reward_deliveries d
      set message_id=v_message_id
      where user_id=recipient.user_id and reward_year=game_year;
    sent:=sent+1;
  end loop;
  return jsonb_build_object('sent',sent,'date',today);
end $$;

-- Register the new avatar style as exclusive, so level-up rolls cannot grant it.
alter table public.bf_avatar_cosmetic_catalog
  add column if not exists is_exclusive boolean not null default false;
insert into public.bf_avatar_cosmetic_catalog(cosmetic_type,cosmetic_key,display_name,is_exclusive)
values('hat','birthday-party-hat','Birthday Party Hat',true)
on conflict(cosmetic_type,cosmetic_key) do update
  set display_name=excluded.display_name,is_exclusive=true;

alter table public.profiles
  drop constraint if exists profiles_avatar_hat_check,
  add constraint profiles_avatar_hat_check check (
    avatar_hat is null or avatar_hat = any(array[
      'top-hat','fedora','halo','horns','snapback','turtle','nest-egg','crown','flower-crown','wizard','party-hat','beanie',
      'pirate','cowboy','deer-antlers','headphones','rain-cloud','butterfly','chef','jester','propeller','shell','sprout','starry-veil',
      'birthday-party-hat'
    ]::text[])
  );

-- Keep exclusive avatar styles out of future level-milestone rewards.
create or replace function public.bf_level_avatar_state(p_cycle integer default null) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();xp integer;lvl integer;cy integer;start_at integer;items jsonb;
begin
  if uid is null then raise exception 'Sign in to view level rewards';end if;
  select total_xp into xp from public.profiles where id=uid;
  if not found then raise exception 'Create your profile first';end if;
  lvl:=public.level_for_xp(xp);
  cy:=coalesce(p_cycle,(lvl-1)/50+1);
  if cy<1 or cy>21474836 then raise exception 'Invalid reward cycle';end if;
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
      where not c.is_exclusive and not exists(select 1 from public.bf_avatar_cosmetics i where i.user_id=uid
        and i.cosmetic_type=c.cosmetic_type and i.cosmetic_key=c.cosmetic_key))
  );
end $$;

create or replace function public.bf_level_avatar_rewards_collect(p_summary boolean default false) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();lvl integer;r public.bf_level_avatar_rewards;c record;items jsonb:='[]'::jsonb;
begin
  if uid is null then raise exception 'Sign in to collect level rewards';end if;
  perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
  select public.level_for_xp(total_xp) into lvl from public.profiles where id=uid;
  if not found then raise exception 'Create your profile first';end if;
  perform public.bf_level_avatar_record(uid,lvl);
  for r in select * from public.bf_level_avatar_rewards
    where user_id=uid and status='pending' and level<=lvl order by level for update loop
    select catalog.cosmetic_type,catalog.cosmetic_key,catalog.display_name
      into c
    from public.bf_avatar_cosmetic_catalog catalog
    where not catalog.is_exclusive
      and not exists(
        select 1 from public.bf_avatar_cosmetics owned
        where owned.user_id=uid and owned.cosmetic_type=catalog.cosmetic_type
          and owned.cosmetic_key=catalog.cosmetic_key
      )
    order by gen_random_uuid()
    limit 1;
    if not found then continue;end if;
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
  if p_summary then return jsonb_build_object('newly_awarded_count',jsonb_array_length(items));end if;
  return public.bf_level_avatar_state()||jsonb_build_object('just_awarded',items);
end $$;

-- Record the Inbox source for the hat unlock; it remains one-per-player.
alter table public.bf_avatar_cosmetics
  add column if not exists source_inbox uuid references public.bf_inbox_messages(id) on delete restrict;
alter table public.bf_avatar_cosmetics
  drop constraint if exists bf_avatar_cosmetics_source_check,
  drop constraint if exists bf_avatar_cosmetics_check;
alter table public.bf_avatar_cosmetics
  add constraint bf_avatar_cosmetics_source_check check(source in('level','legacy','admin','crate','birthday')),
  add constraint bf_avatar_cosmetics_check check(
    (source='level' and source_level is not null and source_level>=5 and mod(source_level,5)=0
      and source_adjustment is null and source_crate_opening is null and source_inbox is null)
    or (source='legacy' and source_level is null and source_adjustment is null and source_crate_opening is null and source_inbox is null)
    or (source='admin' and source_level is null and source_adjustment is not null and source_crate_opening is null and source_inbox is null)
    or (source='crate' and source_level is null and source_adjustment is null and source_crate_opening is not null and source_inbox is null)
    or (source='birthday' and source_level is null and source_adjustment is null and source_crate_opening is null and source_inbox is not null)
  );

insert into public.bf_cosmetic_catalog(key,kind,name,symbol,exclusive) values
  ('birthday-cake-sticker','sticker','Birthday Cake Sticker','🎂',true),
  ('birthday-confetti-border','border','Confetti Birthday Border','🎊',true)
on conflict(key) do update set
  kind=excluded.kind,name=excluded.name,symbol=excluded.symbol,exclusive=true;

-- This gift kind can only be claimed from a server-created birthday message.
do $patch$
declare definition text;old_text text;new_text text;
begin
  definition:=pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
  old_text:=$old$elsif g->>'kind'='cosmetic' then$old$;
  new_text:=$new$elsif g->>'kind'='avatar_cosmetic' then
    if qty<>1 or g->>'cosmetic_type'<>'hat' or g->>'key'<>'birthday-party-hat'
      or not exists(select 1 from public.bf_avatar_cosmetic_catalog
        where cosmetic_type='hat' and cosmetic_key='birthday-party-hat' and is_exclusive) then
      raise exception 'Invalid birthday avatar reward';
    end if;
    insert into public.bf_avatar_cosmetics(user_id,cosmetic_type,cosmetic_key,source,source_inbox)
      values(uid,'hat','birthday-party-hat','birthday',m.id)
      on conflict(user_id,cosmetic_type,cosmetic_key) do nothing;
  elsif g->>'kind'='cosmetic' then$new$;
  if position(old_text in definition)=0 then
    if position(new_text in definition)=0 then raise exception 'Unexpected Inbox claim cosmetic branch';end if;
  else
    definition:=replace(definition,old_text,new_text);
    execute definition;
  end if;
end $patch$;

revoke all on function public.bf_profile_birthday_state(),
  public.bf_profile_birthday_set(integer,integer),
  public.bf_birthday_rewards_deliver() from public,anon,authenticated;
grant execute on function public.bf_profile_birthday_state(),
  public.bf_profile_birthday_set(integer,integer) to authenticated;
grant execute on function public.bf_birthday_rewards_deliver() to service_role;
grant execute on function public.bf_level_avatar_state(integer),
  public.bf_level_avatar_rewards_collect(boolean) to authenticated;

notify pgrst,'reload schema';
commit;
