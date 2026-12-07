begin;
create table if not exists public.bf_catalog_memory_revision(
  singleton boolean primary key default true check(singleton),
  revision bigint not null default 1,
  ready boolean not null default false
);
insert into public.bf_catalog_memory_revision(singleton) values(true) on conflict do nothing;
alter table public.bf_catalog_memory_revision enable row level security;
revoke all on public.bf_catalog_memory_revision from public,anon,authenticated;

create or replace function public.bf_catalog_memory_changed()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  -- INSERT ... ON CONFLICT DO NOTHING still fires statement triggers. Such
  -- no-op discovery writes must not invalidate every process on each reward.
  if tg_op in ('INSERT','UPDATE') then
    if tg_table_name='bf_discoveries' then
      if not exists(select 1 from changed_new where kind='fusion') then return null;end if;
    elsif not exists(select 1 from changed_new) then return null;
    end if;
  elsif tg_op='DELETE' then
    if tg_table_name='bf_discoveries' then
      if not exists(select 1 from changed_old where kind='fusion') then return null;end if;
    elsif not exists(select 1 from changed_old) then return null;
    end if;
  end if;
  update public.bf_catalog_memory_revision set revision=revision+1 where singleton;
  return null;
end $$;
revoke all on function public.bf_catalog_memory_changed() from public,anon,authenticated;
-- Install triggers in separate short transactions below. Holding trigger-DDL
-- locks on several catalog tables at once can deadlock an active pack opening.
create or replace function public.bf_catalog_memory_install(target regclass)
returns void language plpgsql set search_path=public,pg_temp as $$
declare event text; transition_clause text; trigger_name text;
begin
    if exists(select 1 from pg_trigger where tgrelid=target and tgname='bf_catalog_memory_changed') then
      execute format('drop trigger bf_catalog_memory_changed on %s',target);
    end if;
    foreach event in array array['INSERT','UPDATE','DELETE','TRUNCATE'] loop
      trigger_name:='bf_catalog_memory_'||lower(event);
      transition_clause:=case when event in ('INSERT','UPDATE') then 'referencing new table as changed_new'
        when event='DELETE' then 'referencing old table as changed_old' else '' end;
      execute format('create or replace trigger %I after %s on %s %s
        for each statement execute function public.bf_catalog_memory_changed()',
        trigger_name,event,target,transition_clause);
    end loop;
end $$;
revoke all on function public.bf_catalog_memory_install(regclass) from public,anon,authenticated,service_role;

-- One load per API process, plus explicit/version-driven refreshes and the
-- five-minute safety refresh. No player-owned art or media bytes are included.
create or replace function public.bf_catalog_memory_snapshot()
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  with animal_rows as materialized(
    select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,a.scientific_name,a.source_url,
      coalesce(d.retired,false) retired,coalesce(d.exclusive,false) exclusive,
      nullif(btrim(d.image_path),'') is not null has_art,
      custom.catalog_id is not null custom,
      custom.catalog_id is null or d.identity is not null listed,
      coalesce(e.eligible,false) exclusive_eligible,
      coalesce(e.is_public_custom,false) public_custom,
      a.complex_ability_id ability_id
    from public.bf_animal_catalog a
    left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
    left join public.bf_custom_public_card_details custom on custom.catalog_id=a.id
    left join public.bf_crate_exclusive_card_options e on e.id=a.id
  ), items as materialized(
    select 'animal'::text kind,a.id::text id,'animal:'||a.id::text identity,
      a.name,a.element,null::text secondary_element,a.power,a.rarity,a.art_seed,
      'Animal'::text category,a.created_at,a.species,a.scientific_name,a.complex_ability_id
    from public.bf_animal_catalog a
    union all
    select 'fusion',f.id::text,f.identity,f.name,f.element,f.secondary_element,f.power,f.rarity,
      f.art_seed,'Fusion',f.discovered_at,f.species,null::text,null::text
    from public.bf_discoveries f where f.kind='fusion'
    union all
    select 'starter',s.identity,s.identity,s.name,s.element,null::text,s.power,'common',null::integer,
      'Animal',null::timestamptz,s.name,null::text,null::text
    from public.bf_starter_species s
  ), entries as materialized(
    select i.kind,i.id,i.identity,coalesce(d.name,i.name) name,coalesce(d.element,i.element) element,
      i.secondary_element,coalesce(d.power,i.power) power,coalesce(d.rarity,i.rarity) rarity,
      i.art_seed,i.category,d.image_path shared_image_path,coalesce(d.retired,false) retired,
      coalesce(d.exclusive,false) exclusive,i.created_at,i.species,i.scientific_name,d.art_uploaded_at,
      i.complex_ability_id
    from items i left join public.bf_shared_defaults d using(identity)
  ), ranked as(
    select e.*,
      row_number() over(partition by kind order by name,id) name_rank,
      row_number() over(partition by kind order by created_at desc nulls last,name,id) newest_rank,
      row_number() over(partition by kind order by art_uploaded_at desc nulls last,name,id) art_rank
    from entries e
  )
  select jsonb_build_object(
    'revision',(select revision from public.bf_catalog_memory_revision where singleton),
    'art_only',(select art_only from public.bf_catalog_presentation where singleton),
    'animals',coalesce((select jsonb_agg(to_jsonb(a)) from animal_rows a),'[]'::jsonb),
    'packs',coalesce((select jsonb_agg(to_jsonb(c)) from public.bf_crate_types c),'[]'::jsonb),
    'rules',(select to_jsonb(r) from public.bf_economy_rules r limit 1),
    'admin',coalesce((select jsonb_agg(jsonb_build_object(
      'kind',r.kind,'search_name',lower(r.name),'name_rank',r.name_rank,
      'newest_rank',r.newest_rank,'art_rank',r.art_rank,
      'entry',to_jsonb(r)-'kind'-'name_rank'-'newest_rank'-'art_rank'
    )) from ranked r),'[]'::jsonb)
  ) where exists(select 1 from public.bf_catalog_memory_revision where singleton and ready)
$$;
revoke all on function public.bf_catalog_memory_snapshot() from public,anon,authenticated;
grant execute on function public.bf_catalog_memory_snapshot() to service_role;

create or replace function public.bf_catalog_memory_authorize(p_search text default '')
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
  if length(coalesce(p_search,''))>100 then raise exception 'Invalid catalog filter';end if;
  return jsonb_build_object(
    'revision',(select revision from public.bf_catalog_memory_revision where singleton),
    'search_lower',lower(replace(replace(coalesce(p_search,''),'%',''),'_',''))
  );
end $$;
revoke all on function public.bf_catalog_memory_authorize(text) from public,anon;
grant execute on function public.bf_catalog_memory_authorize(text) to authenticated,service_role;
notify pgrst,'reload schema';
commit;

begin;set local lock_timeout='500ms';
select public.bf_catalog_memory_install('public.bf_animal_catalog');
commit;
begin;set local lock_timeout='500ms';
select public.bf_catalog_memory_install('public.bf_shared_defaults');
commit;
begin;set local lock_timeout='500ms';
select public.bf_catalog_memory_install('public.bf_custom_public_card_details');
commit;
begin;set local lock_timeout='500ms';
select public.bf_catalog_memory_install('public.bf_ranked_custom_requests');
commit;
begin;set local lock_timeout='500ms';
select public.bf_catalog_memory_install('public.bf_catalog_presentation');
commit;
begin;set local lock_timeout='500ms';
select public.bf_catalog_memory_install('public.bf_crate_types');
commit;
begin;set local lock_timeout='500ms';
select public.bf_catalog_memory_install('public.bf_economy_rules');
commit;
begin;set local lock_timeout='500ms';
select public.bf_catalog_memory_install('public.bf_discoveries');
commit;
begin;set local lock_timeout='500ms';
select public.bf_catalog_memory_install('public.bf_starter_species');
commit;
begin;
update public.bf_catalog_memory_revision set ready=true where singleton;
drop function public.bf_catalog_memory_install(regclass);
notify pgrst,'reload schema';
commit;
