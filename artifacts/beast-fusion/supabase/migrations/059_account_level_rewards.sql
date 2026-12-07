begin;

-- Existing coin ledger remains authoritative, including its per-level deduplication.
update public.bf_economy_rules set level_bonus=100;
alter table public.bf_ranked_custom_requests drop constraint bf_ranked_custom_requests_source_check;
alter table public.bf_ranked_custom_requests drop constraint bf_ranked_custom_requests_check;
alter table public.bf_ranked_custom_requests add constraint bf_ranked_custom_requests_source_check
 check(source in('ranked','paid','level'));
alter table public.bf_ranked_custom_requests add constraint bf_ranked_custom_requests_check
 check((source='ranked' and month is not null) or (source in('paid','level') and month is null));

create table public.bf_level_rewards(
 user_id uuid not null references public.profiles(id) on delete cascade,
 level integer not null check(level>=10 and mod(level,10)=0),
 kind text not null check(kind in('card','voucher')),
 rarity text,
 status text not null default 'pending' check(status in('pending','awarded')),
 card_id uuid references public.cards(id) on delete set null,
 card jsonb,
 voucher_id uuid references public.bf_ranked_custom_requests(id) on delete set null,
 preferred_new boolean,
 created_at timestamptz not null default clock_timestamp(),
 awarded_at timestamptz,
 primary key(user_id,level),
 check(kind=case when mod(level,50)=0 then 'voucher' else 'card' end and
  rarity is not distinct from case mod(level,50) when 10 then 'uncommon' when 20 then 'rare' when 30 then 'epic' when 40 then 'mythical' end),
 check(status='pending' or (awarded_at is not null and
  ((kind='card' and card is not null) or kind='voucher')))
);
alter table public.bf_level_rewards enable row level security;
revoke all on public.bf_level_rewards from public,anon,authenticated;
grant select on public.bf_level_rewards to authenticated;
create policy bf_level_rewards_self on public.bf_level_rewards for select to authenticated using(user_id=auth.uid());

create function public.bf_level_record(p_user uuid,p_level integer) returns void
language sql security definer set search_path=public,pg_temp as $$
 insert into public.bf_level_rewards(user_id,level,kind,rarity)
 select p_user,n,case when mod(n,50)=0 then 'voucher' else 'card' end,
  case mod(n,50) when 10 then 'uncommon' when 20 then 'rare' when 30 then 'epic' when 40 then 'mythical' end
 from generate_series(10,p_level,10)n on conflict do nothing;
$$;
create function public.bf_level_record_trigger() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.level>old.level then perform public.bf_level_record(new.id,public.level_for_xp(new.total_xp));end if;
 return new;
end $$;
create trigger bf_level_milestones after update of level on public.profiles
 for each row execute function public.bf_level_record_trigger();

-- Record historical milestones only; no past coin grants and no catalog scans in XP transactions.
insert into public.bf_level_rewards(user_id,level,kind,rarity)
 select p.id,n,case when mod(n,50)=0 then 'voucher' else 'card' end,
 case mod(n,50) when 10 then 'uncommon' when 20 then 'rare' when 30 then 'epic' when 40 then 'mythical' end
 from public.profiles p cross join lateral generate_series(10,public.level_for_xp(p.total_xp),10)n
 on conflict do nothing;

create function public.bf_level_card_pool(p_user uuid,p_rarity text)
returns setof public.bf_crate_animal_pool language sql stable security definer set search_path=public,pg_temp as $$
 with owned as(
  select source_catalog_id,bool_or(rarity=p_rarity) has_target,bool_or(rarity=p_rarity and copies<99) room
  from public.cards where owner_id=p_user and source_catalog_id is not null group by source_catalog_id
 )
 select a.* from public.bf_crate_animal_pool a left join owned o on o.source_catalog_id=a.id
 where a.rarity=p_rarity and (not coalesce(o.has_target,false) or coalesce(o.room,false));
$$;

create function public.bf_level_reward_state(p_cycle integer default null) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();xp integer;lvl integer;cy integer;start_at integer;earned bigint;
 milestones jsonb;odds jsonb;
begin
 if uid is null then raise exception 'Sign in to view level rewards';end if;
 select total_xp into xp from public.profiles where id=uid;
 if not found then raise exception 'Create your profile first';end if;
 lvl:=public.level_for_xp(xp);cy:=coalesce(p_cycle,(lvl-1)/50+1);
 if cy<1 or cy>21474836 then raise exception 'Invalid reward cycle';end if;
 start_at:=(cy-1)*50;
 earned:=100::bigint*(lvl-1)+25::bigint*(lvl-1)*(lvl-2);
 select jsonb_agg(jsonb_build_object('level',n,'kind',case when mod(n,50)=0 then 'voucher' else 'card' end,
  'rarity',case mod(n,50) when 10 then 'uncommon' when 20 then 'rare' when 30 then 'epic' when 40 then 'mythical' end,
  'status',coalesce(r.status,case when n<=lvl then 'pending' else 'locked' end),
  'card',r.card,'voucher_id',r.voucher_id,'voucher_status',v.status,'preferred_new',r.preferred_new,'awarded_at',r.awarded_at) order by n)
 into milestones from generate_series(start_at+10,start_at+50,10)n
 left join public.bf_level_rewards r on r.user_id=uid and r.level=n
 left join public.bf_ranked_custom_requests v on v.id=r.voucher_id;
 -- Four indexed set-based pool queries; never call a retirement helper once per species.
 with counts as(
  select tier,count(a.id)::integer eligible,
   count(a.id) filter(where o.id is null)::integer fresh
  from unnest(array['uncommon','rare','epic','mythical']) tier
  left join lateral public.bf_level_card_pool(uid,tier) a on true
  left join (select distinct source_catalog_id id from public.cards where owner_id=uid) o on o.id=a.id
  group by tier
 )
 select jsonb_object_agg(tier,jsonb_build_object('eligible_count',eligible,'new_count',fresh,
  'pool_count',case when fresh>0 then fresh else eligible end,
  'per_card_percent',case when greatest(fresh,eligible)=0 then 0 else 100.0/(case when fresh>0 then fresh else eligible end) end,
  'duplicate_fallback',fresh=0 and eligible>0)) into odds from counts;
 return jsonb_build_object('level',lvl,'lifetime_xp',xp,'xp_in_level',xp-earned,
  'xp_required',100+(lvl-1)*50,'xp_to_next',100+(lvl-1)*50-(xp-earned),'per_level_coins',100,
  'cycle',cy,'cycle_start',start_at+1,'cycle_end',start_at+50,'milestones',milestones,'odds',odds,
  'pending_count',(select count(*) from public.bf_level_rewards where user_id=uid and status='pending'),
  'awarded_total',(select count(*) from public.bf_level_rewards where user_id=uid and status='awarded'),'just_awarded','[]'::jsonb);
end $$;

create function public.bf_level_rewards_collect(p_summary boolean default false) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();lvl integer;r public.bf_level_rewards;t record;c public.cards;
 voucher uuid;details jsonb;fresh boolean;items jsonb:='[]';available_tiers text[]:='{}';
begin
 if uid is null then raise exception 'Sign in to collect level rewards';end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
 select public.level_for_xp(total_xp) into lvl from public.profiles where id=uid;
 if not found then raise exception 'Create your profile first';end if;
 perform public.bf_level_record(uid,lvl);
 if exists(select 1 from public.bf_level_rewards where user_id=uid and status='pending' and kind='card' and level<=lvl) then
  select coalesce(array_agg(tier),'{}') into available_tiers
   from unnest(array['uncommon','rare','epic','mythical']) tier
   where exists(select 1 from public.bf_level_card_pool(uid,tier));
 end if;
 for r in select * from public.bf_level_rewards where user_id=uid and status='pending' and level<=lvl
  and (kind='voucher' or rarity=any(available_tiers))
  order by (kind='voucher') desc,level limit 20 for update loop
  c:=null;details:=null;voucher:=null;fresh:=null;
  if r.kind='voucher' then
   insert into public.bf_ranked_custom_requests(user_id,month,source) values(uid,null,'level') returning id into voucher;
  else
   -- The first group (unowned species) wins; random order is uniform within that group.
   select a.*,not exists(select 1 from public.cards where owner_id=uid and source_catalog_id=a.id) is_unowned
    into t from public.bf_level_card_pool(uid,r.rarity) a order by is_unowned desc,random() limit 1;
   if not found then continue;end if; -- Keep the earned entitlement, do not substitute a wrong rarity or hidden card.
   fresh:=t.is_unowned;
   select * into c from public.cards where owner_id=uid and source_catalog_id=t.id and rarity=r.rarity and copies<99
    order by created_at limit 1 for update;
   if found then update public.cards set copies=copies+1 where id=c.id returning * into c;
   else
    insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
     values(uid,t.name,t.element,t.power,'Animal',r.rarity,t.id,t.species,t.art_seed,
      'An animal earned at account level '||r.level||'. Power is unchanged from the catalog.') returning * into c;
   end if;
   select to_jsonb(c)||jsonb_build_object('shared_name',coalesce(s.name,t.name),'shared_image_path',s.image_path) into details
    from (select 1) q left join public.bf_shared_defaults s on s.identity='animal:'||t.id;
  end if;
  update public.bf_level_rewards set status='awarded',card_id=c.id,card=details,voucher_id=voucher,
   preferred_new=fresh,awarded_at=clock_timestamp() where user_id=uid and level=r.level returning * into r;
  items:=items||jsonb_build_array(jsonb_build_object('level',r.level,'kind',r.kind,'rarity',r.rarity,'status',r.status,
   'card',r.card,'voucher_id',r.voucher_id,'voucher_status',case when r.kind='voucher' then 'available' end,
   'preferred_new',r.preferred_new,'awarded_at',r.awarded_at));
 end loop;
 if p_summary then return jsonb_build_object('newly_awarded_count',jsonb_array_length(items));end if;
 return public.bf_level_reward_state()||jsonb_build_object('just_awarded',items);
end $$;

-- Keep the existing owner-checked, PG, admin-reviewed custom-card redemption workflow.
do $$ declare d text;
begin
 select pg_get_functiondef('public.bf_ranked_action(text,jsonb)'::regprocedure) into d;
 d:=replace(d,'A first-place custom card entitlement is required','An available custom-card voucher is required');
 execute d;
end $$;
revoke all on function public.bf_level_record(uuid,integer),public.bf_level_record_trigger(),
 public.bf_level_card_pool(uuid,text),public.bf_level_reward_state(integer),public.bf_level_rewards_collect(boolean) from public,anon,authenticated;
grant execute on function public.bf_level_reward_state(integer),public.bf_level_rewards_collect(boolean) to authenticated;
commit;
