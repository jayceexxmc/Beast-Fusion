begin;
set local lock_timeout='5s';

-- Music is presentation metadata, not a change to active raid/reward snapshots.
create table public.bf_raid_boss_music (
  id uuid primary key default gen_random_uuid(),
  room_template_id uuid unique references public.bf_room_raid_catalog(id) on delete cascade,
  raid_event_id uuid unique references public.bf_raid_events(id) on delete cascade,
  name text not null check(length(name) between 1 and 80),
  path text not null,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default clock_timestamp(),
  check(num_nonnulls(room_template_id,raid_event_id)=1)
);
alter table public.bf_raid_boss_music enable row level security;
revoke all on public.bf_raid_boss_music from public,anon,authenticated;

create function public.bf_raid_boss_music_access(p_kind text,p_id uuid) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select auth.uid() is not null and case
    when p_kind='weekly' then exists(select 1 from public.bf_raid_events
      where id=p_id and (public.bf_is_admin() or status in('published','settled')))
    when p_kind='room' then exists(select 1 from public.bf_room_raid_catalog t where t.id=p_id
      and (public.bf_is_admin() or t.available or exists(
        select 1 from public.bf_room_raids r where r.template_id=t.id and (
          r.visibility='public' or exists(select 1 from public.bf_room_raid_members m
            where m.room_id=r.id and m.user_id=auth.uid())))))
    else false end;
$$;
create function public.bf_raid_boss_music_get(p_kind text,p_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
  if not public.bf_raid_boss_music_access(p_kind,p_id) then raise exception 'Raid soundtrack access unavailable';end if;
  select jsonb_build_object('name',name,'path',path,'custom',true) into result
    from public.bf_raid_boss_music where
    (p_kind='room' and room_template_id=p_id) or (p_kind='weekly' and raid_event_id=p_id);
  return coalesce(result,public.bf_raid_music_get()||jsonb_build_object('custom',false));
end $$;
create function public.bf_admin_raid_boss_music(p_kind text,p_id uuid,p_path text,p_name text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or not public.bf_is_admin() then raise exception 'Admin access required';end if;
  if not public.bf_raid_boss_music_access(p_kind,p_id) then raise exception 'Choose an existing raid boss';end if;
  if p_path is null then
    delete from public.bf_raid_boss_music where
      (p_kind='room' and room_template_id=p_id) or (p_kind='weekly' and raid_event_id=p_id);
    return;
  end if;
  if not starts_with(p_path,auth.uid()::text||'/') or p_path !~ '\.mp3$'
    or coalesce(length(trim(p_name)),0) not between 1 and 80 then
    raise exception 'Choose a valid MP3 upload and name';
  end if;
  if not exists(select 1 from storage.objects where bucket_id='arena-music' and name=p_path
    and metadata->>'mimetype'='audio/mpeg'
    and (metadata->>'size')::bigint between 1 and 20971520) then
    raise exception 'Upload an MP3 of up to 20 MB before activating it';
  end if;
  if p_kind='room' then
    insert into public.bf_raid_boss_music(room_template_id,name,path,updated_by)
      values(p_id,trim(p_name),p_path,auth.uid())
      on conflict(room_template_id) do update set name=excluded.name,path=excluded.path,
        updated_by=excluded.updated_by,updated_at=clock_timestamp();
  else
    insert into public.bf_raid_boss_music(raid_event_id,name,path,updated_by)
      values(p_id,trim(p_name),p_path,auth.uid())
      on conflict(raid_event_id) do update set name=excluded.name,path=excluded.path,
        updated_by=excluded.updated_by,updated_at=clock_timestamp();
  end if;
end $$;
create function public.bf_raid_boss_music_path_allowed(p_path text) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select exists(select 1 from public.bf_raid_boss_music m where m.path=p_path
    and public.bf_raid_boss_music_access(
      case when m.room_template_id is not null then 'room' else 'weekly' end,
      coalesce(m.room_template_id,m.raid_event_id)));
$$;
revoke all on function public.bf_raid_boss_music_access(text,uuid),
  public.bf_raid_boss_music_get(text,uuid),public.bf_admin_raid_boss_music(text,uuid,text,text),
  public.bf_raid_boss_music_path_allowed(text) from public,anon,authenticated;
grant execute on function public.bf_raid_boss_music_get(text,uuid),
  public.bf_admin_raid_boss_music(text,uuid,text,text),public.bf_raid_boss_music_path_allowed(text) to authenticated;
create policy raid_boss_music_active_read on storage.objects for select to authenticated
  using(bucket_id='arena-music' and public.bf_raid_boss_music_path_allowed(name));
notify pgrst,'reload schema';
commit;
