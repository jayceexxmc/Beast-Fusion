begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $migration$
declare
  bestiary_id constant uuid := '86700000-0000-4000-8000-000000000002';
  bestiary_part_two_id constant uuid := '86700000-0000-4000-8000-000000000010';
  rogue_run_id constant uuid := '22b4e763-6fac-4eb1-8a80-8a6c66db879d';
  rogue_run_part_two_id constant uuid := '86700000-0000-4000-8000-000000000011';
  bestiary_media jsonb;
  bestiary_second_media jsonb;
  bestiary_active boolean;
  bestiary_second_active boolean;
  rogue_media jsonb;
  rogue_second_media jsonb;
  rogue_active boolean;
  rogue_second_active boolean;
begin
  select media, active
    into bestiary_media, bestiary_active
  from public.bf_login_feature_slides
  where id = bestiary_id;
  if not found then
    raise exception 'The active Bestiary login feature could not be found.';
  end if;

  if jsonb_typeof(bestiary_media) = 'array' and jsonb_array_length(bestiary_media) = 4 then
    if bestiary_media->0->>'path' <> 'builtin:card-collection-video'
       or bestiary_media->1->>'path' <> 'a9442739-cddd-4ea6-8d47-9ca93a1e5f11/729db046-7a39-4541-b266-1063267a11e8.webp'
       or bestiary_media->2->>'path' <> 'a9442739-cddd-4ea6-8d47-9ca93a1e5f11/5d8a0015-cc64-43d4-bf14-a6e4808effa0.webp'
       or bestiary_media->3->>'path' <> 'a9442739-cddd-4ea6-8d47-9ca93a1e5f11/4e2a2602-8c0d-4fcc-ba05-31cee9afdf91.webp' then
      raise exception 'The Bestiary feature images changed; refusing to split an unexpected media order.';
    end if;
    if exists (select 1 from public.bf_login_feature_slides where id = bestiary_part_two_id) then
      raise exception 'The new Bestiary feature already exists; refusing to overwrite it.';
    end if;

    bestiary_second_media := jsonb_build_array(bestiary_media->2, bestiary_media->3);
    update public.bf_login_feature_slides
    set eyebrow = 'Bestiary · Collection',
        title = 'Explore the Bestiary',
        description = 'Browse animals and their cards by artwork, rarity, and collection status.',
        media = jsonb_build_array(bestiary_media->0, bestiary_media->1),
        sort_order = 20,
        updated_at = now()
    where id = bestiary_id;

    insert into public.bf_login_feature_slides (
      id, eyebrow, title, description, media, sort_order, active
    ) values (
      bestiary_part_two_id,
      'Bestiary · Discoveries',
      'Find your next collection goal',
      'Discover variants and rare alternate finishes as your collection grows.',
      bestiary_second_media,
      25,
      bestiary_active
    );
  elsif jsonb_typeof(bestiary_media) = 'array'
        and jsonb_array_length(bestiary_media) = 2
        and bestiary_media->0->>'path' = 'builtin:card-collection-video'
        and bestiary_media->1->>'path' = 'a9442739-cddd-4ea6-8d47-9ca93a1e5f11/729db046-7a39-4541-b266-1063267a11e8.webp' then
    select media, active
      into bestiary_second_media, bestiary_second_active
    from public.bf_login_feature_slides
    where id = bestiary_part_two_id
      and eyebrow = 'Bestiary · Discoveries'
      and title = 'Find your next collection goal'
      and sort_order = 25;
    if not found
       or jsonb_typeof(bestiary_second_media) <> 'array'
       or jsonb_array_length(bestiary_second_media) <> 2
       or bestiary_second_media->0->>'path' <> 'a9442739-cddd-4ea6-8d47-9ca93a1e5f11/5d8a0015-cc64-43d4-bf14-a6e4808effa0.webp'
       or bestiary_second_media->1->>'path' <> 'a9442739-cddd-4ea6-8d47-9ca93a1e5f11/4e2a2602-8c0d-4fcc-ba05-31cee9afdf91.webp'
       or bestiary_second_active is distinct from bestiary_active then
      raise exception 'The split Bestiary feature does not match the expected media.';
    end if;
  else
    raise exception 'The Bestiary feature is not in the expected pre-split state.';
  end if;

  select media, active
    into rogue_media, rogue_active
  from public.bf_login_feature_slides
  where id = rogue_run_id;
  if not found then
    raise exception 'The active Rogue Run login feature could not be found.';
  end if;

  if jsonb_typeof(rogue_media) = 'array' and jsonb_array_length(rogue_media) = 4 then
    if rogue_media->0->>'path' <> 'a9442739-cddd-4ea6-8d47-9ca93a1e5f11/144bfef5-3aff-45a6-959e-18f1bf2d1670.webp'
       or rogue_media->1->>'path' <> 'a9442739-cddd-4ea6-8d47-9ca93a1e5f11/1adf2b29-ff46-4558-83c4-fb98cfc01b6d.webp'
       or rogue_media->2->>'path' <> 'a9442739-cddd-4ea6-8d47-9ca93a1e5f11/4db56306-c8f6-4c99-8e41-6827f16dd431.webp'
       or rogue_media->3->>'path' <> 'a9442739-cddd-4ea6-8d47-9ca93a1e5f11/7026a33f-3bfb-43ba-a6ca-ab01a6d8cead.mp4' then
      raise exception 'The Rogue Run feature media changed; refusing to split an unexpected media order.';
    end if;
    if exists (select 1 from public.bf_login_feature_slides where id = rogue_run_part_two_id) then
      raise exception 'The new Rogue Run feature already exists; refusing to overwrite it.';
    end if;

    rogue_second_media := jsonb_build_array(rogue_media->2, rogue_media->3);
    update public.bf_login_feature_slides
    set eyebrow = 'Rogue Run · Build',
        title = 'Build your Rogue Run',
        description = 'Draft a run-only deck, upgrade its cards, and shop for packs as you climb.',
        media = jsonb_build_array(rogue_media->0, rogue_media->1),
        sort_order = 150,
        updated_at = now()
    where id = rogue_run_id;

    insert into public.bf_login_feature_slides (
      id, eyebrow, title, description, media, sort_order, active
    ) values (
      rogue_run_part_two_id,
      'Rogue Run · Climb',
      'Climb floors and claim rewards',
      'Battle Bosses, collect rare rewards, and push your run higher on the leaderboard.',
      rogue_second_media,
      155,
      rogue_active
    );
  elsif jsonb_typeof(rogue_media) = 'array'
        and jsonb_array_length(rogue_media) = 2
        and rogue_media->0->>'path' = 'a9442739-cddd-4ea6-8d47-9ca93a1e5f11/144bfef5-3aff-45a6-959e-18f1bf2d1670.webp'
        and rogue_media->1->>'path' = 'a9442739-cddd-4ea6-8d47-9ca93a1e5f11/1adf2b29-ff46-4558-83c4-fb98cfc01b6d.webp' then
    select media, active
      into rogue_second_media, rogue_second_active
    from public.bf_login_feature_slides
    where id = rogue_run_part_two_id
      and eyebrow = 'Rogue Run · Climb'
      and title = 'Climb floors and claim rewards'
      and sort_order = 155;
    if not found
       or jsonb_typeof(rogue_second_media) <> 'array'
       or jsonb_array_length(rogue_second_media) <> 2
       or rogue_second_media->0->>'path' <> 'a9442739-cddd-4ea6-8d47-9ca93a1e5f11/4db56306-c8f6-4c99-8e41-6827f16dd431.webp'
       or rogue_second_media->1->>'path' <> 'a9442739-cddd-4ea6-8d47-9ca93a1e5f11/7026a33f-3bfb-43ba-a6ca-ab01a6d8cead.mp4'
       or rogue_second_active is distinct from rogue_active then
      raise exception 'The split Rogue Run feature does not match the expected media.';
    end if;
  else
    raise exception 'The Rogue Run feature is not in the expected pre-split state.';
  end if;
end
$migration$;

commit;
