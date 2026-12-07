begin;
set local lock_timeout='5s';
-- Establish an atomic boundary between the old reward rule and its backpay.
lock table public.profiles in share row exclusive mode;

create or replace function public.bf_account_level_coin_amount(p_level integer)
returns bigint language sql immutable strict set search_path=pg_catalog as $$
 select (greatest(p_level::bigint,1)-1)*100
$$;
revoke all on function public.bf_account_level_coin_amount(integer) from public,anon,authenticated;

create or replace function public.bf_level_coin_reward()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare lvl integer;remaining bigint;part integer;chunk integer;
begin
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
end$$;

do $patch$
declare definition text:=pg_get_functiondef('public.bf_level_reward_state(integer)'::regprocedure);
begin
 if strpos(definition,$old$'per_level_coins',100,$old$)>0 then
  execute replace(definition,$old$'per_level_coins',100,$old$,
   $new$'per_level_coins',public.bf_account_level_coin_amount(lvl+1),'level_coin_step',100,$new$);
 elsif strpos(definition,$new$'level_coin_step',100,$new$)=0 then
  raise exception 'Unexpected account reward state; inspect its current coin metadata before upgrading';
 end if;
end $patch$;

create table if not exists public.bf_level_coin_backpay_runs(
 upgrade_key text primary key,
 notified_users integer not null default 0,
 paid_users integer not null default 0,
 total_coins numeric not null default 0,
 completed_at timestamptz
);
alter table public.bf_level_coin_backpay_runs enable row level security;
revoke all on table public.bf_level_coin_backpay_runs from public,anon,authenticated;

do $backpay$
declare
 player record;inserted integer;due numeric;target numeric;paid numeric;
 remaining numeric;part integer;chunk integer;message_id uuid;body text;
 recipients integer:=0;beneficiaries integer:=0;total numeric:=0;
begin
 insert into public.bf_level_coin_backpay_runs(upgrade_key) values('progressive_100') on conflict do nothing;
 get diagnostics inserted=row_count;
 if inserted=0 then return;end if;
 for player in select id,level from public.profiles order by id for update loop
  target:=50::numeric*player.level*(player.level-1);
  select coalesce(sum(amount),0) into paid from public.bf_coin_events where user_id=player.id and kind='level';
  due:=greatest(0,target-paid);remaining:=due;part:=0;
  while remaining>0 loop
   part:=part+1;chunk:=least(remaining,2147483647)::integer;
   perform public.bf_credit_coins(player.id,'level-progressive-backpay:'||part,'level',chunk,
    jsonb_build_object('reason','progressive_account_level_backpay','level',player.level,
     'part',part,'total_backpay',due,'expected_level_coins',target,'previous_level_coins',paid));
   remaining:=remaining-chunk;
  end loop;
  body:=E'Account level-up coin rewards have increased!\n\n'
   ||E'Level 2 earns 100 coins, level 3 earns 200, level 4 earns 300, and every later level pays 100 more than the previous one. Pet levels are separate.\n\n'
   ||'Your account was level '||player.level||' when this update was applied. '
   ||case when due>0 then 'We have added '||due::text||' coins directly to your balance to cover the difference between the new total for your level and your previously recorded account level-up coin rewards. These coins are already credited; no claim is needed.'
    else 'Your previously recorded account level-up coin rewards already meet the new total for your level, so no extra backpay was due. No coins were removed.' end
   ||E'\n\nYour next level-up will earn '||public.bf_account_level_coin_amount(player.level+1)||' coins. Future rewards will continue increasing by 100 coins each level.';
  message_id:=md5('system:progressive-account-level-coins:'||player.id)::uuid;
  insert into public.bf_inbox_messages(id,sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
   values(message_id,null,'System',message_id,'player',player.id,'Account level-up coins increased · backpay update',
    body,'[]'::jsonb,jsonb_build_object('type','account_level_coin_backpay','level',player.level,'coins',due))
   on conflict(id) do nothing;
  insert into public.bf_inbox_recipients(user_id,message_id,claimed_at)
   values(player.id,message_id,clock_timestamp()) on conflict do nothing;
  recipients:=recipients+1;total:=total+due;
  if due>0 then beneficiaries:=beneficiaries+1;end if;
 end loop;
 update public.bf_level_coin_backpay_runs set notified_users=recipients,paid_users=beneficiaries,
  total_coins=total,completed_at=clock_timestamp() where upgrade_key='progressive_100';
end $backpay$;
notify pgrst,'reload schema';
commit;
