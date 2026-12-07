begin;

-- New personal-card styles only: no avatar changes and no gameplay effects.
create temporary table bf_new_card_cosmetics (
  key text primary key, kind text not null, name text not null,
  symbol text not null, animated boolean not null
) on commit drop;

insert into bf_new_card_cosmetics(key,kind,name,symbol,animated) values
  ('granite-fleck','border','Granite Fleck','◇',false),
  ('birch-bark','border','Birch Bark','◇',false),
  ('tiger-stripe','border','Tiger Stripe','◇',false),
  ('zebra-stripe','border','Zebra Stripe','◇',false),
  ('giraffe-patch','border','Giraffe Patch','◇',false),
  ('peacock-eye','border','Peacock Eye','◇',false),
  ('snakeskin-diamond','border','Snakeskin Diamond','◇',false),
  ('tortoiseshell','border','Tortoiseshell','◇',false),
  ('honeycomb-gold','border','Honeycomb Gold','◇',false),
  ('lattice-trellis','border','Lattice Trellis','◇',false),
  ('greek-key','border','Greek Key','◇',false),
  ('houndstooth','border','Houndstooth','◇',false),
  ('tartan-weave','border','Tartan Weave','◇',false),
  ('herringbone','border','Herringbone','◇',false),
  ('basketweave','border','Basketweave','◇',false),
  ('terrazzo','border','Terrazzo','◇',false),
  ('malachite-bands','border','Malachite Bands','◇',false),
  ('lapis-flecks','border','Lapis Flecks','◇',false),
  ('agate-rings','border','Agate Rings','◇',false),
  ('pearl-string','border','Pearl String','◇',false),
  ('rope-knot','border','Rope Knot','◇',false),
  ('riveted-iron','border','Riveted Iron','◇',false),
  ('brushed-titanium','border','Brushed Titanium','◇',false),
  ('verdigris','border','Verdigris','◇',false),
  ('rose-gold-filigree','border','Rose Gold Filigree','◇',false),
  ('sandstone-strata','border','Sandstone Strata','◇',false),
  ('coral-polyps','border','Coral Polyps','◇',false),
  ('cactus-spines','border','Cactus Spines','◇',false),
  ('lily-pad','border','Lily Pad','◇',false),
  ('autumn-leaves','border','Autumn Leaves','◇',false),
  ('plasma-arc','border','Plasma Arc','◇',true),
  ('ocean-foam','border','Ocean Foam','◇',true),
  ('drifting-pollen','border','Drifting Pollen','◇',true),
  ('ember-sparks','border','Ember Sparks','◇',true),
  ('glacier-glint','border','Glacier Glint','◇',true),
  ('rainbow-sweep','border','Rainbow Sweep','◇',true),
  ('sonar-pulse','border','Sonar Pulse','◇',true),
  ('honey-flow','border','Honey Flow','◇',true),
  ('marching-ants','border','Marching Ants','◇',true),
  ('tiger-prowl','border','Tiger Prowl','◇',true),
  ('bubble-stream','border','Bubble Stream','◇',true),
  ('meteor-belt','border','Meteor Belt','◇',true),
  ('sandstorm','border','Sandstorm','◇',true),
  ('firefly-swarm','border','Firefly Swarm','◇',true),
  ('frost-creep','border','Frost Creep','◇',true),
  ('opal-fire','border','Opal Fire','◇',true),
  ('river-current','border','River Current','◇',true),
  ('cherry-blossom-wind','border','Cherry Blossom Wind','◇',true),
  ('magma-veins','border','Magma Veins','◇',true),
  ('comet-tail-rain','border','Comet Tail Rain','◇',true),
  ('footer-basalt-columns','footer_color','Basalt Columns Footer','▰',false),
  ('footer-woodgrain-walnut','footer_color','Woodgrain Walnut Footer','▰',false),
  ('footer-tartan-highland','footer_color','Tartan Highland Footer','▰',false),
  ('footer-herringbone-slate','footer_color','Herringbone Slate Footer','▰',false),
  ('footer-leopard-rosette','footer_color','Leopard Rosette Footer','▰',false),
  ('footer-pine-needles','footer_color','Pine Needles Footer','▰',false),
  ('footer-art-deco-fans','footer_color','Art Deco Fans Footer','▰',false),
  ('footer-cracked-earth','footer_color','Cracked Earth Footer','▰',false),
  ('footer-circuit-trace','footer_color','Circuit Trace Footer','▰',false),
  ('footer-sashiko-stitch','footer_color','Sashiko Stitch Footer','▰',false),
  ('footer-drifting-snow','footer_color','Drifting Snow Footer','▰',true),
  ('footer-rising-bubbles','footer_color','Rising Bubbles Footer','▰',true),
  ('footer-falling-leaves','footer_color','Falling Leaves Footer','▰',true),
  ('footer-firefly-meadow','footer_color','Firefly Meadow Footer','▰',true),
  ('footer-starfield-drift','footer_color','Starfield Drift Footer','▰',true),
  ('footer-rain-streaks','footer_color','Rain Streaks Footer','▰',true),
  ('footer-ember-rise','footer_color','Ember Rise Footer','▰',true),
  ('footer-scanline-glow','footer_color','Scanline Glow Footer','▰',true),
  ('footer-marching-chevrons','footer_color','Marching Chevrons Footer','▰',true),
  ('footer-rolling-dunes','footer_color','Rolling Dunes Footer','▰',true),
  ('footer-kelp-sway','footer_color','Kelp Sway Footer','▰',true),
  ('footer-plaid-glide','footer_color','Plaid Glide Footer','▰',true),
  ('footer-honey-drip','footer_color','Honey Drip Footer','▰',true),
  ('footer-polka-parade','footer_color','Polka Parade Footer','▰',true),
  ('footer-rainbow-ribbon','footer_color','Rainbow Ribbon Footer','▰',true),
  ('footer-lava-lamp','footer_color','Lava Lamp Footer','▰',true),
  ('footer-sakura-wind','footer_color','Sakura Wind Footer','▰',true),
  ('footer-meteor-trails','footer_color','Meteor Trails Footer','▰',true),
  ('footer-ripple-pond','footer_color','Ripple Pond Footer','▰',true),
  ('footer-quartz-glint','footer_color','Quartz Glint Footer','▰',true);

insert into public.bf_cosmetic_catalog(key,kind,name,symbol,exclusive)
select key,kind,name,symbol,false from bf_new_card_cosmetics
on conflict(key) do nothing;

do $verify$
begin
  if (select count(*) from bf_new_card_cosmetics where kind='border') <> 50
    or (select count(*) from bf_new_card_cosmetics where kind='footer_color') <> 30
    or (select count(*) from bf_new_card_cosmetics where kind='border' and animated) <> 20
    or (select count(*) from bf_new_card_cosmetics where kind='footer_color' and animated) <> 20
  then
    raise exception 'Incorrect card cosmetic expansion counts';
  end if;
  if exists (
    select 1 from bf_new_card_cosmetics expected
    left join public.bf_cosmetic_catalog actual on actual.key=expected.key
    where actual.key is null or actual.kind<>expected.kind or actual.name<>expected.name
  ) then
    raise exception 'A new card cosmetic is missing or conflicts with an existing style';
  end if;
end
$verify$;

commit;
