begin;
create table if not exists public.bf_raid_music_config (
  singleton boolean primary key default true check(singleton),
  name text not null check(length(name) between 1 and 80),
  path text not null,
  -- NULL denotes the operator-provisioned initial track, not an impersonated admin.
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.bf_raid_music_config enable row level security;
revoke all on public.bf_raid_music_config from public,anon,authenticated;
create or replace function public.bf_raid_music_get() returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object('name',name,'path',path) from public.bf_raid_music_config where singleton;
$$;
create or replace function public.bf_admin_raid_music(p_path text,p_name text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or not public.bf_is_admin() then raise exception 'Admin access required';end if;
  if p_path is null then delete from public.bf_raid_music_config;return;end if;
  if not starts_with(p_path,auth.uid()::text||'/') or p_path !~ '\.mp3$'
    or coalesce(length(trim(p_name)),0) not between 1 and 80 then
    raise exception 'Choose a valid MP3 upload and name';
  end if;
  if not exists(select 1 from storage.objects where bucket_id='arena-music' and name=p_path
    and metadata->>'mimetype'='audio/mpeg') then raise exception 'Upload the MP3 before activating it';end if;
  insert into public.bf_raid_music_config(singleton,name,path,updated_by)
  values(true,trim(p_name),p_path,auth.uid())
  on conflict(singleton) do update set name=excluded.name,path=excluded.path,updated_by=excluded.updated_by,updated_at=clock_timestamp();
end $$;
revoke all on function public.bf_raid_music_get(),public.bf_admin_raid_music(text,text) from public,anon,authenticated;
grant execute on function public.bf_raid_music_get(),public.bf_admin_raid_music(text,text) to authenticated;
-- Add a separate permission; do not replace or narrow Home/Arena/admin access.
drop policy if exists raid_music_active_read on storage.objects;
create policy raid_music_active_read on storage.objects for select to authenticated
using(bucket_id='arena-music' and name=(public.bf_raid_music_get()->>'path'));
notify pgrst,'reload schema';
commit;
