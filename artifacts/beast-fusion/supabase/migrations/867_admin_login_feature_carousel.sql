begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create table public.bf_login_feature_slides (
  id uuid primary key default gen_random_uuid(),
  eyebrow text not null default '',
  title text not null,
  description text not null,
  media jsonb not null,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bf_login_feature_title_length check (char_length(title) between 1 and 100),
  constraint bf_login_feature_eyebrow_length check (char_length(eyebrow) <= 50),
  constraint bf_login_feature_description_length check (char_length(description) between 1 and 500),
  constraint bf_login_feature_media_array check (
    jsonb_typeof(media) = 'array' and jsonb_array_length(media) between 1 and 5
  )
);

create index bf_login_feature_slides_order
  on public.bf_login_feature_slides(active, sort_order, created_at, id);
alter table public.bf_login_feature_slides enable row level security;

create policy bf_login_feature_slides_public_read
  on public.bf_login_feature_slides for select to anon, authenticated
  using (active or public.bf_is_admin());

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'login-features', 'login-features', true, 20971520,
  array['image/png', 'image/jpeg', 'image/webp', 'video/mp4']
)
on conflict (id) do update
set public = true,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy bf_login_feature_media_public_read
  on storage.objects for select to public
  using (bucket_id = 'login-features');
create policy bf_login_feature_media_admin_insert
  on storage.objects for insert to authenticated
  with check (bucket_id = 'login-features' and public.bf_is_admin());
create policy bf_login_feature_media_admin_update
  on storage.objects for update to authenticated
  using (bucket_id = 'login-features' and public.bf_is_admin())
  with check (bucket_id = 'login-features' and public.bf_is_admin());
create policy bf_login_feature_media_admin_delete
  on storage.objects for delete to authenticated
  using (bucket_id = 'login-features' and public.bf_is_admin());

create function public.bf_login_feature_public_list()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', slide.id,
    'eyebrow', slide.eyebrow,
    'title', slide.title,
    'description', slide.description,
    'media', slide.media,
    'sort_order', slide.sort_order,
    'active', slide.active
  ) order by slide.sort_order, slide.created_at, slide.id), '[]'::jsonb)
  from public.bf_login_feature_slides slide
  where slide.active
$$;

create function public.bf_admin_login_feature_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.bf_is_admin() then
    raise exception using message = 'Administrator access required';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', slide.id,
      'eyebrow', slide.eyebrow,
      'title', slide.title,
      'description', slide.description,
      'media', slide.media,
      'sort_order', slide.sort_order,
      'active', slide.active
    ) order by slide.sort_order, slide.created_at, slide.id)
    from public.bf_login_feature_slides slide
  ), '[]'::jsonb);
end
$$;

create function public.bf_admin_login_feature_save(p_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  feature_id uuid;
  feature_title text;
  feature_eyebrow text;
  feature_description text;
  feature_media jsonb;
  feature_sort_order integer;
  feature_active boolean;
  item jsonb;
  item_kind text;
  item_path text;
  item_mime text;
  poster_path text;
begin
  if actor is null or not public.bf_is_admin() then
    raise exception using message = 'Administrator access required';
  end if;
  if jsonb_typeof(p_payload) <> 'object' then
    raise exception using message = 'Feature details are invalid';
  end if;

  feature_title := nullif(btrim(p_payload->>'title'), '');
  feature_eyebrow := coalesce(btrim(p_payload->>'eyebrow'), '');
  feature_description := nullif(btrim(p_payload->>'description'), '');
  feature_media := p_payload->'media';
  feature_active := coalesce((p_payload->>'active')::boolean, true);
  if feature_title is null or char_length(feature_title) > 100 then
    raise exception using message = 'Enter a feature title of 1 to 100 characters';
  end if;
  if char_length(feature_eyebrow) > 50 then
    raise exception using message = 'The feature label must be 50 characters or fewer';
  end if;
  if feature_description is null or char_length(feature_description) > 500 then
    raise exception using message = 'Enter a feature description of 1 to 500 characters';
  end if;
  if jsonb_typeof(feature_media) <> 'array'
     or jsonb_array_length(feature_media) < 1
     or jsonb_array_length(feature_media) > 5 then
    raise exception using message = 'Add between 1 and 5 images or recordings';
  end if;

  for item in select value from jsonb_array_elements(feature_media)
  loop
    if jsonb_typeof(item) <> 'object' then
      raise exception using message = 'Feature media details are invalid';
    end if;
    item_kind := item->>'kind';
    item_path := item->>'path';
    if item_kind is null or item_kind not in ('image', 'video') or item_path is null or char_length(item_path) > 500 then
      raise exception using message = 'Feature media type or path is invalid';
    end if;
    if char_length(coalesce(item->>'alt', '')) > 160 then
      raise exception using message = 'Image descriptions must be 160 characters or fewer';
    end if;
    if item_path like 'builtin:%' then
      if item_path not in (
        'builtin:care-den-training',
        'builtin:care-den-decathlon',
        'builtin:card-collection-video',
        'builtin:card-collection-poster',
        'builtin:auth-customize-wave-border',
        'builtin:auth-customize-preview',
        'builtin:auth-customize-finish',
        'builtin:fusion-possibilities',
        'builtin:battle-simple',
        'builtin:battle-complex',
        'builtin:minigame-blackjack',
        'builtin:minigame-peggle',
        'builtin:packs-shop',
        'builtin:packs-reveal',
        'builtin:trophy-collection',
        'builtin:trophy-machine',
        'builtin:bible-reading'
      ) then
        raise exception using message = 'This built-in feature image is not available';
      end if;
      if (item_kind = 'video' and item_path <> 'builtin:card-collection-video')
         or (item_kind = 'image' and item_path = 'builtin:card-collection-video') then
        raise exception using message = 'The built-in media type does not match its file';
      end if;
    else
      select object.metadata->>'mimetype'
        into item_mime
      from storage.objects object
      where object.bucket_id = 'login-features' and object.name = item_path;
      if not found then
        raise exception using message = 'The uploaded feature media could not be found';
      end if;
      if item_kind = 'image' and item_mime not in ('image/png', 'image/jpeg', 'image/webp') then
        raise exception using message = 'Image slides require PNG, JPEG, or WebP media';
      end if;
      if item_kind = 'video' and item_mime <> 'video/mp4' then
        raise exception using message = 'Recording slides require MP4 video';
      end if;
    end if;

    poster_path := item->>'poster_path';
    if poster_path is not null and poster_path <> '' then
      if poster_path not like 'builtin:%' then
        if not exists (
          select 1 from storage.objects poster
          where poster.bucket_id = 'login-features'
            and poster.name = poster_path
            and poster.metadata->>'mimetype' in ('image/png', 'image/jpeg', 'image/webp')
        ) then
          raise exception using message = 'The recording cover image could not be found';
        end if;
      end if;
    end if;
  end loop;

  feature_id := coalesce(p_id, gen_random_uuid());
  feature_sort_order := coalesce(
    nullif(p_payload->>'sort_order', '')::integer,
    (select coalesce(max(sort_order), 0) + 10 from public.bf_login_feature_slides)
  );
  insert into public.bf_login_feature_slides(
    id, eyebrow, title, description, media, sort_order, active, updated_at
  )
  values (
    feature_id, feature_eyebrow, feature_title, feature_description,
    feature_media, feature_sort_order, feature_active, now()
  )
  on conflict (id) do update set
    eyebrow = excluded.eyebrow,
    title = excluded.title,
    description = excluded.description,
    media = excluded.media,
    sort_order = excluded.sort_order,
    active = excluded.active,
    updated_at = now();

  return jsonb_build_object(
    'id', feature_id,
    'eyebrow', feature_eyebrow,
    'title', feature_title,
    'description', feature_description,
    'media', feature_media,
    'sort_order', feature_sort_order,
    'active', feature_active
  );
end
$$;

create function public.bf_admin_login_feature_reorder(p_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  expected_count integer;
begin
  if auth.uid() is null or not public.bf_is_admin() then
    raise exception using message = 'Administrator access required';
  end if;
  select count(*) into expected_count from public.bf_login_feature_slides;
  if coalesce(cardinality(p_ids), 0) <> expected_count
     or coalesce((select count(distinct supplied.id) from unnest(p_ids) as supplied(id)), 0) <> expected_count
     or exists (
       select 1 from unnest(p_ids) as supplied(id)
       where not exists (
         select 1 from public.bf_login_feature_slides slide where slide.id = supplied.id
       )
     ) then
    raise exception using message = 'Refresh the feature list before changing its order';
  end if;
  update public.bf_login_feature_slides slide
  set sort_order = ordered.position * 10,
      updated_at = now()
  from unnest(p_ids) with ordinality as ordered(id, position)
  where slide.id = ordered.id;
  return jsonb_build_object('ok', true);
end
$$;

insert into public.bf_login_feature_slides(id, eyebrow, title, description, media, sort_order)
values
  (
    '86700000-0000-4000-8000-000000000001', 'Care Den',
    'Raise, train, and compete with your pets',
    'Care for companions, prepare them for Decathlon events, and earn rewards together.',
    jsonb_build_array(
      jsonb_build_object('kind', 'image', 'path', 'builtin:care-den-training', 'alt', 'Care Den showing a pet and the Train activity'),
      jsonb_build_object('kind', 'image', 'path', 'builtin:care-den-decathlon', 'alt', 'Care Den Decathlon island with sports events')
    ), 10
  ),
  (
    '86700000-0000-4000-8000-000000000002', 'Bestiary',
    'Collect thousands of cards',
    'Discover animals, variants, and rare alternate finishes as your collection grows.',
    jsonb_build_array(jsonb_build_object(
      'kind', 'video', 'path', 'builtin:card-collection-video',
      'poster_path', 'builtin:card-collection-poster',
      'alt', 'Cropped screen recording of the animal card collection'
    )), 20
  ),
  (
    '86700000-0000-4000-8000-000000000003', 'Card customization',
    'Make every card your own',
    'Equip borders, stickers, and finishes to give your collection a personal style.',
    jsonb_build_array(
      jsonb_build_object('kind', 'image', 'path', 'builtin:auth-customize-wave-border', 'alt', 'Card customized with a wave-pattern border and moon sticker'),
      jsonb_build_object('kind', 'image', 'path', 'builtin:auth-customize-preview', 'alt', 'Customized card shown in the card preview'),
      jsonb_build_object('kind', 'image', 'path', 'builtin:auth-customize-finish', 'alt', 'Card customized with a silver border, rainbow footer, and clover sticker')
    ), 30
  ),
  (
    '86700000-0000-4000-8000-000000000004', 'Fusion Lab',
    'Hundreds of thousands of possibilities',
    'Fuse cards to discover new creatures from countless combinations.',
    jsonb_build_array(jsonb_build_object('kind', 'image', 'path', 'builtin:fusion-possibilities', 'alt', 'A newly created fusion card revealed in the Fusion Lab')), 40
  ),
  (
    '86700000-0000-4000-8000-000000000005', 'Card Battles',
    'Battle in Simple or Complex Mode',
    'Choose quick card-reveal matches in Simple Mode or strategic lane battles in Complex Mode.',
    jsonb_build_array(
      jsonb_build_object('kind', 'image', 'path', 'builtin:battle-simple', 'alt', 'Simple Mode showing a revealed head-to-head card match'),
      jsonb_build_object('kind', 'image', 'path', 'builtin:battle-complex', 'alt', 'Complex Mode showing a strategic multi-lane card battle')
    ), 50
  ),
  (
    '86700000-0000-4000-8000-000000000006', 'Minigames',
    'Play Blackjack, Beast Peggle, and more',
    'Take on quick minigames, aim through colorful boards, and earn rewards as you play.',
    jsonb_build_array(
      jsonb_build_object('kind', 'image', 'path', 'builtin:minigame-blackjack', 'alt', 'Blackjack minigame with a player hand and dealer cards'),
      jsonb_build_object('kind', 'image', 'path', 'builtin:minigame-peggle', 'alt', 'Beast Peggle minigame board with colorful pegs')
    ), 60
  ),
  (
    '86700000-0000-4000-8000-000000000007', 'Packs',
    'Open packs. Find new favorites.',
    'Pick a pack, reveal cards, and add new discoveries to your collection.',
    jsonb_build_array(
      jsonb_build_object('kind', 'image', 'path', 'builtin:packs-shop', 'alt', 'Wild Pack selection in the shop'),
      jsonb_build_object('kind', 'image', 'path', 'builtin:packs-reveal', 'alt', 'Cards revealed from an opened pack')
    ), 70
  ),
  (
    '86700000-0000-4000-8000-000000000008', 'Trophy Machine',
    'Collect trophies and celebrate rare finds',
    'Earn memorable trophy rewards as you play and build your collection.',
    jsonb_build_array(
      jsonb_build_object('kind', 'image', 'path', 'builtin:trophy-collection', 'alt', 'Lumberjack Moose trophy revealed as a new collection reward'),
      jsonb_build_object('kind', 'image', 'path', 'builtin:trophy-machine', 'alt', 'Trophy Machine showing several available trophy prizes')
    ), 80
  ),
  (
    '86700000-0000-4000-8000-000000000009', 'Bible Hub',
    'Read the Bible and explore devotionals',
    'Read scripture, follow the verse of the day, and return to your devotional.',
    jsonb_build_array(jsonb_build_object('kind', 'image', 'path', 'builtin:bible-reading', 'alt', 'Bible Hub showing a verse of the day and reading streak')), 90
  )
on conflict (id) do nothing;

revoke all on public.bf_login_feature_slides from public, anon, authenticated;
grant select on public.bf_login_feature_slides to anon, authenticated;
revoke all on function public.bf_login_feature_public_list(),
  public.bf_admin_login_feature_list(),
  public.bf_admin_login_feature_save(uuid, jsonb),
  public.bf_admin_login_feature_reorder(uuid[])
  from public, anon, authenticated;
grant execute on function public.bf_login_feature_public_list() to anon, authenticated;
grant execute on function public.bf_admin_login_feature_list(),
  public.bf_admin_login_feature_save(uuid, jsonb),
  public.bf_admin_login_feature_reorder(uuid[])
  to authenticated;

notify pgrst, 'reload schema';
commit;
