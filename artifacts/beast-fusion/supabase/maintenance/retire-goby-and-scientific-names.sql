-- User-requested, rerunnable catalog cleanup. Retire entries, never delete
-- species or owned cards. Existing artwork, recipes and match snapshots remain.
begin;
select pg_advisory_xact_lock(hashtextextended('bf-catalog-presentation',0));
create temporary table species_cleanup_candidates on commit drop as
select a.id,coalesce(nullif(trim(d.name),''),a.name) display_name,a.scientific_name,
 coalesce(nullif(trim(d.name),''),a.name) ilike '%goby%' is_goby,
 coalesce(lower(regexp_replace(trim(coalesce(nullif(trim(d.name),''),a.name)),'[[:space:]]+',' ','g'))=
          lower(regexp_replace(trim(nullif(a.scientific_name,'')),'[[:space:]]+',' ','g')),false) is_scientific
from public.bf_active_animal_catalog a
left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text;
do $$begin
 if (select count(*) from species_cleanup_candidates where is_goby and not is_scientific)<10 then
  raise exception 'Fewer than ten common-named Goby cards are available; cleanup aborted';
 end if;
end $$;
create temporary table species_cleanup_keepers on commit drop as
select id,display_name from species_cleanup_candidates where is_goby and not is_scientific
order by gen_random_uuid() limit 10;
insert into public.bf_shared_defaults(identity,retired)
select 'animal:'||c.id::text,true from species_cleanup_candidates c
where c.is_scientific or(c.is_goby and not exists(select 1 from species_cleanup_keepers k where k.id=c.id))
on conflict(identity) do update set retired=true,updated_at=clock_timestamp();
do $$declare gobies integer;scientific integer;
begin
 select count(*) filter(where coalesce(nullif(trim(d.name),''),a.name) ilike '%goby%'),
  count(*) filter(where lower(regexp_replace(trim(coalesce(nullif(trim(d.name),''),a.name)),'[[:space:]]+',' ','g'))=
   lower(regexp_replace(trim(nullif(a.scientific_name,'')),'[[:space:]]+',' ','g')))
 into gobies,scientific from public.bf_active_animal_catalog a
 left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text;
 if gobies<>10 or scientific<>0 then raise exception 'Catalog cleanup verification failed';end if;
end $$;
select (select count(*) from species_cleanup_candidates) before_total,
 (select count(*) from public.bf_active_animal_catalog) after_total,
 count(*) filter(where is_goby) before_gobies,
 count(*) filter(where is_goby)-10 gobies_removed,
 count(*) filter(where is_scientific) scientific_removed
from species_cleanup_candidates;
select display_name retained_goby from species_cleanup_keepers order by display_name;
commit;
