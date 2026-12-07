begin;

create temporary table bf_new_particle_cosmetics_three (
  key text primary key, name text not null
) on commit drop;

insert into bf_new_particle_cosmetics_three(key, name) values
  ('particles-geodes','Amethyst Geodes'),
  ('particles-flamespiral','Flame Spirals'),
  ('particles-tornadotwists','Tornado Twists'),
  ('particles-riverkoi','River Koi'),
  ('particles-volcanicglass','Volcanic Glass'),
  ('particles-mossstones','Moss-Covered Stones'),
  ('particles-suncrowns','Sun Crowns'),
  ('particles-moonjellies','Moon Jellyfish'),
  ('particles-meteorrings','Meteor Rings'),
  ('particles-tidalstarfish','Tidal Starfish'),
  ('particles-fossilfragments','Fossil Fragments'),
  ('particles-magmapools','Magma Pools'),
  ('particles-electricorbs','Electric Orbs'),
  ('particles-copperleaves','Copper Leaves'),
  ('particles-rosequartz','Rose Quartz'),
  ('particles-anglerfish','Deep-Sea Anglerfish'),
  ('particles-desertscarabs','Desert Scarabs'),
  ('particles-auroraarcs','Aurora Arcs'),
  ('particles-skykites','Sky Kites'),
  ('particles-glaciericebergs','Glacier Icebergs'),
  ('particles-raincloudbeads','Raincloud Beads'),
  ('particles-blacksandvortex','Black Sand Vortex'),
  ('particles-sapphirecubes','Sapphire Cubes'),
  ('particles-sandstoneglyphs','Sandstone Glyphs'),
  ('particles-lavendertendrils','Lavender Tendrils'),
  ('particles-seaanemone','Sea Anemone Bloom'),
  ('particles-rainbowwhirlpool','Rainbow Whirlpool'),
  ('particles-riverstones','River Polished Stones'),
  ('particles-neonsoundwaves','Neon Soundwaves'),
  ('particles-owlfeathers','Owl Feathers'),
  ('particles-fireopals','Fire Opals'),
  ('particles-lavacracks','Lava Cracks'),
  ('particles-mintspires','Mint Crystal Spires'),
  ('particles-citrineprismrain','Citrine Prism Rain'),
  ('particles-inkblots','Inkblot Shadows'),
  ('particles-spiderwebs','Spiderweb Lattice'),
  ('particles-waterjets','Water Jets'),
  ('particles-desertprisms','Desert Prism Dust'),
  ('particles-cosmicrings','Cosmic Rings'),
  ('particles-relicglyphs','Flame-Etched Relics');

insert into public.bf_cosmetic_catalog(key, kind, name, symbol, exclusive)
select key, 'particle', name, '✧', false
from bf_new_particle_cosmetics_three
on conflict(key) do nothing;

do $verify$
begin
  if (select count(*) from bf_new_particle_cosmetics_three) <> 40 then
    raise exception 'Incorrect third particle expansion count';
  end if;
  if exists (
    select 1 from bf_new_particle_cosmetics_three expected
    left join public.bf_cosmetic_catalog actual on actual.key=expected.key
    where actual.key is null or actual.kind<>'particle'
      or actual.name<>expected.name or actual.exclusive
  ) then
    raise exception 'New particle effect missing or conflicting with existing catalog';
  end if;
end
$verify$;

commit;
