begin;

-- A restricted, public-safe projection for today's first fusion discoveries.
-- The source discovery table remains private behind its existing RPCs.
create table public.bf_daily_fusion_feed(
 discovery_id uuid primary key references public.bf_discoveries(id) on delete cascade,
 name text not null,
 element text not null,
 secondary_element text,
 power integer not null,
 rarity text not null,
 founder_username text not null,
 discovered_at timestamptz not null
);
create index bf_daily_fusion_feed_day_idx on public.bf_daily_fusion_feed(discovered_at desc);
alter table public.bf_daily_fusion_feed enable row level security;
revoke all on public.bf_daily_fusion_feed from public,anon,authenticated;
grant select on public.bf_daily_fusion_feed to authenticated;
create policy bf_daily_fusion_feed_today_read on public.bf_daily_fusion_feed
 for select to authenticated using (
  discovered_at >= (date_trunc('day',statement_timestamp() at time zone 'UTC') at time zone 'UTC')
  and discovered_at < ((date_trunc('day',statement_timestamp() at time zone 'UTC') at time zone 'UTC')+interval '1 day')
 );

create function public.bf_daily_fusion_feed_record() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.kind='fusion' then
  insert into public.bf_daily_fusion_feed(discovery_id,name,element,secondary_element,power,rarity,founder_username,discovered_at)
  values(new.id,new.name,new.element,new.secondary_element,new.power,new.rarity,new.founder_username,new.discovered_at)
  on conflict(discovery_id) do nothing;
 end if;
 return new;
end $$;
revoke all on function public.bf_daily_fusion_feed_record() from public,anon,authenticated;
create trigger bf_daily_fusion_feed_record
 after insert on public.bf_discoveries
 for each row execute function public.bf_daily_fusion_feed_record();

-- Make today's earlier discoveries visible as soon as the feed is installed.
insert into public.bf_daily_fusion_feed(discovery_id,name,element,secondary_element,power,rarity,founder_username,discovered_at)
select d.id,d.name,d.element,d.secondary_element,d.power,d.rarity,d.founder_username,d.discovered_at
from public.bf_discoveries d
where d.kind='fusion'
 and d.discovered_at >= (date_trunc('day',statement_timestamp() at time zone 'UTC') at time zone 'UTC')
 and d.discovered_at < ((date_trunc('day',statement_timestamp() at time zone 'UTC') at time zone 'UTC')+interval '1 day')
on conflict(discovery_id) do nothing;

create function public.bf_daily_fusion_discoveries() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();day_start timestamptz;
begin
 if uid is null then raise exception 'Sign in to view daily fusion discoveries' using errcode='42501';end if;
 day_start:=(date_trunc('day',statement_timestamp() at time zone 'UTC') at time zone 'UTC');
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
   'shared_image_path',s.image_path
  ) order by f.discovered_at desc)
  from public.bf_daily_fusion_feed f
  join public.bf_discoveries d on d.id=f.discovery_id
  left join public.bf_shared_defaults s on s.identity=d.identity
  where f.discovered_at>=day_start and f.discovered_at<day_start+interval '1 day'
   and not public.bf_catalog_retired(d.identity)
 ),'[]'::jsonb);
end $$;
revoke all on function public.bf_daily_fusion_discoveries() from public,anon;
grant execute on function public.bf_daily_fusion_discoveries() to authenticated;

do $publication$
begin
 if not exists(select 1 from pg_publication where pubname='supabase_realtime') then
  raise exception 'Supabase Realtime publication is missing';
 end if;
 if not exists(select 1 from pg_publication_tables
   where pubname='supabase_realtime' and schemaname='public' and tablename='bf_daily_fusion_feed') then
  execute 'alter publication supabase_realtime add table public.bf_daily_fusion_feed';
 end if;
end $publication$;

notify pgrst,'reload schema';
commit;
