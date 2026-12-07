begin;

create table public.bf_trophy_wars_realm_music (
  realm text primary key check (realm in ('forest','desert','ice','sky','sea','island','earth')),
  name text not null check (length(trim(name)) between 1 and 80),
  path text not null,
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default clock_timestamp()
);
create index bf_trophy_wars_realm_music_path_idx on public.bf_trophy_wars_realm_music(path);
alter table public.bf_trophy_wars_realm_music enable row level security;
revoke all on public.bf_trophy_wars_realm_music from public,anon,authenticated;

create function public.bf_trophy_wars_music_get(p_realm text)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to listen to Trophy Wars music'; end if;
  if p_realm is null or p_realm not in ('forest','desert','ice','sky','sea','island','earth') then
    raise exception 'Unknown Trophy Wars realm';
  end if;
  select jsonb_build_object('realm',realm,'name',name,'path',path,'updated_at',updated_at)
    into result from public.bf_trophy_wars_realm_music where realm=p_realm;
  return result;
end
$$;

create function public.bf_admin_trophy_wars_music_list()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
  if not public.bf_is_admin() then raise exception 'Admin access required'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'realm',realm,'name',name,'path',path,'updated_at',updated_at)
    order by case realm
      when 'forest' then 1 when 'desert' then 2 when 'ice' then 3
      when 'sky' then 4 when 'sea' then 5 when 'island' then 6 else 7 end),'[]'::jsonb)
    into result from public.bf_trophy_wars_realm_music;
  return result;
end
$$;

create function public.bf_admin_trophy_wars_music_set(p_realm text,p_path text,p_name text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare clean_name text:=trim(coalesce(p_name,''));
begin
  if not public.bf_is_admin() then raise exception 'Admin access required'; end if;
  if p_realm is null or p_realm not in ('forest','desert','ice','sky','sea','island','earth') then
    raise exception 'Unknown Trophy Wars realm';
  end if;
  if p_path is null then
    delete from public.bf_trophy_wars_realm_music where realm=p_realm;
    return;
  end if;
  if p_path !~ '\.mp3$' or length(clean_name) not between 1 and 80 then
    raise exception 'Choose a valid MP3 and name';
  end if;
  if not exists(select 1 from storage.objects where bucket_id='arena-music' and name=p_path
    and metadata->>'mimetype'='audio/mpeg') then
    raise exception 'Upload or select an available MP3 first';
  end if;
  insert into public.bf_trophy_wars_realm_music(realm,name,path,updated_by)
    values(p_realm,clean_name,p_path,auth.uid())
    on conflict(realm) do update set name=excluded.name,path=excluded.path,
      updated_by=excluded.updated_by,updated_at=clock_timestamp();
end
$$;

create function public.bf_trophy_wars_music_path_allowed(p_path text)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select auth.uid() is not null and exists(
    select 1 from public.bf_trophy_wars_realm_music where path=p_path
  )
$$;

revoke all on function public.bf_trophy_wars_music_get(text),
  public.bf_admin_trophy_wars_music_list(),
  public.bf_admin_trophy_wars_music_set(text,text,text),
  public.bf_trophy_wars_music_path_allowed(text) from public,anon,authenticated;
grant execute on function public.bf_trophy_wars_music_get(text),
  public.bf_admin_trophy_wars_music_list(),
  public.bf_admin_trophy_wars_music_set(text,text,text),
  public.bf_trophy_wars_music_path_allowed(text) to authenticated;

drop policy if exists trophy_wars_realm_music_active_read on storage.objects;
create policy trophy_wars_realm_music_active_read on storage.objects
  for select to authenticated
  using (bucket_id='arena-music' and public.bf_trophy_wars_music_path_allowed(name));

notify pgrst,'reload schema';
commit;
