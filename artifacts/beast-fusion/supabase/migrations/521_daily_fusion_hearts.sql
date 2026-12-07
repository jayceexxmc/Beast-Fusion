begin;

alter table public.bf_daily_fusion_feed
  add column if not exists reaction_revision bigint not null default 0;

create table public.bf_daily_fusion_reactions (
  discovery_id uuid not null references public.bf_daily_fusion_feed(discovery_id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (discovery_id, user_id)
);

alter table public.bf_daily_fusion_reactions enable row level security;
revoke all on public.bf_daily_fusion_reactions from public, anon, authenticated;
grant all on public.bf_daily_fusion_reactions to service_role;

create or replace function public.bf_daily_fusion_discoveries() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp set timezone='America/New_York' as $$
declare uid uuid:=auth.uid();day_start timestamptz;
begin
 if uid is null then raise exception 'Sign in to view daily fusion discoveries' using errcode='42501';end if;
 day_start:=(date_trunc('day',statement_timestamp() at time zone 'America/New_York') at time zone 'America/New_York');
 return coalesce((
  select jsonb_agg(jsonb_build_object(
   'id',f.discovery_id,
   'name',coalesce(s.name,f.name),
   'element',f.element,
   'secondary_element',f.secondary_element,
   'power',f.power,
   'rarity',f.rarity,
   'founder_username',f.founder_username,
   'discovered_at',f.discovered_at,
   'shared_image_path',s.image_path,
   'heart_count',(select count(*)::integer from public.bf_daily_fusion_reactions r where r.discovery_id=f.discovery_id),
   'hearted_by_me',exists(select 1 from public.bf_daily_fusion_reactions r where r.discovery_id=f.discovery_id and r.user_id=uid)
  ) order by f.discovered_at desc)
  from public.bf_daily_fusion_feed f
  join public.bf_discoveries d on d.id=f.discovery_id
  left join public.bf_shared_defaults s on s.identity=d.identity
  where f.discovered_at>=day_start and f.discovered_at<day_start+interval '1 day'
   and not public.bf_catalog_retired(d.identity)
 ),'[]'::jsonb);
end $$;

create function public.bf_daily_fusion_react(p_discovery_id uuid,p_active boolean) returns jsonb
language plpgsql security definer set search_path=public,pg_temp set timezone='America/New_York' as $$
declare
 uid uuid:=auth.uid();
 day_start timestamptz;
 heart_count integer;
 hearted boolean;
 changed integer;
begin
 if uid is null then raise exception 'Sign in to react to a fusion' using errcode='42501';end if;
 if p_discovery_id is null or p_active is null then raise exception 'Choose a fusion and reaction state';end if;
 day_start:=(date_trunc('day',statement_timestamp() at time zone 'America/New_York') at time zone 'America/New_York');

 perform 1
 from public.bf_daily_fusion_feed f
 join public.bf_discoveries d on d.id=f.discovery_id
 where f.discovery_id=p_discovery_id
  and f.discovered_at>=day_start and f.discovered_at<day_start+interval '1 day'
  and not public.bf_catalog_retired(d.identity)
 for update of f;
 if not found then raise exception 'This fusion is no longer available to react to';end if;

 if p_active then
  insert into public.bf_daily_fusion_reactions(discovery_id,user_id)
  values(p_discovery_id,uid) on conflict(discovery_id,user_id) do nothing;
 else
  delete from public.bf_daily_fusion_reactions
  where discovery_id=p_discovery_id and user_id=uid;
 end if;
 get diagnostics changed=row_count;
 if changed>0 then
  update public.bf_daily_fusion_feed
  set reaction_revision=reaction_revision+1
  where discovery_id=p_discovery_id;
 end if;

 select count(*)::integer,coalesce(bool_or(r.user_id=uid),false)
 into heart_count,hearted
 from public.bf_daily_fusion_reactions r
 where r.discovery_id=p_discovery_id;
 return jsonb_build_object('heart_count',heart_count,'hearted_by_me',hearted);
end $$;

revoke all on function public.bf_daily_fusion_react(uuid,boolean) from public,anon;
grant execute on function public.bf_daily_fusion_react(uuid,boolean) to authenticated;
revoke all on function public.bf_daily_fusion_discoveries() from public,anon;
grant execute on function public.bf_daily_fusion_discoveries() to authenticated;

notify pgrst,'reload schema';
commit;
