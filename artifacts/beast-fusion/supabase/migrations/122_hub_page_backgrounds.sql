begin;

alter table public.bf_game_backgrounds
  add column is_active boolean not null default false;

alter table public.bf_game_backgrounds
  drop constraint bf_game_backgrounds_target_check;

alter table public.bf_game_backgrounds
  add constraint bf_game_backgrounds_target_check
  check (target in (
    'arena_air','arena_water','arena_earth','youknow','blackjack',
    'hub_care_den','hub_market','hub_minigames','hub_bible','hub_fusion_lab'
  ));

create unique index bf_one_active_hub_background
  on public.bf_game_backgrounds(target)
  where is_active and target in (
    'hub_care_den','hub_market','hub_minigames','hub_bible','hub_fusion_lab'
  );

create or replace function public.bf_backgrounds() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  return (
    select coalesce(
      jsonb_agg(jsonb_build_object(
        'id',id,
        'target',target,
        'name',name,
        'image_path',image_path,
        'is_active',is_active,
        'created_at',created_at,
        'updated_at',updated_at
      ) order by target,created_at,id),
      '[]'
    )
    from public.bf_game_backgrounds
  );
end $$;

create or replace function public.bf_admin_background(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  v_target text;
  v_name text;
  path text;
  bid uuid;
  req uuid;
  existing public.bf_game_backgrounds;
  is_hub boolean;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;

  if p_action in ('activate','deactivate') then
    bid:=(p_payload->>'id')::uuid;
    select target into v_target from public.bf_game_backgrounds where id=bid;
    if not found then raise exception 'Background not found'; end if;
    is_hub:=v_target in ('hub_care_den','hub_market','hub_minigames','hub_bible','hub_fusion_lab');
    if not is_hub then raise exception 'Only hub backgrounds can be activated or deactivated'; end if;
    perform pg_advisory_xact_lock(hashtextextended('bf-backgrounds:'||v_target,0));
    if p_action='activate' then
      update public.bf_game_backgrounds
        set is_active=false,updated_by=uid,updated_at=clock_timestamp()
        where target=v_target and is_active;
      update public.bf_game_backgrounds
        set is_active=true,updated_by=uid,updated_at=clock_timestamp()
        where id=bid and target=v_target;
      if not found then raise exception 'Background no longer exists'; end if;
    else
      update public.bf_game_backgrounds
        set is_active=false,updated_by=uid,updated_at=clock_timestamp()
        where id=bid and target=v_target;
      if not found then raise exception 'Background no longer exists'; end if;
    end if;
  elsif p_action='remove' then
    bid:=(p_payload->>'id')::uuid;
    select target into v_target from public.bf_game_backgrounds where id=bid;
    if not found then raise exception 'Background not found'; end if;
    if v_target in ('hub_care_den','hub_market','hub_minigames','hub_bible','hub_fusion_lab') then
      perform pg_advisory_xact_lock(hashtextextended('bf-backgrounds:'||v_target,0));
    end if;
    delete from public.bf_game_backgrounds where id=bid;
    if not found then raise exception 'Background not found'; end if;
    -- Keep image objects so already-open pages can finish using the old image.
  elsif p_action='save' then
    v_target:=p_payload->>'target';
    v_name:=trim(coalesce(p_payload->>'name',''));
    path:=p_payload->>'image_path';
    bid:=(p_payload->>'id')::uuid;
    req:=coalesce((p_payload->>'request_id')::uuid,gen_random_uuid());
    if v_target is null or v_target not in (
      'arena_air','arena_water','arena_earth','youknow','blackjack',
      'hub_care_den','hub_market','hub_minigames','hub_bible','hub_fusion_lab'
    ) or length(v_name) not between 1 and 80 then
      raise exception 'Choose a background category and a name of 1–80 characters';
    end if;
    if path is null or path!~'^backgrounds/[0-9a-f-]{36}[.](png|jpg|webp)$' or not exists(
      select 1 from storage.objects
      where bucket_id='catalog-art'
        and storage.objects.name=path
        and lower(metadata->>'mimetype') in ('image/png','image/jpeg','image/webp')
        and (metadata->>'size')::bigint between 1 and 8388608
    ) then
      raise exception 'Upload a valid background PNG, JPEG or WebP up to 8 MB first';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('bf-backgrounds:'||v_target,0));
    if bid is not null then
      select * into existing from public.bf_game_backgrounds where id=bid for update;
      if existing.id is null or existing.target<>v_target then raise exception 'Background not found in this category'; end if;
      update public.bf_game_backgrounds
        set name=v_name,image_path=path,updated_by=uid,updated_at=clock_timestamp()
        where id=bid;
    else
      -- A client-generated ID makes retries idempotent after uncertain network responses.
      select * into existing from public.bf_game_backgrounds where id=req;
      if existing.id is not null then
        if existing.target<>v_target or existing.name<>v_name or existing.image_path<>path then
          raise exception 'This request ID belongs to a different background';
        end if;
        bid:=existing.id;
      else
        if (select count(*) from public.bf_game_backgrounds b where b.target=v_target)>=50 then
          raise exception 'Use at most 50 backgrounds per category';
        end if;
        insert into public.bf_game_backgrounds(id,target,name,image_path,updated_by)
          values(req,v_target,v_name,path,uid)
          returning id into bid;
      end if;
    end if;
  else
    raise exception 'Unknown background action';
  end if;

  return jsonb_build_object('id',bid,'backgrounds',public.bf_backgrounds());
end $$;

revoke all on function public.bf_backgrounds(),public.bf_admin_background(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_backgrounds(),public.bf_admin_background(text,jsonb) to authenticated;
notify pgrst,'reload schema';

commit;
