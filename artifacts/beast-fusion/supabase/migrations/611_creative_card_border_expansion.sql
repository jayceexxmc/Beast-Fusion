begin;

-- Add 100 reusable personal-card borders; no ownership or existing assignment changes.
create temporary table bf_creative_card_borders (
  key text primary key,
  name text not null,
  animated boolean not null
) on commit drop;

insert into bf_creative_card_borders(key,name,animated) values
  ('rainbow-inkblot','Rainbow Inkblot',false),
  ('cloud-bank','Cloud Bank',false),
  ('grassy-fringe','Grassy Fringe',false),
  ('wildflower-crown','Wildflower Crown',false),
  ('fern-spiral','Fern Spiral',false),
  ('ember-petals','Ember Petals',false),
  ('coral-fan','Coral Fan',false),
  ('opal-tide','Opal Tide',false),
  ('prism-shards','Prism Shards',false),
  ('moonlit-ivy','Moonlit Ivy',false),
  ('firefly-meadow','Firefly Meadow',false),
  ('berry-bramble','Berry Bramble',false),
  ('golden-dandelion','Golden Dandelion',false),
  ('mossy-hollow','Mossy Hollow',false),
  ('rainforest-canopy','Rainforest Canopy',false),
  ('crystal-geode','Crystal Geode',false),
  ('stardust-ribbon','Stardust Ribbon',false),
  ('honeycomb-meadow','Honeycomb Meadow',false),
  ('sunbeam-weave','Sunbeam Weave',false),
  ('silver-thistle','Silver Thistle',false),
  ('orchid-smoke','Orchid Smoke',false),
  ('lava-lace','Lava Lace',false),
  ('tidal-kelp','Tidal Kelp',false),
  ('autumn-curl','Autumn Curl',false),
  ('snowdrift-pine','Snowdrift Pine',false),
  ('rosewater-ripple','Rosewater Ripple',false),
  ('electric-jelly','Electric Jelly',false),
  ('peacock-quill','Peacock Quill',false),
  ('cactus-bloom','Cactus Bloom',false),
  ('indigo-ink','Indigo Ink',false),
  ('butterfly-mosaic','Butterfly Mosaic',false),
  ('glasswing-veil','Glasswing Veil',false),
  ('galaxy-constellation','Galaxy Constellation',false),
  ('velvet-flame','Velvet Flame',false),
  ('watercolor-splash','Watercolor Splash',false),
  ('aurora-ice','Aurora Ice',false),
  ('tangerine-grove','Tangerine Grove',false),
  ('deep-sea-glass','Deep Sea Glass',false),
  ('wild-mint','Wild Mint',false),
  ('copper-bloom','Copper Bloom',false),
  ('chrysalis-silk','Chrysalis Silk',false),
  ('sunlit-prairie','Sunlit Prairie',false),
  ('pebble-stream','Pebble Stream',false),
  ('lichen-lace','Lichen Lace',false),
  ('violet-fungi','Violet Fungi',false),
  ('dragon-scale-crown','Dragon Scale Crown',false),
  ('crescent-moonlace','Crescent Moonlace',false),
  ('pop-art-confetti','Pop Art Confetti',false),
  ('moss-marble','Moss Marble',false),
  ('saffron-poppy','Saffron Poppy',false),
  ('rainforest-drizzle','Rainforest Drizzle',true),
  ('cloud-parade','Cloud Parade',true),
  ('rainbow-ink-bloom','Rainbow Ink Bloom',true),
  ('meadow-wind','Meadow Wind',true),
  ('aurora-ribbon','Aurora Ribbon',true),
  ('falling-maple','Falling Maple',true),
  ('rising-bubbles','Rising Bubbles',true),
  ('pollinator-flight','Pollinator Flight',true),
  ('molten-stained-glass','Molten Stained Glass',true),
  ('tidal-moon','Tidal Moon',true),
  ('firefly-swirl','Firefly Swirl',true),
  ('prismatic-ribbon','Prismatic Ribbon',true),
  ('crystal-pulse','Crystal Pulse',true),
  ('nebula-drip','Nebula Drip',true),
  ('sunburst-rotator','Sunburst Rotator',true),
  ('coral-current','Coral Current',true),
  ('moonlit-moths','Moonlit Moths',true),
  ('glacial-flow','Glacial Flow',true),
  ('painted-comet','Painted Comet',true),
  ('ink-ripple','Ink Ripple',true),
  ('starflower-waltz','Starflower Waltz',true),
  ('golden-grass-sway','Golden Grass Sway',true),
  ('stormglass','Stormglass',true),
  ('jellyfish-drift','Jellyfish Drift',true),
  ('firepetal-flicker','Firepetal Flicker',true),
  ('tidepool-spark','Tidepool Spark',true),
  ('dandelion-drift','Dandelion Drift',true),
  ('candy-kaleidoscope','Candy Kaleidoscope',true),
  ('opal-orbit','Opal Orbit',true),
  ('thundershade','Thundershade',true),
  ('feather-fan','Feather Fan',true),
  ('prism-rainfall','Prism Rainfall',true),
  ('flamingo-parade','Flamingo Parade',true),
  ('birch-wind','Birch Wind',true),
  ('seafoam-lace','Seafoam Lace',true),
  ('rose-gold-ember','Rose Gold Ember',true),
  ('cloudburst-lace','Cloudburst Lace',true),
  ('night-garden','Night Garden',true),
  ('aurora-canopy','Aurora Canopy',true),
  ('violet-swirl','Violet Swirl',true),
  ('spectrum-pulse','Spectrum Pulse',true),
  ('kelp-forest','Kelp Forest',true),
  ('orchid-dance','Orchid Dance',true),
  ('meteor-stitch','Meteor Stitch',true),
  ('honey-lanterns','Honey Lanterns',true),
  ('monsoon-vines','Monsoon Vines',true),
  ('cinder-moths','Cinder Moths',true),
  ('glittering-geode','Glittering Geode',true),
  ('inkblot-surge','Inkblot Surge',true),
  ('blooming-nebula','Blooming Nebula',true);

insert into public.bf_cosmetic_catalog(key,kind,name,symbol,exclusive)
select key,'border',name,'◇',false
from bf_creative_card_borders
on conflict(key) do nothing;

do $verify$
begin
  if (select count(*) from bf_creative_card_borders) <> 100
    or (select count(*) from bf_creative_card_borders where animated) <> 50 then
    raise exception 'Expected 100 new borders, including 50 animated styles';
  end if;
  if exists (
    select 1
    from bf_creative_card_borders expected
    left join public.bf_cosmetic_catalog actual on actual.key=expected.key
    where actual.key is null
      or actual.kind<>'border'
      or actual.name<>expected.name
      or actual.exclusive
  ) then
    raise exception 'A creative card border is missing or conflicts with the catalog';
  end if;
end
$verify$;

commit;
