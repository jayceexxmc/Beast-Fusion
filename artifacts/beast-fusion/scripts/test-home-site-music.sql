-- Isolated authorization and Storage policy checks. No settings or users survive.
begin;
set local lock_timeout='3s';
set local statement_timeout='20s';
do $$
declare a uuid:=gen_random_uuid();p uuid:=gen_random_uuid();
begin
  insert into auth.users(id,email) values(a,a::text||'@example.test'),(p,p::text||'@example.test');
  insert into public.bf_admin_users(user_id) values(a);
  perform set_config('qa.music_admin',a::text,true);
  perform set_config('qa.music_player',p::text,true);
  insert into storage.objects(bucket_id,name,metadata) values
    ('arena-music',a::text||'/home.mp3','{"mimetype":"audio/mpeg"}'),
    ('arena-music',a::text||'/arena.mp3','{"mimetype":"audio/mpeg"}'),
    ('arena-music',a::text||'/unused.mp3','{"mimetype":"audio/mpeg"}');
end $$;
set local role authenticated;
do $$
declare a text:=current_setting('qa.music_admin');
begin
  perform set_config('request.jwt.claim.sub',a,true);
  perform public.bf_admin_home_music(a||'/home.mp3','Home QA');
  perform public.bf_admin_arena_music(a||'/arena.mp3','Arena QA');
  if public.bf_home_music_get()->>'name'<>'Home QA' then raise exception 'Home activation failed';end if;
  begin
    perform public.bf_admin_home_music('somewhere/other.mp3','Invalid');
    raise exception 'Foreign upload was accepted';
  exception when raise_exception then
    if sqlerrm<>'Choose a valid MP3 upload and name' then raise;end if;
  end;
  begin
    perform public.bf_admin_home_music(a||'/missing.mp3','Missing');
    raise exception 'Missing upload was accepted';
  exception when raise_exception then
    if sqlerrm<>'Upload the MP3 before activating it' then raise;end if;
  end;
  perform set_config('request.jwt.claim.sub',current_setting('qa.music_player'),true);
  if public.bf_home_music_get()->>'path'<>a||'/home.mp3' then raise exception 'Player cannot load active track';end if;
  if (select count(*) from storage.objects where bucket_id='arena-music' and name in(a||'/home.mp3',a||'/arena.mp3'))<>2 then raise exception 'Active home or Arena music inaccessible';end if;
  if exists(select 1 from storage.objects where bucket_id='arena-music' and name=a||'/unused.mp3') then raise exception 'Inactive music exposed';end if;
  begin
    perform public.bf_admin_home_music(null,null);
    raise exception 'Player was allowed to change soundtrack';
  exception when raise_exception then
    if sqlerrm<>'Admin access required' then raise;end if;
  end;
  begin
    perform 1 from public.bf_home_music_config;
    raise exception 'Player accessed private configuration table';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',a,true);
  perform public.bf_admin_home_music(null,null);
  if public.bf_home_music_get() is not null then raise exception 'Built-in reset failed';end if;
  perform set_config('request.jwt.claim.sub',current_setting('qa.music_player'),true);
  if exists(select 1 from storage.objects where bucket_id='arena-music' and name=a||'/home.mp3') then raise exception 'Retired home track still readable';end if;
  if not exists(select 1 from storage.objects where bucket_id='arena-music' and name=a||'/arena.mp3') then raise exception 'Home reset broke Arena music';end if;
end $$;
set local role anon;
do $$
begin
  begin
    perform public.bf_home_music_get();
    raise exception 'Unauthenticated access was allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
select 'Home music: admin activation/reset, player read-only access, private uploads and independent Arena music passed; all fixtures rolled back.' as result;
