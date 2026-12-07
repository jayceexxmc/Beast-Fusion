begin;

create temporary table bf_new_particle_cosmetics_two (
  key text primary key, name text not null
) on commit drop;

insert into bf_new_particle_cosmetics_two(key, name) values
  ('particles-lanterns','Lantern Festival'),
  ('particles-butterwings','Butterwing Parade'),
  ('particles-coralgarden','Coral Garden Drift'),
  ('particles-meteors','Falling Meteors'),
  ('particles-stormclouds','Stormcloud Wisps'),
  ('particles-lotus','Lotus Constellations'),
  ('particles-acorns','Acorn Drift'),
  ('particles-marbles','Glass Marbles'),
  ('particles-kelp','Kelp Sway'),
  ('particles-crystalmeteor','Crystal Meteorite'),
  ('particles-sunbeams','Sunbeam Slivers'),
  ('particles-quills','Quill Whirl'),
  ('particles-crownflame','Crownflame Sparks'),
  ('particles-gears','Clockwork Gears'),
  ('particles-paperplanes','Paper Airplanes'),
  ('particles-seaglass','Sea Glass Tumble'),
  ('particles-mushrooms','Mushroom Caps'),
  ('particles-pinecones','Pinecone Passage'),
  ('particles-cloudcurl','Cloud Curl'),
  ('particles-fireworks','Firework Bloom'),
  ('particles-windspirals','Wind Spirals'),
  ('particles-sunflower','Sunflower Confetti'),
  ('particles-prismribbons','Prism Ribbons'),
  ('particles-glacialicicles','Glacial Icicles'),
  ('particles-cactusbloom','Desert Cactus Bloom'),
  ('particles-dragonflies','Dragonfly Dance'),
  ('particles-pearlstrings','Pearl Strings'),
  ('particles-waterlilies','Water Lily Seeds'),
  ('particles-midnightbats','Midnight Bats'),
  ('particles-dewlaces','Dawn Dewlace');

insert into public.bf_cosmetic_catalog(key, kind, name, symbol, exclusive)
select key, 'particle', name, '✧', false
from bf_new_particle_cosmetics_two
on conflict(key) do nothing;

do $verify$
begin
  if (select count(*) from bf_new_particle_cosmetics_two) <> 30 then
    raise exception 'Incorrect second particle expansion count';
  end if;
  if exists (
    select 1 from bf_new_particle_cosmetics_two expected
    left join public.bf_cosmetic_catalog actual on actual.key=expected.key
    where actual.key is null or actual.kind<>'particle'
      or actual.name<>expected.name or actual.exclusive
  ) then
    raise exception 'New particle effect missing or conflicting with existing catalog';
  end if;
end
$verify$;

commit;
