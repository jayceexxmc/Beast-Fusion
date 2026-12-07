begin;

create table public.bf_arena_music_tracks (
  id uuid primary key default gen_random_uuid(),
  name text not null check(length(trim(name)) between 1 and 80),
  path text not null unique,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default clock_timestamp()
);
alter table public.bf_arena_music_tracks enable row level security;
revoke all on public.bf_arena_music_tracks from public,anon,authenticated;

insert into public.bf_arena_music_tracks(name,path,created_by)
select name,path,updated_by from public.bf_arena_music_config
on conflict(path) do nothing;

create function public.bf_arena_music_admin_list()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if not public.bf_is_admin() then raise exception 'Admin access required';end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',t.id,'name',t.name,'path',t.path,'active',coalesce(t.path=c.path,false),
   'created_at',t.created_at) order by t.created_at,t.id),'[]'::jsonb)
 into result
 from public.bf_arena_music_tracks t left join public.bf_arena_music_config c on c.singleton;
 return result;
end $$;

create function public.bf_admin_arena_music_add(p_path text,p_name text)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare track_id uuid;track_count integer;clean_name text:=trim(coalesce(p_name,''));
begin
 if not public.bf_is_admin() then raise exception 'Admin access required';end if;
 if p_path is null or not starts_with(p_path,auth.uid()::text||'/') or p_path !~ '\.mp3$'
   or length(clean_name) not between 1 and 80 then raise exception 'Choose a valid uploaded MP3 and name';end if;
 if not exists(select 1 from storage.objects where bucket_id='arena-music' and name=p_path
   and metadata->>'mimetype'='audio/mpeg') then raise exception 'Upload the MP3 before adding it';end if;
 perform pg_advisory_xact_lock(hashtextextended('bf-arena-music-library',0));
 select id into track_id from public.bf_arena_music_tracks where path=p_path for update;
 if track_id is null then
   select count(*) into track_count from public.bf_arena_music_tracks;
   if track_count>=4 then raise exception 'The Arena music library already has four tracks';end if;
   insert into public.bf_arena_music_tracks(name,path,created_by)
    values(clean_name,p_path,auth.uid()) returning id into track_id;
 else
   update public.bf_arena_music_tracks set name=clean_name where id=track_id;
 end if;
 if not exists(select 1 from public.bf_arena_music_config where singleton) then
   insert into public.bf_arena_music_config(singleton,name,path,updated_by)
    values(true,clean_name,p_path,auth.uid());
 end if;
 return track_id;
end $$;

create function public.bf_admin_arena_music_select(p_track uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare selected public.bf_arena_music_tracks;
begin
 if not public.bf_is_admin() then raise exception 'Admin access required';end if;
 select * into selected from public.bf_arena_music_tracks where id=p_track;
 if selected.id is null then raise exception 'Arena music track not found';end if;
 if not exists(select 1 from storage.objects where bucket_id='arena-music' and name=selected.path
   and metadata->>'mimetype'='audio/mpeg') then raise exception 'The uploaded MP3 is unavailable';end if;
 insert into public.bf_arena_music_config(singleton,name,path,updated_by)
  values(true,selected.name,selected.path,auth.uid())
  on conflict(singleton) do update set name=excluded.name,path=excluded.path,
   updated_by=excluded.updated_by,updated_at=clock_timestamp();
end $$;

create function public.bf_admin_arena_music_remove(p_track uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare selected public.bf_arena_music_tracks;
begin
 if not public.bf_is_admin() then raise exception 'Admin access required';end if;
 perform pg_advisory_xact_lock(hashtextextended('bf-arena-music-library',0));
 select * into selected from public.bf_arena_music_tracks where id=p_track for update;
 if selected.id is null then raise exception 'Arena music track not found';end if;
 delete from public.bf_arena_music_config where singleton and path=selected.path;
 delete from public.bf_arena_music_tracks where id=selected.id;
 -- Leave the object in Storage; removing a library entry must not risk deleting a file still in use.
end $$;

revoke all on function public.bf_arena_music_admin_list(),
 public.bf_admin_arena_music_add(text,text),public.bf_admin_arena_music_select(uuid),
 public.bf_admin_arena_music_remove(uuid) from public,anon,authenticated;
grant execute on function public.bf_arena_music_admin_list(),
 public.bf_admin_arena_music_add(text,text),public.bf_admin_arena_music_select(uuid),
 public.bf_admin_arena_music_remove(uuid) to authenticated;

notify pgrst,'reload schema';
commit;
