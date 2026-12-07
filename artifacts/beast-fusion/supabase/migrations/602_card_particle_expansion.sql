begin;

-- Built-in CSS effects use no uploaded assets and participate in normal rewards.
create temporary table bf_new_particle_cosmetics (
  key text primary key, name text not null
) on commit drop;

insert into bf_new_particle_cosmetics(key,name) values
  ('particles-feathers','Drifting Feathers'),
  ('particles-pawprints','Pawprint Trail'),
  ('particles-scales','Shimmering Scales'),
  ('particles-moonmoths','Moon Moths'),
  ('particles-pollen','Golden Pollen'),
  ('particles-raindrops','Soft Rain'),
  ('particles-sakura','Sakura Spin'),
  ('particles-runes','Glowing Runes'),
  ('particles-dewdrops','Morning Dew'),
  ('particles-sparks','Forge Sparks'),
  ('particles-seashells','Tide Shells'),
  ('particles-dandelion','Dandelion Seeds'),
  ('particles-musicnotes','Songbird Notes'),
  ('particles-frostflakes','Hexa Frost'),
  ('particles-ripples','Pond Ripples'),
  ('particles-comets','Tiny Comets'),
  ('particles-spores','Glowcap Spores'),
  ('particles-crescents','Crescent Moons'),
  ('particles-embertails','Phoenix Plumes'),
  ('particles-vines','Curling Tendrils'),
  ('particles-glyphrings','Arcane Rings'),
  ('particles-sandgrains','Desert Sand'),
  ('particles-clovers','Lucky Clovers'),
  ('particles-prismshards','Prism Shards'),
  ('particles-wisps','Spirit Wisps'),
  ('particles-snowstars','Polar Glints'),
  ('particles-honeydrops','Honey Drips'),
  ('particles-auroraflecks','Aurora Flecks'),
  ('particles-bubblekisses','Coral Blooms'),
  ('particles-starfall','Wishing Starfall');

insert into public.bf_cosmetic_catalog(key,kind,name,symbol,exclusive)
select key,'particle',name,'✧',false from bf_new_particle_cosmetics
on conflict(key) do nothing;

do $verify$
begin
  if (select count(*) from bf_new_particle_cosmetics) <> 30 then
    raise exception 'Incorrect particle expansion count';
  end if;
  if exists (
    select 1 from bf_new_particle_cosmetics expected
    left join public.bf_cosmetic_catalog actual on actual.key=expected.key
    where actual.key is null or actual.kind<>'particle'
      or actual.name<>expected.name or actual.exclusive
  ) then
    raise exception 'New particle effect missing or conflicting with existing catalog';
  end if;
end
$verify$;

commit;
