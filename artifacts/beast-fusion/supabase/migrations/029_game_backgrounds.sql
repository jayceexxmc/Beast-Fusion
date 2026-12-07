begin;
create table public.bf_game_backgrounds(
 id uuid primary key default gen_random_uuid(),
 target text not null check(target in('arena_air','arena_water','arena_earth','youknow','blackjack')),
 name text not null check(length(name) between 1 and 80),
 image_path text not null,
 updated_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp());
create unique index bf_arena_background_slot on public.bf_game_backgrounds(target)
 where target in('arena_air','arena_water','arena_earth');
alter table public.bf_game_backgrounds enable row level security;
revoke all on public.bf_game_backgrounds from public,anon,authenticated;
grant select on public.bf_game_backgrounds to authenticated;
create policy bf_backgrounds_read on public.bf_game_backgrounds for select to authenticated using(true);

create function public.bf_backgrounds() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'target',target,'name',name,'image_path',image_path,
  'created_at',created_at,'updated_at',updated_at) order by target,created_at,id),'[]') from public.bf_game_backgrounds);
end $$;
create function public.bf_admin_background(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();v_target text;v_name text;path text;bid uuid;req uuid;existing public.bf_game_backgrounds;
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 if p_action='remove' then
  bid:=(p_payload->>'id')::uuid;
  delete from public.bf_game_backgrounds where id=bid;
  if not found then raise exception 'Background not found';end if;
  -- Keep image objects: an in-progress game may still be using the old image.
 elsif p_action='save' then
  v_target:=p_payload->>'target';v_name:=trim(coalesce(p_payload->>'name',''));path:=p_payload->>'image_path';bid:=(p_payload->>'id')::uuid;
  req:=coalesce((p_payload->>'request_id')::uuid,gen_random_uuid());
  if v_target is null or v_target not in('arena_air','arena_water','arena_earth','youknow','blackjack') or length(v_name) not between 1 and 80 then
   raise exception 'Choose a background category and a name of 1–80 characters';end if;
  if path is null or path!~'^backgrounds/[0-9a-f-]{36}[.](png|jpg|webp)$' or not exists(
   select 1 from storage.objects where bucket_id='catalog-art' and storage.objects.name=path
    and lower(metadata->>'mimetype') in('image/png','image/jpeg','image/webp')
    and (metadata->>'size')::bigint between 1 and 8388608) then
   raise exception 'Upload a valid background PNG, JPEG or WebP up to 8 MB first';end if;
  perform pg_advisory_xact_lock(hashtextextended('bf-backgrounds:'||v_target,0));
  if bid is not null then
   select * into existing from public.bf_game_backgrounds where id=bid for update;
   if existing.id is null or existing.target<>v_target then raise exception 'Background not found in this category';end if;
   update public.bf_game_backgrounds set name=v_name, image_path=path,updated_by=uid,updated_at=clock_timestamp() where id=bid;
  elsif v_target in('arena_air','arena_water','arena_earth') then
   insert into public.bf_game_backgrounds(target,name,image_path,updated_by) values(v_target,v_name,path,uid)
    on conflict(target) where target in('arena_air','arena_water','arena_earth')
    do update set name=excluded.name,image_path=excluded.image_path,updated_by=excluded.updated_by,updated_at=clock_timestamp()
    returning id into bid;
  else
   -- UI-generated IDs make retries idempotent. Random pools are bounded for
   -- predictable mobile payloads; admins can replace/remove individual images.
   select * into existing from public.bf_game_backgrounds where id=req;
   if existing.id is not null then
    if existing.target<>v_target or existing.name<>v_name or existing.image_path<>path then raise exception 'This request ID belongs to a different background';end if;
    bid:=existing.id;
   else
    if (select count(*) from public.bf_game_backgrounds b where b.target=v_target)>=50 then raise exception 'Use at most 50 backgrounds per minigame';end if;
    insert into public.bf_game_backgrounds(id,target,name,image_path,updated_by) values(req,v_target,v_name,path,uid) returning id into bid;
   end if;
  end if;
 else raise exception 'Unknown background action';end if;
 return jsonb_build_object('id',bid,'backgrounds',public.bf_backgrounds());
end $$;
revoke all on function public.bf_backgrounds(),public.bf_admin_background(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_backgrounds(),public.bf_admin_background(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
