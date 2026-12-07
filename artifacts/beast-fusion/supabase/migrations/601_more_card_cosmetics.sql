begin;

-- Additive personal-card styles; preserve all existing ownership and assignments.
create temporary table bf_more_card_cosmetics (
  key text primary key, kind text not null, name text not null,
  symbol text not null, animated boolean not null
) on commit drop;

insert into bf_more_card_cosmetics(key,kind,name,symbol,animated) values
  ('brick-bond','border','Brick Bond','◇',false),
  ('cobblestone-lane','border','Cobblestone Lane','◇',false),
  ('gothic-arches','border','Gothic Arches','◇',false),
  ('roman-columns','border','Roman Columns','◇',false),
  ('pagoda-tiles','border','Pagoda Tiles','◇',false),
  ('stave-planks','border','Stave Planks','◇',false),
  ('cross-stitch','border','Cross Stitch','◇',false),
  ('quilt-patch','border','Quilt Patch','◇',false),
  ('macrame-knots','border','Macrame Knots','◇',false),
  ('kintsugi-crack','border','Kintsugi Crack','◇',false),
  ('beadwork-loom','border','Beadwork Loom','◇',false),
  ('owl-plumage','border','Owl Plumage','◇',false),
  ('crocodile-scute','border','Crocodile Scute','◇',false),
  ('butterfly-wing-scale','border','Butterfly Wing Scale','◇',false),
  ('pangolin-plates','border','Pangolin Plates','◇',false),
  ('otter-whisker','border','Otter Whisker','◇',false),
  ('flamingo-flock','border','Flamingo Flock','◇',false),
  ('mangrove-roots','border','Mangrove Roots','◇',false),
  ('canyon-hoodoos','border','Canyon Hoodoos','◇',false),
  ('tundra-lichen','border','Tundra Lichen','◇',false),
  ('mushroom-gills','border','Mushroom Gills','◇',false),
  ('geode-crust','border','Geode Crust','◇',false),
  ('pine-cone-scales','border','Pine Cone Scales','◇',false),
  ('seed-pod-dots','border','Seed Pod Dots','◇',false),
  ('bird-nest-twig','border','Bird Nest Twig','◇',false),
  ('lighthouse-beam','border','Lighthouse Beam','◇',true),
  ('windmill-sails','border','Windmill Sails','◇',true),
  ('loom-shuttle','border','Loom Shuttle','◇',true),
  ('potters-wheel','border','Potters Wheel','◇',true),
  ('stained-rose-window','border','Stained Rose Window','◇',true),
  ('murmuration','border','Murmuration','◇',true),
  ('salmon-run','border','Salmon Run','◇',true),
  ('monarch-migration','border','Monarch Migration','◇',true),
  ('jellyfish-bloom','border','Jellyfish Bloom','◇',true),
  ('geyser-steam','border','Geyser Steam','◇',true),
  ('tidepool-anemone','border','Tidepool Anemone','◇',true),
  ('wolf-moon-howl','border','Wolf Moon Howl','◇',true),
  ('dragonfly-shimmer','border','Dragonfly Shimmer','◇',true),
  ('savanna-heat-haze','border','Savanna Heat Haze','◇',true),
  ('bamboo-rustle','border','Bamboo Rustle','◇',true),
  ('hummingbird-iridesce','border','Hummingbird Iridesce','◇',true),
  ('cicada-chorus','border','Cicada Chorus','◇',true),
  ('raindrop-ripples','border','Raindrop Ripples','◇',true),
  ('blacksmith-forge','border','Blacksmith Forge','◇',true),
  ('glassblower-swirl','border','Glassblower Swirl','◇',true),
  ('tumbleweed-roll','border','Tumbleweed Roll','◇',true),
  ('krill-swarm','border','Krill Swarm','◇',true),
  ('spider-silk-dew','border','Spider Silk Dew','◇',true),
  ('puffin-cliff-surf','border','Puffin Cliff Surf','◇',true),
  ('termite-mound-tunnels','border','Termite Mound Tunnels','◇',true),
  ('footer-adobe-pueblo','footer_color','Adobe Pueblo Footer','▰',false),
  ('footer-ironwork-scroll','footer_color','Ironwork Scroll Footer','▰',false),
  ('footer-shoji-screen','footer_color','Shoji Screen Footer','▰',false),
  ('footer-batik-dye','footer_color','Batik Dye Footer','▰',false),
  ('footer-ikat-blur','footer_color','Ikat Blur Footer','▰',false),
  ('footer-zellige-star','footer_color','Zellige Star Footer','▰',false),
  ('footer-cowrie-shell','footer_color','Cowrie Shell Footer','▰',false),
  ('footer-heron-reeds','footer_color','Heron Reeds Footer','▰',false),
  ('footer-badger-sett','footer_color','Badger Sett Footer','▰',false),
  ('footer-chameleon-skin','footer_color','Chameleon Skin Footer','▰',false),
  ('footer-moth-dust','footer_color','Moth Dust Footer','▰',false),
  ('footer-hare-tracks','footer_color','Hare Tracks Footer','▰',false),
  ('footer-glacial-moraine','footer_color','Glacial Moraine Footer','▰',false),
  ('footer-salt-flat-hex','footer_color','Salt Flat Hex Footer','▰',false),
  ('footer-bog-peat','footer_color','Bog Peat Footer','▰',false),
  ('footer-seagrass-meadow','footer_color','Seagrass Meadow Footer','▰',false),
  ('footer-volcanic-tuff','footer_color','Volcanic Tuff Footer','▰',false),
  ('footer-feather-quill','footer_color','Feather Quill Footer','▰',false),
  ('footer-ammonite-spiral','footer_color','Ammonite Spiral Footer','▰',false),
  ('footer-copper-patina','footer_color','Copper Patina Footer','▰',false),
  ('footer-carousel-lights','footer_color','Carousel Lights Footer','▰',true),
  ('footer-clocktower-gears','footer_color','Clocktower Gears Footer','▰',true),
  ('footer-weaver-shuttle','footer_color','Weaver Shuttle Footer','▰',true),
  ('footer-kiln-glow','footer_color','Kiln Glow Footer','▰',true),
  ('footer-lantern-festival','footer_color','Lantern Festival Footer','▰',true),
  ('footer-starling-swirl','footer_color','Starling Swirl Footer','▰',true),
  ('footer-koi-pond','footer_color','Koi Pond Footer','▰',true),
  ('footer-penguin-march','footer_color','Penguin March Footer','▰',true),
  ('footer-bat-cave','footer_color','Bat Cave Footer','▰',true),
  ('footer-glowworm-grotto','footer_color','Glowworm Grotto Footer','▰',true),
  ('footer-whale-song','footer_color','Whale Song Footer','▰',true),
  ('footer-aspen-flicker','footer_color','Aspen Flicker Footer','▰',true),
  ('footer-dandelion-drift','footer_color','Dandelion Drift Footer','▰',true),
  ('footer-tide-pool-shimmer','footer_color','Tide Pool Shimmer Footer','▰',true),
  ('footer-aurora-curtain','footer_color','Aurora Curtain Footer','▰',true),
  ('footer-dust-devil','footer_color','Dust Devil Footer','▰',true),
  ('footer-tadpole-swim','footer_color','Tadpole Swim Footer','▰',true),
  ('footer-cloud-shadow','footer_color','Cloud Shadow Footer','▰',true),
  ('footer-gemstone-facets','footer_color','Gemstone Facets Footer','▰',true),
  ('footer-heron-wade','footer_color','Heron Wade Footer','▰',true);

insert into public.bf_cosmetic_catalog(key,kind,name,symbol,exclusive)
select key,kind,name,symbol,false from bf_more_card_cosmetics
on conflict(key) do nothing;

do $verify$
begin
  if (select count(*) from bf_more_card_cosmetics where kind='border') <> 50
    or (select count(*) from bf_more_card_cosmetics where kind='border' and animated) <> 25
    or (select count(*) from bf_more_card_cosmetics where kind='footer_color') <> 40
    or (select count(*) from bf_more_card_cosmetics where kind='footer_color' and animated) <> 20
  then
    raise exception 'Incorrect additional cosmetic counts';
  end if;
  if exists (
    select 1 from bf_more_card_cosmetics expected
    left join public.bf_cosmetic_catalog actual on actual.key=expected.key
    where actual.key is null or actual.kind<>expected.kind or actual.name<>expected.name or actual.exclusive
  ) then
    raise exception 'Additional cosmetic missing or conflicting with existing catalog';
  end if;
end
$verify$;

commit;
