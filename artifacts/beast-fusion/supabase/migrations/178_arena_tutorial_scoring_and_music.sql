begin;

-- Keep the existing element weighting and final-turn multiplier in bf_score_turn.
-- Casual used to return before adding the Mythic bonus.
do $migration$
declare definition text; old_text text; new_text text;
begin
  definition := pg_get_functiondef('public.bf_casual_score(jsonb,jsonb)'::regprocedure);
  old_text := 'case when (c->>''power'')::integer=best then 1 else 0 end;';
  new_text := 'case when (c->>''power'')::integer=best then 1 else 0 end+' ||
    chr(10) || '      case when lower(c->>''rarity'') in (''mythical'',''mythic'') then 1 else 0 end;';
  if position(old_text in definition)=0 then raise exception 'Inspect the current casual scoring definition before applying'; end if;
  execute replace(definition,old_text,new_text);

  definition := pg_get_functiondef('public.bf_resolve(uuid)'::regprocedure);
  old_text := 'reveal_until=clock_timestamp()+interval ''2 seconds''';
  if position(old_text in definition)=0 then raise exception 'Inspect the current online reveal duration before applying'; end if;
  execute replace(definition,old_text,'reveal_until=clock_timestamp()+interval ''6.5 seconds''');

  -- Only unclaimed results use this change. Existing rewarded matches stay immutable.
  definition := pg_get_functiondef('public.finish_match(uuid)'::regprocedure);
  old_text := 'v_draw := v_scores[1] = v_top and (select count(*) from unnest(v_scores) s where s = v_top) > 1;' ||
    chr(10) || '    v_won := v_scores[1] = v_top and not v_draw;';
  new_text := 'v_draw := false;' || chr(10) ||
    '    v_won := (select count(*) from unnest(v_scores) s where s > v_scores[1]) < 2;';
  if position(old_text in definition)=0 then raise exception 'Inspect the current solo placement rules before applying'; end if;
  execute replace(definition,old_text,new_text);

  definition := pg_get_functiondef('public.bf_reward(uuid)'::regprocedure);
  old_text := 'select array_agg(i-1 order by i) into v_winners from generate_subscripts(m.scores,1) i where m.scores[i]=top;';
  new_text := 'select array_agg(i-1 order by i) into v_winners from generate_subscripts(m.scores,1) i' ||
    chr(10) || '      where case when r.mode=''battle-royale'' then' ||
    chr(10) || '        (select count(*) from unnest(m.scores) other_score where other_score > m.scores[i]) < 2' ||
    chr(10) || '      else m.scores[i]=top end;';
  if position(old_text in definition)=0 then raise exception 'Inspect the current online placement rules before applying'; end if;
  definition := replace(definition,old_text,new_text);
  old_text := 'v_outcome:=case when s.seat=any(v_winners) then';
  new_text := 'v_outcome:=case when r.mode=''battle-royale'' then case when s.seat=any(v_winners) then ''win'' else ''loss'' end' ||
    chr(10) || '      when s.seat=any(v_winners) then';
  if position(old_text in definition)=0 then raise exception 'Inspect the current online reward outcomes before applying'; end if;
  execute replace(definition,old_text,new_text);
end
$migration$;

-- Audio stays in the project's existing Supabase object storage, not in SQL.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('arena-music','arena-music',false,20971520,array['audio/mpeg'])
on conflict (id) do update set file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

create table public.bf_arena_music_config (
  singleton boolean primary key default true check (singleton),
  name text not null check (length(name) between 1 and 80),
  path text not null,
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.bf_arena_music_config enable row level security;
revoke all on public.bf_arena_music_config from public,anon,authenticated;

create function public.bf_arena_music_get() returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object('name',name,'path',path) from public.bf_arena_music_config where singleton;
$$;
create function public.bf_admin_arena_music(p_path text,p_name text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if not public.bf_is_admin() then raise exception 'Admin access required'; end if;
  if p_path is null then
    delete from public.bf_arena_music_config;
    return;
  end if;
  if not starts_with(p_path,auth.uid()::text||'/') or p_path !~ '\.mp3$'
    or coalesce(length(trim(p_name)),0) not between 1 and 80 then
    raise exception 'Choose a valid MP3 upload and name';
  end if;
  if not exists(select 1 from storage.objects where bucket_id='arena-music' and name=p_path
    and metadata->>'mimetype'='audio/mpeg') then raise exception 'Upload the MP3 before activating it'; end if;
  insert into public.bf_arena_music_config(singleton,name,path,updated_by)
  values(true,trim(p_name),p_path,auth.uid())
  on conflict(singleton) do update set name=excluded.name,path=excluded.path,updated_by=excluded.updated_by,updated_at=clock_timestamp();
end $$;
revoke all on function public.bf_arena_music_get(), public.bf_admin_arena_music(text,text) from public,anon,authenticated;
grant execute on function public.bf_arena_music_get(), public.bf_admin_arena_music(text,text) to authenticated;

create policy arena_music_admin_upload on storage.objects for insert to authenticated
with check(bucket_id='arena-music' and public.bf_is_admin() and (storage.foldername(name))[1]=auth.uid()::text);
create policy arena_music_active_read on storage.objects for select to authenticated
using(bucket_id='arena-music' and (public.bf_is_admin() or name=(public.bf_arena_music_get()->>'path')));

notify pgrst,'reload schema';
commit;
