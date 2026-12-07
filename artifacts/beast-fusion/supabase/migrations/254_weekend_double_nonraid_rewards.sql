begin;

create or replace function public.bf_is_double_reward_weekend(p_at timestamptz default clock_timestamp())
returns boolean
language sql
stable
set search_path=pg_catalog,pg_temp
as $$
  select extract(isodow from (p_at at time zone 'America/New_York')) in (6,7)
$$;

create or replace function public.bf_credit_coins(
  p_user uuid,p_key text,p_kind text,p_amount integer,p_details jsonb
)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  added integer;
  award integer:=p_amount;
  raid_reward boolean;
  event_details jsonb:=coalesce(p_details,'{}'::jsonb);
begin
  if p_amount<=0 then raise exception 'Reward must be positive'; end if;

  raid_reward :=
    lower(coalesce(p_kind,'')) like '%raid%'
    or lower(coalesce(p_key,'')) like '%raid%'
    or event_details ? 'raid';

  -- Raid reward functions credit coins before updating account XP. This
  -- transaction-local marker keeps their XP at its normal rate as well.
  perform set_config('bf.weekend_skip_xp',case when raid_reward then 'true' else 'false' end,true);

  if public.bf_is_double_reward_weekend(clock_timestamp()) and not raid_reward then
    award:=p_amount*2;
    event_details:=event_details||jsonb_build_object(
      'weekend_reward_multiplier',2,
      'base_coin_reward',p_amount
    );
  end if;

  insert into public.bf_wallets(user_id) values(p_user) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id=p_user for update;
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(p_user,p_key,p_kind,award,event_details) on conflict do nothing;
  get diagnostics added=row_count;
  if added=1 then
    update public.bf_wallets
    set balance=balance+award,updated_at=clock_timestamp()
    where user_id=p_user;
  end if;
end
$$;

create or replace function public.bf_double_weekend_account_xp()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  earned bigint;
begin
  if new.total_xp is null or old.total_xp is null or new.total_xp<=old.total_xp then
    return new;
  end if;
  if current_setting('bf.weekend_skip_xp',true)='true'
    or not public.bf_is_double_reward_weekend(clock_timestamp()) then
    return new;
  end if;

  earned:=new.total_xp-old.total_xp;
  new.total_xp:=old.total_xp+earned*2;
  new.level:=public.level_for_xp(new.total_xp);
  return new;
end
$$;

drop trigger if exists bf_double_weekend_account_xp on public.profiles;
create trigger bf_double_weekend_account_xp
before update of total_xp on public.profiles
for each row execute function public.bf_double_weekend_account_xp();

create or replace function public.bf_double_weekend_pet_xp()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  earned bigint;
begin
  if new.xp is null or old.xp is null or new.xp<=old.xp then
    return new;
  end if;
  if current_setting('bf.weekend_skip_xp',true)='true'
    or not public.bf_is_double_reward_weekend(clock_timestamp()) then
    return new;
  end if;

  earned:=new.xp-old.xp;
  new.xp:=old.xp+earned*2;
  return new;
end
$$;

drop trigger if exists bf_double_weekend_pet_xp on public.bf_companions;
create trigger bf_double_weekend_pet_xp
before update of xp on public.bf_companions
for each row execute function public.bf_double_weekend_pet_xp();

revoke all on function public.bf_is_double_reward_weekend(timestamptz) from public,anon;
revoke all on function public.bf_double_weekend_account_xp() from public,anon,authenticated;
revoke all on function public.bf_double_weekend_pet_xp() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
