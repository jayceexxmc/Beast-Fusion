begin;
set local lock_timeout = '5s';

create table public.bf_fakimal_catalog (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 60),
  element text not null check (element in ('Air', 'Water', 'Earth')),
  power integer not null check (power between 0 and 10),
  rarity text not null check (rarity in ('common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical', 'one_of_one')),
  image_path text,
  created_by uuid not null references auth.users(id) on delete restrict,
  create_request uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (created_by, create_request)
);

create unique index bf_fakimal_catalog_name_ci on public.bf_fakimal_catalog (lower(btrim(name)));
create index bf_fakimal_catalog_created on public.bf_fakimal_catalog (created_at desc, id);

alter table public.bf_fakimal_catalog enable row level security;
revoke all on public.bf_fakimal_catalog from public, anon, authenticated;

create or replace function public.bf_admin_fakimal_catalog(p_action text, p_payload jsonb default '{}')
returns jsonb
language plpgsql
security definer
set search_path = public, storage, pg_temp
as $$
declare
  v public.bf_fakimal_catalog;
  v_name text;
  v_element text;
  v_rarity text;
  v_power integer;
  v_image_path text;
  v_request uuid;
  v_id uuid;
  v_page integer;
  v_page_size integer;
  v_search text;
  v_pattern text;
begin
  if not public.bf_is_admin() then
    raise exception 'Admin access required';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception 'Invalid Fakimal catalog request';
  end if;

  if p_action = 'list' then
    v_page := coalesce((p_payload->>'page')::integer, 0);
    v_page_size := coalesce((p_payload->>'page_size')::integer, 40);
    v_search := left(btrim(coalesce(p_payload->>'search', '')), 100);
    v_pattern := '%' || replace(replace(v_search, '%', '\%'), '_', '\_') || '%';
    if v_page < 0 or v_page > 100000 or v_page_size not between 1 and 100 then
      raise exception 'Invalid Fakimal catalog page';
    end if;
    return jsonb_build_object(
      'total', (select count(*) from public.bf_fakimal_catalog f where f.name ilike v_pattern escape '\'),
      'entries', (
        select coalesce(jsonb_agg(to_jsonb(items) order by items.created_at desc, items.name, items.id), '[]'::jsonb)
        from (
          select f.id, f.name, f.element, f.power, f.rarity, f.image_path, f.created_at, f.updated_at
          from public.bf_fakimal_catalog f
          where f.name ilike v_pattern escape '\'
          order by f.created_at desc, f.name, f.id
          limit v_page_size offset v_page * v_page_size
        ) items
      )
    );
  end if;

  if p_action = 'create' then
    v_name := btrim(coalesce(p_payload->>'name', ''));
    v_element := p_payload->>'element';
    v_rarity := p_payload->>'rarity';
    v_power := (p_payload->>'power')::integer;
    v_request := nullif(p_payload->>'request_id', '')::uuid;
    if length(v_name) not between 2 and 60
      or v_element not in ('Air', 'Water', 'Earth')
      or v_power not between 0 and 10
      or v_rarity not in ('common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical', 'one_of_one')
      or v_request is null then
      raise exception 'Enter a valid name, element, power, rarity, and request ID';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('bf-fakimal:' || lower(v_name), 498));
    select * into v from public.bf_fakimal_catalog
      where created_by = auth.uid() and create_request = v_request;
    if v.id is not null then
      if v.name <> v_name or v.element <> v_element or v.power <> v_power or v.rarity <> v_rarity then
        raise exception 'Request ID was already used for a different Fakimal';
      end if;
      return to_jsonb(v);
    end if;
    insert into public.bf_fakimal_catalog(name, element, power, rarity, created_by, create_request)
      values (v_name, v_element, v_power, v_rarity, auth.uid(), v_request)
      returning * into v;
    return to_jsonb(v);
  end if;

  if p_action = 'update' then
    v_id := (p_payload->>'id')::uuid;
    select * into v from public.bf_fakimal_catalog where id = v_id for update;
    if v.id is null then raise exception 'Fakimal not found'; end if;
    v_name := case when p_payload ? 'name' then btrim(p_payload->>'name') else v.name end;
    v_element := case when p_payload ? 'element' then p_payload->>'element' else v.element end;
    v_rarity := case when p_payload ? 'rarity' then p_payload->>'rarity' else v.rarity end;
    v_power := case when p_payload ? 'power' then (p_payload->>'power')::integer else v.power end;
    v_image_path := case when p_payload ? 'image_path' then nullif(btrim(p_payload->>'image_path'), '') else v.image_path end;
    if length(v_name) not between 2 and 60
      or v_element not in ('Air', 'Water', 'Earth')
      or v_power not between 0 and 10
      or v_rarity not in ('common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical', 'one_of_one') then
      raise exception 'Enter valid Fakimal settings';
    end if;
    if v_image_path is not null and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'catalog-art'
        and o.name = v_image_path
        and (storage.foldername(o.name))[1] = 'catalog'
        and o.owner_id = auth.uid()::text
        and o.metadata->>'mimetype' in ('image/png', 'image/jpeg', 'image/webp')
        and (o.metadata->>'size')::bigint between 1 and 8388608
    ) then
      raise exception 'Upload valid PNG, JPEG, or WebP art to the catalog first';
    end if;
    update public.bf_fakimal_catalog
      set name = v_name, element = v_element, power = v_power, rarity = v_rarity,
          image_path = v_image_path, updated_at = clock_timestamp()
      where id = v_id returning * into v;
    return to_jsonb(v);
  end if;

  raise exception 'Unknown Fakimal catalog action';
end;
$$;

revoke all on function public.bf_admin_fakimal_catalog(text, jsonb) from public, anon;
grant execute on function public.bf_admin_fakimal_catalog(text, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
