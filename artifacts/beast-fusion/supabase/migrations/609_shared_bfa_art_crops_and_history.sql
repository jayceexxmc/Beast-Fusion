begin;

-- BFA framing is global for one shared card identity, so any owner can correct it.
-- Keep the previous owner-scoped rows as a private archive for recovery.
alter table public.bf_bfa_art_crops rename to bf_bfa_art_crops_owner_archive;
revoke all on public.bf_bfa_art_crops_owner_archive from public, anon, authenticated;

create table public.bf_bfa_art_crops (
  crop_key text primary key,
  catalog_id uuid,
  x double precision not null check (x between 0 and 100),
  y double precision not null check (y between 0 and 100),
  zoom double precision not null check (zoom between 1 and 2.5),
  updated_by uuid,
  updated_by_name text,
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.bf_bfa_art_crops enable row level security;
revoke all on public.bf_bfa_art_crops from public, anon, authenticated;

create table public.bf_bfa_art_crop_history (
  edit_id bigint generated always as identity primary key,
  crop_key text not null,
  catalog_id uuid,
  card_name text not null,
  actor_id uuid not null,
  actor_name text not null,
  old_x double precision,
  old_y double precision,
  old_zoom double precision,
  new_x double precision not null,
  new_y double precision not null,
  new_zoom double precision not null,
  created_at timestamptz not null default clock_timestamp()
);
create index bf_bfa_art_crop_history_card_idx
  on public.bf_bfa_art_crop_history(crop_key, edit_id desc);
alter table public.bf_bfa_art_crop_history enable row level security;
revoke all on public.bf_bfa_art_crop_history from public, anon, authenticated;

create function public.bf_bfa_crop_scope(p_card uuid)
returns table(crop_key text, catalog_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when c.standalone_variant_id is not null then 'standalone:' || c.standalone_variant_id::text
    when lower(c.discovery_identity) like 'animal:%' and c.source_catalog_id is not null
      then 'catalog:' || c.source_catalog_id::text
    when nullif(btrim(c.discovery_identity), '') is not null
      then 'discovery:' || lower(btrim(c.discovery_identity))
    when c.source_catalog_id is not null
      then 'catalog:' || c.source_catalog_id::text
    when nullif(c.shared_image_path, '') is not null
      then 'shared-art:' || c.category || ':' || c.shared_image_path
    else 'owned-card:' || c.id::text
  end, case
    when c.category = 'Animal' and c.source_catalog_id is not null
      and c.standalone_variant_id is null
      and (c.discovery_identity is null or lower(c.discovery_identity) like 'animal:%')
    then c.source_catalog_id else null
  end
  from public.cards c where c.id = p_card
$$;

-- Migrate any personal framing saved just before this migration; keep a stable
-- deterministic selection when owners had different framings.
insert into public.bf_bfa_art_crops(crop_key, catalog_id, x, y, zoom)
select distinct on (scope.crop_key) scope.crop_key, scope.catalog_id, old_crop.x, old_crop.y, old_crop.zoom
from public.bf_bfa_art_crops_owner_archive old_crop
join public.cards c on c.id = old_crop.card_id
cross join lateral public.bf_bfa_crop_scope(c.id) scope
order by scope.crop_key, old_crop.owner_id;

create or replace function public.bf_bfa_art_crop(p_card uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_scope record;
  v_crop jsonb;
begin
  if v_uid is null or not exists (
    select 1 from public.cards c join public.bf_card_grades g on g.card_id = c.id
    where c.id = p_card and c.owner_id = v_uid and c.copies > 0
      and g.owner_id = v_uid and g.grade is not null
  ) then
    return jsonb_build_object('editable', false, 'crop', null);
  end if;
  select * into v_scope from public.bf_bfa_crop_scope(p_card);
  select jsonb_build_object('x', b.x, 'y', b.y, 'zoom', b.zoom)
    into v_crop from public.bf_bfa_art_crops b where b.crop_key = v_scope.crop_key;
  return jsonb_build_object('editable', true, 'crop', v_crop);
end;
$$;

create or replace function public.bf_bfa_art_crop_save(
  p_card uuid, p_x double precision, p_y double precision, p_zoom double precision
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_scope record;
  v_card_name text;
  v_actor_name text;
  v_previous public.bf_bfa_art_crops%rowtype;
  v_has_previous boolean;
begin
  if v_uid is null then raise exception 'Sign in to crop a graded card' using errcode = '42501'; end if;
  if p_x is null or p_y is null or p_zoom is null
    or not (p_x between 0 and 100 and p_y between 0 and 100 and p_zoom between 1 and 2.5)
  then raise exception 'Choose a valid artwork crop' using errcode = '22023'; end if;

  perform 1 from public.cards c where c.id = p_card and c.owner_id = v_uid and c.copies > 0 for share;
  if not found or not exists (
    select 1 from public.bf_card_grades g
    where g.card_id = p_card and g.owner_id = v_uid and g.grade is not null
  ) then raise exception 'Only your owned BFA graded cards can be cropped' using errcode = '42501'; end if;

  select * into v_scope from public.bf_bfa_crop_scope(p_card);
  perform pg_advisory_xact_lock(hashtextextended(v_scope.crop_key, 0));
  select * into v_previous from public.bf_bfa_art_crops b where b.crop_key = v_scope.crop_key for update;
  v_has_previous := found;
  if v_has_previous and v_previous.x = p_x and v_previous.y = p_y and v_previous.zoom = p_zoom then
    return jsonb_build_object('editable', true, 'crop',
      jsonb_build_object('x', p_x, 'y', p_y, 'zoom', p_zoom));
  end if;

  select coalesce(nullif(c.shared_name, ''), c.name) into v_card_name from public.cards c where c.id = p_card;
  select coalesce(p.username, 'Player ' || left(v_uid::text, 8)) into v_actor_name
    from (select 1) seed left join public.profiles p on p.id = v_uid;
  insert into public.bf_bfa_art_crops(crop_key, catalog_id, x, y, zoom, updated_by, updated_by_name, updated_at)
    values (v_scope.crop_key, v_scope.catalog_id, p_x, p_y, p_zoom, v_uid, v_actor_name, clock_timestamp())
    on conflict (crop_key) do update set catalog_id = excluded.catalog_id, x = excluded.x, y = excluded.y,
      zoom = excluded.zoom, updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name,
      updated_at = excluded.updated_at;
  insert into public.bf_bfa_art_crop_history(
    crop_key, catalog_id, card_name, actor_id, actor_name,
    old_x, old_y, old_zoom, new_x, new_y, new_zoom
  ) values (
    v_scope.crop_key, v_scope.catalog_id, v_card_name, v_uid, v_actor_name,
    case when v_has_previous then v_previous.x end,
    case when v_has_previous then v_previous.y end,
    case when v_has_previous then v_previous.zoom end,
    p_x, p_y, p_zoom
  );
  return jsonb_build_object('editable', true, 'crop', jsonb_build_object('x', p_x, 'y', p_y, 'zoom', p_zoom));
end;
$$;

create function public.bf_bfa_art_crop_history(
  p_identity text, p_offset integer default 0, p_limit integer default 50
) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_rows jsonb; v_total bigint; v_keys text[]; v_card_uuid uuid;
begin
  if auth.uid() is null or not public.bf_is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_offset < 0 or p_offset > 100000 or p_limit < 1 or p_limit > 50 then
    raise exception 'Invalid history page' using errcode = '22023';
  end if;
  if lower(p_identity) ~ '^animal:[0-9a-f-]{36}$' then
    v_card_uuid := substring(lower(p_identity) from 8)::uuid;
    v_keys := array['catalog:' || v_card_uuid::text];
  elsif lower(p_identity) ~ '^variant:[0-9a-f-]{36}$' then
    v_card_uuid := substring(lower(p_identity) from 9)::uuid;
    v_keys := array['discovery:variant:' || v_card_uuid::text, 'standalone:' || v_card_uuid::text];
  else
    raise exception 'Invalid catalog card identity' using errcode = '22023';
  end if;
  select count(*) into v_total from public.bf_bfa_art_crop_history h where h.crop_key = any(v_keys);
  select coalesce(jsonb_agg(jsonb_build_object(
    'edit_id', page.edit_id, 'card_name', page.card_name, 'actor_name', page.actor_name,
    'actor_id', page.actor_id, 'created_at', page.created_at,
    'old_crop', case when page.old_x is null then null
      else jsonb_build_object('x', page.old_x, 'y', page.old_y, 'zoom', page.old_zoom) end,
    'new_crop', jsonb_build_object('x', page.new_x, 'y', page.new_y, 'zoom', page.new_zoom)
  ) order by page.edit_id desc), '[]'::jsonb) into v_rows
  from (
    select h.edit_id, h.card_name, h.actor_name, h.actor_id, h.created_at,
      h.old_x, h.old_y, h.old_zoom, h.new_x, h.new_y, h.new_zoom
    from public.bf_bfa_art_crop_history h where h.crop_key = any(v_keys)
    order by h.edit_id desc limit p_limit offset p_offset
  ) page;
  return jsonb_build_object('entries', v_rows, 'total', v_total);
end;
$$;

revoke all on function public.bf_bfa_crop_scope(uuid) from public, anon, authenticated;
revoke all on function public.bf_bfa_art_crop(uuid) from public, anon;
revoke all on function public.bf_bfa_art_crop_save(uuid, double precision, double precision, double precision) from public, anon;
revoke all on function public.bf_bfa_art_crop_history(text, integer, integer) from public, anon;
grant execute on function public.bf_bfa_art_crop(uuid) to authenticated;
grant execute on function public.bf_bfa_art_crop_save(uuid, double precision, double precision, double precision) to authenticated;
grant execute on function public.bf_bfa_art_crop_history(text, integer, integer) to authenticated;
notify pgrst, 'reload schema';
commit;
