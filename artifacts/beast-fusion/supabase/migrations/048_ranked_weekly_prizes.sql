begin;
-- Preserve monthly history. The new schedule starts in the current UTC week,
-- rather than retroactively paying weeks already covered by monthly prizes.
create table public.bf_ranked_weekly_schedule(
 singleton boolean primary key default true check(singleton),
 first_week date not null check(extract(isodow from first_week)=1)
);
insert into public.bf_ranked_weekly_schedule values(true,date_trunc('week',clock_timestamp() at time zone 'UTC')::date);
create table public.bf_ranked_weeks(
 week_start date primary key check(extract(isodow from week_start)=1),
 settled_at timestamptz not null,results jsonb not null
);
alter table public.bf_ranked_weekly_schedule enable row level security;
alter table public.bf_ranked_weeks enable row level security;
revoke all on public.bf_ranked_weekly_schedule,public.bf_ranked_weeks from public,anon,authenticated;
grant all on public.bf_ranked_weekly_schedule,public.bf_ranked_weeks to service_role;
revoke insert,update,delete on public.bf_ranked_effect_ownership from anon,authenticated;
alter table public.bf_ranked_custom_requests add column period_kind text not null default 'month' check(period_kind in('month','week'));
alter table public.bf_ranked_custom_requests drop constraint bf_ranked_custom_requests_user_id_month_key;
alter table public.bf_ranked_custom_requests add unique(user_id,month,period_kind);

create function public.bf_ranked_week_start(p_at timestamptz) returns date
language sql immutable set search_path=public,pg_temp as $$
 select date_trunc('week',p_at at time zone 'UTC')::date
$$;
revoke all on function public.bf_ranked_week_start(timestamptz) from public,anon,authenticated;

create or replace function public.bf_ranked_payout(p_position integer) returns jsonb
language sql immutable as $$
 select jsonb_build_object('coins',case p_position when 1 then 100000 when 2 then 50000 when 3 then 25000 when 4 then 15000 when 5 then 10000
  else case when p_position<=10 then 3000 when p_position<=25 then 1500 else 750 end end,
 'fusion_cells',case when p_position=1 then 20 when p_position<=3 then 12 when p_position<=10 then 6 when p_position<=25 then 3 else 1 end,
 'mythic_plus',case when p_position=1 then 10 when p_position<=3 then 6 when p_position<=10 then 3 when p_position<=25 then 2 else 1 end,
 'unique_crates',case p_position when 1 then 10 when 2 then 5 when 3 then 3 when 4 then 2 when 5 then 1 else 0 end)
$$;

-- Remove the effect grant only from the live Unique-opening implementation.
-- Keep historical receipts and previously earned permanent effects intact.
do $patch$
declare def text;start_at integer;end_at integer;
begin
 def:=pg_get_functiondef('public.bf_ranked_action(text,jsonb)'::regprocedure);
 start_at:=strpos(def,'    select key into effect from public.bf_ranked_effects e where length(e.key)<=30');
 end_at:=strpos(def,'    insert into public.bf_ranked_effect_ownership values(uid,effect) on conflict do nothing;');
 if start_at=0 or end_at<=start_at then raise exception 'Unexpected Unique Crate effect implementation';end if;
 def:=substring(def,1,start_at-1)||substring(def,end_at+length('    insert into public.bf_ranked_effect_ownership values(uid,effect) on conflict do nothing;'));
 execute def;
end $patch$;

create function public.bf_ranked_champion_bonus(p_user uuid,p_parent text,p_week date) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare effect text;v uuid;
begin
 -- The finite reward pool is the same canonical pool used by the existing
 -- effect picker. Previously generated long-key effects remain owned/equippable.
 select e.key into effect from public.bf_ranked_effects e
 where length(e.key)<=30 and not exists(
  select 1 from public.bf_ranked_effect_ownership o where o.user_id=p_user and o.effect_key=e.key)
 order by gen_random_uuid() limit 1;
 if effect is not null then
  insert into public.bf_ranked_effect_ownership values(p_user,effect);
  return jsonb_build_object('username_effect',effect);
 end if;
 insert into public.bf_card_variants(parent_identity,label,active,create_request,ranked_prize,founder_id,founder_username,discovered_at)
 values(p_parent,'Champion Encore · Week of '||p_week,true,gen_random_uuid(),true,p_user,
  (select username from public.profiles where id=p_user),clock_timestamp()) returning id into v;
 perform public.bf_ranked_base_card(p_user,p_parent);
 insert into public.bf_variant_ownership(user_id,variant_id) values(p_user,v);
 return jsonb_build_object('bonus_triple_variant',public.bf_variant_info(v));
end $$;
revoke all on function public.bf_ranked_champion_bonus(uuid,text,date) from public,anon,authenticated;

create or replace function public.bf_ranked_settle() returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare wk date;results jsonb;entry record;payout jsonb;v uuid;parent text;a public.bf_animal_catalog;done integer:=0;cutoff date;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('bf-ranked-season-settle',0)) then return 0;end if;
 cutoff:=public.bf_ranked_week_start(clock_timestamp());
 for wk in select distinct public.bf_ranked_week_start(completed_at) from public.bf_ranked_wins
 where completed_at<cutoff::timestamp at time zone 'UTC'
 and completed_at>=(select first_week from public.bf_ranked_weekly_schedule)::timestamp at time zone 'UTC'
 and not exists(select 1 from public.bf_ranked_weeks s where s.week_start=public.bf_ranked_week_start(completed_at))
 order by 1 limit 12 loop
  results:='[]';
  select * into a from public.bf_active_animal_catalog order by (rarity='mythical') desc,id limit 1;
  if a.id is null then raise exception 'Install the animal catalog before settling Ranked rewards';end if;
  parent:='animal:'||a.id;
  insert into public.bf_card_variants(parent_identity,label,active,create_request,ranked_prize)
  values(parent,'Ranked Champion · Week of '||wk,true,gen_random_uuid(),true) returning id into v;
  for entry in select row_number() over(order by count(*) desc,max(w.completed_at),w.user_id)::integer position,w.user_id,count(*)::integer wins
   from public.bf_ranked_wins w where w.completed_at>=wk::timestamp at time zone 'UTC'
   and w.completed_at<(wk+7)::timestamp at time zone 'UTC'
   group by w.user_id order by count(*) desc,max(w.completed_at),w.user_id limit 100 loop
   perform 1 from public.profiles where id=entry.user_id for update;
   payout:=public.bf_ranked_payout(entry.position);
   perform public.bf_credit_coins(entry.user_id,'ranked-week:'||wk,'admin',(payout->>'coins')::integer,
    jsonb_build_object('ranked_week',wk,'position',entry.position));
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
   if entry.position=1 then
    payout:=payout||public.bf_ranked_champion_bonus(entry.user_id,parent,wk);
    insert into public.bf_ranked_custom_requests(user_id,month,period_kind) values(entry.user_id,wk,'week') on conflict do nothing;
   end if;
   results:=results||jsonb_build_array(to_jsonb(entry)||payout);
  end loop;
  insert into public.bf_ranked_weeks values(wk,clock_timestamp(),results);done:=done+1;
 end loop;return done;
end $$;
revoke all on function public.bf_ranked_settle() from public,anon,authenticated;
grant execute on function public.bf_ranked_settle() to service_role;

-- Keep existing milestones, paid entitlements and API aliases for older clients,
-- but replace monthly competition data with the current weekly window.
do $patch$
declare def text;
begin
 def:=pg_get_functiondef('public.bf_ranked_state()'::regprocedure);
 if strpos(def,'month_start:=date_trunc(''month'',clock_timestamp() at time zone ''UTC'')::date;')=0 then raise exception 'Unexpected Ranked state period';end if;
 def:=replace(def,'month_start:=date_trunc(''month'',clock_timestamp() at time zone ''UTC'')::date;',
  'month_start:=public.bf_ranked_week_start(clock_timestamp());');
 def:=replace(def,'where w.completed_at>=month_start::timestamp at time zone ''UTC'' group by',
  'where w.completed_at>=month_start::timestamp at time zone ''UTC'' and w.completed_at<(month_start+7)::timestamp at time zone ''UTC'' group by');
 def:=replace(def,'''month'',to_char(month_start,''YYYY-MM''),''leaderboard'',leaderboard,',
  '''week_start'',month_start,''week_end'',month_start+6,''payout_at'',(month_start+7)::timestamp at time zone ''UTC'',
   ''weekly_rewards'',(select jsonb_agg(public.bf_ranked_payout(n)||jsonb_build_object(''from'',n,''to'',case n when 6 then 10 when 11 then 25 when 26 then 100 else n end)) from unnest(array[1,2,3,4,5,6,11,26])n),
   ''own_week_wins'',(select count(*) from public.bf_ranked_wins where user_id=uid and completed_at>=month_start::timestamp at time zone ''UTC'' and completed_at<(month_start+7)::timestamp at time zone ''UTC''),
   ''month'',to_char(month_start,''YYYY-MM-DD''),''leaderboard'',leaderboard,');
 execute def;
end $patch$;
notify pgrst,'reload schema';
commit;
