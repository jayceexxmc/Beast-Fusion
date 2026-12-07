\set ON_ERROR_STOP on
begin;
set local statement_timeout = '60s';

do $guard$
begin
  if current_database() <> 'beast_fusion_test' then
    raise exception 'Disposable database required';
  end if;
end
$guard$;

create or replace function public.bf_is_double_reward_weekend(
  p_at timestamptz default clock_timestamp()
)
returns boolean
language sql
stable
set search_path = pg_catalog, pg_temp
as $$ select false $$;

do $test$
declare
  owner_id uuid := gen_random_uuid();
  liker_id uuid := gen_random_uuid();
  viewer_id uuid := gen_random_uuid();
  owner_card uuid;
  shared_art_card uuid;
  liker_card uuid;
  owner_request uuid := gen_random_uuid();
  liker_request uuid := gen_random_uuid();
  owner_listing uuid;
  liker_listing uuid;
  result jsonb;
  page jsonb;
  again jsonb;
  owner_coins_before bigint;
  liker_coins_before bigint;
  owner_medals_before bigint;
  liker_medals_before bigint;
  owner_gems_before bigint;
  liker_gems_before bigint;
  rejected boolean;
  expired_listed_at timestamptz;
begin
  insert into auth.users(id, email, raw_user_meta_data) values
    (owner_id, 'showcase-owner-' || owner_id::text || '@game.test', jsonb_build_object('username', 'ShowcaseOwner')),
    (liker_id, 'showcase-liker-' || liker_id::text || '@game.test', jsonb_build_object('username', 'ShowcaseLiker')),
    (viewer_id, 'showcase-viewer-' || viewer_id::text || '@game.test', jsonb_build_object('username', 'ShowcaseViewer'));

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  perform public.initialize_profile();
  insert into public.cards(
    owner_id, name, image_path, element, power, category, rarity, copies, shared_image_path
  ) values (
    owner_id, 'Showcase Owner Card', 'private/showcase-owner.png', 'Water', 5, 'Animal', 'common', 1, null
  ) returning id into owner_card;
  insert into public.bf_cosmetic_items(user_id, key, kind, card_id, source_exploration)
  values (owner_id, 'galaxy', 'border', owner_card, gen_random_uuid());

  perform set_config('request.jwt.claim.sub', liker_id::text, true);
  perform public.initialize_profile();
  insert into public.cards(
    owner_id, name, image_path, element, power, category, rarity, copies, shared_image_path
  ) values (
    liker_id, 'Showcase Liker Card', 'private/showcase-liker.png', 'Air', 4, 'Animal', 'common', 1, null
  ) returning id into liker_card;

  perform set_config('request.jwt.claim.sub', viewer_id::text, true);
  perform public.initialize_profile();

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  result := public.bf_card_showcase_list(owner_card, owner_request);
  owner_listing := (result->>'listing_id')::uuid;
  assert result->>'status' = 'listed';
  assert (result->>'expires_at')::timestamptz - (result->>'listed_at')::timestamptz = interval '7 days',
    'Each listing must expire seven days after it is listed';

  page := public.bf_card_showcase_page('most_liked', 1, 20, 0);
  assert jsonb_array_length(page->'entries') = 1;
  assert page#>>'{entries,0,card,cosmetics,border}' = 'galaxy',
    'Public listings must preserve the owner’s card cosmetics';
  assert page#>>'{entries,0,card,owner_image_path}' = 'private/showcase-owner.png',
    'The owner must receive their own private card art path for signing';
  assert not ((page#>'{entries,0,card}') ? 'image_path'),
    'Private artwork paths must never appear in public showcase cards';
  insert into public.cards(
    owner_id, name, image_path, element, power, category, rarity, copies, shared_image_path
  ) values (
    owner_id, 'Showcase Shared Art Card', 'shared:catalog/showcase-public.webp',
    'Water', 5, 'Animal', 'common', 1, null
  ) returning id into shared_art_card;
  assert public.bf_card_showcase_card_snapshot(shared_art_card, owner_id)->>'shared_image_path'
      = 'shared:catalog/showcase-public.webp',
    'Explicitly shared card artwork must be available to the public showcase signer';
  assert not (public.bf_card_showcase_card_snapshot(shared_art_card, owner_id) ? 'image_path'),
    'The public art fallback must not expose the card’s raw image path';
  perform set_config('request.jwt.claim.sub', viewer_id::text, true);
  assert public.bf_card_showcase_card_snapshot(owner_card, owner_id)->>'owner_image_path' is null,
    'Other players must never receive the owner’s private artwork path';
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  assert page#>>'{entries,0,is_mine}' = 'true';
  assert page#>>'{my_listing,listing_id}' = owner_listing::text;
  assert page->>'can_list' = 'false';

  rejected := false;
  begin
    perform public.bf_card_showcase_list(liker_card, gen_random_uuid());
  exception when others then
    rejected := sqlerrm = 'Remove your current card listing before adding another';
  end;
  assert rejected, 'A player must have only one active listing';

  rejected := false;
  begin
    perform public.bf_card_showcase_like(owner_listing);
  exception when others then
    rejected := sqlerrm = 'You cannot like your own card';
  end;
  assert rejected, 'A player must not be able to like their own listing';

  select coalesce((select balance from public.bf_wallets where user_id = owner_id), 0)
    into owner_coins_before;
  select coalesce((select balance from public.bf_wallets where user_id = liker_id), 0)
    into liker_coins_before;
  select coalesce((select balance from public.bf_care_decathlon_medals where user_id = owner_id), 0)
    into owner_medals_before;
  select coalesce((select balance from public.bf_care_decathlon_medals where user_id = liker_id), 0)
    into liker_medals_before;
  select coalesce((select balance from public.bf_trophy_wars_gems where user_id = owner_id), 0)
    into owner_gems_before;
  select coalesce((select balance from public.bf_trophy_wars_gems where user_id = liker_id), 0)
    into liker_gems_before;

  perform set_config('request.jwt.claim.sub', liker_id::text, true);
  result := public.bf_card_showcase_like(owner_listing);
  assert result->>'status' = 'liked';
  assert result#>>'{liker_rewards,coins}' = '50'
    and result#>>'{liker_rewards,medals}' = '50'
    and result#>>'{liker_rewards,gems}' = '50';
  assert result#>>'{owner_rewards,coins}' = '100'
    and result#>>'{owner_rewards,medals}' = '100'
    and result#>>'{owner_rewards,gems}' = '100';

  assert (select balance - liker_coins_before = 50 from public.bf_wallets where user_id = liker_id);
  assert (select balance - owner_coins_before = 100 from public.bf_wallets where user_id = owner_id);
  assert (select balance - liker_medals_before = 50 from public.bf_care_decathlon_medals where user_id = liker_id);
  assert (select balance - owner_medals_before = 100 from public.bf_care_decathlon_medals where user_id = owner_id);
  assert (select balance - liker_gems_before = 50 from public.bf_trophy_wars_gems where user_id = liker_id);
  assert (select balance - owner_gems_before = 100 from public.bf_trophy_wars_gems where user_id = owner_id);

  result := public.bf_card_showcase_like(owner_listing);
  assert result->>'status' = 'already_liked', 'A second like must not reward either player';
  assert (select balance - liker_coins_before = 50 from public.bf_wallets where user_id = liker_id);
  assert (select balance - owner_coins_before = 100 from public.bf_wallets where user_id = owner_id);

  result := public.bf_card_showcase_list(liker_card, liker_request);
  liker_listing := (result->>'listing_id')::uuid;
  assert result->>'status' = 'listed';

  page := public.bf_card_showcase_page('most_liked', 1, 20, 0);
  assert (page->>'total_entries')::integer = 2;
  assert page#>>'{entries,0,owner_id}' = owner_id::text,
    'Most-liked sort must lead with the listing that has the most likes';

  perform set_config('request.jwt.claim.sub', liker_id::text, true);
  page := public.bf_card_showcase_page('most_liked', 1, 20, 0);
  assert page#>>'{entries,0,liked_by_me}' = 'true';

  perform set_config('request.jwt.claim.sub', viewer_id::text, true);
  page := public.bf_card_showcase_page('newest', 1, 20, 0);
  assert page#>>'{entries,1,card,owner_image_path}' is null,
    'Private card art paths must be withheld from public feed viewers';
  assert page#>>'{entries,0,owner_id}' = liker_id::text,
    'Newest sort must lead with the more recently listed card';
  page := public.bf_card_showcase_page('rising', 1, 20, 0);
  assert page#>>'{entries,0,owner_id}' = owner_id::text,
    'Rising sort must prioritize likes received today';
  page := public.bf_card_showcase_page('random', 1, 20, 12345);
  again := public.bf_card_showcase_page('random', 1, 20, 12345);
  assert page->'entries' = again->'entries',
    'Random sorting must stay stable across pages for the same seed';
  page := public.bf_card_showcase_page('most_liked', 1, 10, 0);
  assert page->>'page_size' = '10' and jsonb_array_length(page->'entries') = 2,
    'The home preview must support its ten-card limit';

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  perform public.bf_card_showcase_remove(owner_listing);
  page := public.bf_card_showcase_page('most_liked', 1, 20, 0);
  assert page->>'can_list' = 'false' and page->'my_listing' = 'null',
    'Removing early must not reset the one-listing-per-day limit';
  rejected := false;
  begin
    perform public.bf_card_showcase_list(owner_card, gen_random_uuid());
  exception when others then
    rejected := sqlerrm = 'You can list one card per Eastern day';
  end;
  assert rejected, 'Removing a card early must not allow another listing that day';

  expired_listed_at := clock_timestamp() - interval '8 days';
  update public.bf_card_showcase_listings
  set listed_at = expired_listed_at,
      expires_at = expired_listed_at + interval '7 days'
  where id = liker_listing;
  page := public.bf_card_showcase_page('most_liked', 1, 20, 0);
  assert (page->>'total_entries')::integer = 0
    and page->'my_listing' = 'null',
    'Expired listings must disappear from the public feed';

  raise notice 'PASS: card showcase limits, listing duration, visible cosmetics, privacy, sorting, likes, and exact rewards are enforced.';
end
$test$;

rollback;
