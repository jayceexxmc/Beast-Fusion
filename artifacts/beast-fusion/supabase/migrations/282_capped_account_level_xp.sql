begin;
set local lock_timeout='5s';
lock table public.profiles in share row exclusive mode;

create or replace function public.bf_account_xp_required_for_level(p_level integer)
returns integer
language sql immutable strict
set search_path=pg_catalog
as $$
 select least(5000::bigint,100::bigint+(greatest(p_level::bigint,1)-1)*50)::integer
$$;
revoke all on function public.bf_account_xp_required_for_level(integer) from public,anon,authenticated;

create or replace function public.bf_account_xp_before_level(p_level integer)
returns bigint
language sql immutable strict
set search_path=pg_catalog
as $$
 select case
  when greatest(p_level::bigint,1)<=100 then
   100::bigint*(greatest(p_level::bigint,1)-1)
   +25::bigint*(greatest(p_level::bigint,1)-1)*(greatest(p_level::bigint,1)-2)
  else 252450::bigint+(p_level::bigint-100)*5000
 end
$$;
revoke all on function public.bf_account_xp_before_level(integer) from public,anon,authenticated;

create or replace function public.level_for_xp(p_total_xp integer)
returns integer
language plpgsql immutable strict
set search_path=pg_catalog
as $$
declare
 v_level integer:=1;
 v_remaining integer:=greatest(p_total_xp,0);
 v_cost integer;
begin
 if v_remaining>=252450 then
  return 100+(v_remaining-252450)/5000;
 end if;
 loop
  v_cost:=least(5000,100+((v_level-1)*50));
  exit when v_remaining<v_cost;
  v_remaining:=v_remaining-v_cost;
  v_level:=v_level+1;
 end loop;
 return v_level;
end;
$$;

create table if not exists public.bf_account_level_reward_baselines(
 user_id uuid primary key references public.profiles(id) on delete cascade,
 no_backpay_through_level integer not null check(no_backpay_through_level>=1),
 created_at timestamptz not null default clock_timestamp()
);
alter table public.bf_account_level_reward_baselines enable row level security;
revoke all on table public.bf_account_level_reward_baselines from public,anon,authenticated;

create or replace function public.bf_level_record(p_user uuid,p_level integer)
returns void
language sql security definer
set search_path=public,pg_temp
as $$
 insert into public.bf_level_rewards(user_id,level,kind,rarity)
 select p_user,n,case when mod(n,50)=0 then 'voucher' else 'card' end,
  case mod(n,50) when 10 then 'rare' when 20 then 'epic' when 30 then 'legendary' when 40 then 'mythical' end
 from generate_series(10,p_level,10)n
 where n>coalesce((select b.no_backpay_through_level
  from public.bf_account_level_reward_baselines b where b.user_id=p_user),1)
 on conflict do nothing;
$$;

create or replace function public.bf_level_avatar_record(p_user uuid,p_level integer)
returns void
language sql security definer
set search_path=public,pg_temp
as $$
 insert into public.bf_level_avatar_rewards(user_id,level)
 select p_user,n from generate_series(5,p_level,5)n
 where n>coalesce((select b.no_backpay_through_level
  from public.bf_account_level_reward_baselines b where b.user_id=p_user),1)
 on conflict do nothing;
$$;

create or replace function public.bf_level_coin_reward()
returns trigger
language plpgsql security definer
set search_path=public,pg_temp
as $$
declare lvl integer;remaining bigint;part integer;chunk integer;
begin
 if current_setting('bf.account_level_rebase',true)='true' then return new;end if;
 if new.level<=old.level then return new;end if;
 for lvl in old.level+1..new.level loop
  remaining:=public.bf_account_level_coin_amount(lvl);part:=0;
  while remaining>0 loop
   part:=part+1;chunk:=least(remaining,2147483647)::integer;
   perform public.bf_credit_coins(new.id,'level:'||lvl||case when part=1 then '' else ':part:'||part end,
    'level',chunk,jsonb_strip_nulls(jsonb_build_object('level',lvl,'part',part,
     'match_id',nullif(current_setting('bf.reward_match_id',true),''),
     'room_id',nullif(current_setting('bf.reward_room_id',true),''))));
   remaining:=remaining-chunk;
  end loop;
 end loop;
 return new;
end;
$$;

create or replace function public.bf_level_record_trigger()
returns trigger
language plpgsql security definer
set search_path=public,pg_temp
as $$
begin
 if current_setting('bf.account_level_rebase',true)='true' then return new;end if;
 if new.level>old.level then perform public.bf_level_record(new.id,public.level_for_xp(new.total_xp));end if;
 return new;
end;
$$;

create or replace function public.bf_level_avatar_record_trigger()
returns trigger
language plpgsql security definer
set search_path=public,pg_temp
as $$
begin
 if current_setting('bf.account_level_rebase',true)='true' then return new;end if;
 if new.level>old.level then
  perform public.bf_level_avatar_record(new.id,public.level_for_xp(new.total_xp));
 end if;
 return new;
end;
$$;

do $patch$
declare
 definition text:=pg_get_functiondef('public.bf_level_reward_state(integer)'::regprocedure);
 old_earned constant text:=$old$earned:=100::bigint*(lvl-1)+25::bigint*(lvl-1)*(lvl-2);$old$;
 new_earned constant text:=$new$earned:=public.bf_account_xp_before_level(lvl);$new$;
 old_xp constant text:=$old$'xp_required',100+(lvl-1)*50,'xp_to_next',100+(lvl-1)*50-(xp-earned),$old$;
 new_xp constant text:=$new$'xp_required',public.bf_account_xp_required_for_level(lvl),
  'xp_to_next',public.bf_account_xp_required_for_level(lvl)-(xp-earned),$new$;
 old_status constant text:=$old$'status',coalesce(r.status,case when n<=lvl then 'pending' else 'locked' end),$old$;
 new_status constant text:=$new$'status',coalesce(r.status,case when n<=lvl and n>coalesce(
   (select b.no_backpay_through_level from public.bf_account_level_reward_baselines b where b.user_id=uid),1)
   then 'pending' else 'locked' end),$new$;
begin
 if strpos(definition,old_earned)>0 then
  definition:=replace(definition,old_earned,new_earned);
 elsif strpos(definition,new_earned)=0 then
  raise exception 'Unexpected account level reward XP formula; inspect the live reward state function';
 end if;
 if strpos(definition,old_xp)>0 then
  definition:=replace(definition,old_xp,new_xp);
 elsif strpos(definition,new_xp)=0 then
  raise exception 'Unexpected account level reward progress fields; inspect the live reward state function';
 end if;
 if strpos(definition,old_status)>0 then
  definition:=replace(definition,old_status,new_status);
 elsif strpos(definition,new_status)=0 then
  raise exception 'Unexpected account level reward status fallback; inspect the live reward state function';
 end if;
 execute definition;
end;
$patch$;

insert into public.bf_account_level_reward_baselines(user_id,no_backpay_through_level)
select id,greatest(1,public.level_for_xp(coalesce(total_xp,0)))
from public.profiles
on conflict(user_id) do nothing;

set local bf.account_level_rebase='true';
update public.profiles
set level=public.level_for_xp(coalesce(total_xp,0))
where level is distinct from public.level_for_xp(coalesce(total_xp,0));

notify pgrst,'reload schema';
commit;
