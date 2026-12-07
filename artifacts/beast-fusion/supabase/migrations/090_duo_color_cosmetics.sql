begin;

-- 17 striped, 17 spotted, and 16 split-tone paired-color styles.
-- Each design is catalogued as both a reusable card border and a name color.
with styles(pattern, style_key, title, symbol) as (
  values
    ('stripe','ember-current','Striped · Ember Current','▥'),
    ('stripe','rose-gold','Striped · Rose Gold','▥'),
    ('stripe','cobalt-citrus','Striped · Cobalt Citrus','▥'),
    ('stripe','violet-tide','Striped · Violet Tide','▥'),
    ('stripe','forest-sunset','Striped · Forest Sunset','▥'),
    ('stripe','ink-ice','Striped · Ink Ice','▥'),
    ('stripe','coral-berry','Striped · Coral Berry','▥'),
    ('stripe','silver-lime','Striped · Silver Lime','▥'),
    ('stripe','orchid-ocean','Striped · Orchid Ocean','▥'),
    ('stripe','ruby-smoke','Striped · Ruby Smoke','▥'),
    ('stripe','honey-slate','Striped · Honey Slate','▥'),
    ('stripe','peach-emerald','Striped · Peach Emerald','▥'),
    ('stripe','sapphire-flame','Striped · Sapphire Flame','▥'),
    ('stripe','mint-cocoa','Striped · Mint Cocoa','▥'),
    ('stripe','teal-lilac','Striped · Teal Lilac','▥'),
    ('stripe','plum-copper','Striped · Plum Copper','▥'),
    ('stripe','snow-scarlet','Striped · Snow Scarlet','▥'),
    ('spots','strawberry-vanilla','Spotted · Strawberry Vanilla','●'),
    ('spots','sea-glass-copper','Spotted · Sea Glass Copper','●'),
    ('spots','lemon-berry','Spotted · Lemon Berry','●'),
    ('spots','cloudberry-moss','Spotted · Cloudberry Moss','●'),
    ('spots','tiger-moon','Spotted · Tiger Moon','●'),
    ('spots','peacock-ivory','Spotted · Peacock Ivory','●'),
    ('spots','rose-ink','Spotted · Rose Ink','●'),
    ('spots','sunflower-navy','Spotted · Sunflower Navy','●'),
    ('spots','jungle-orange','Spotted · Jungle Orange','●'),
    ('spots','lavender-lemon','Spotted · Lavender Lemon','●'),
    ('spots','poppy-slate','Spotted · Poppy Slate','●'),
    ('spots','turquoise-maroon','Spotted · Turquoise Maroon','●'),
    ('spots','plum-mint','Spotted · Plum Mint','●'),
    ('spots','opal-plum','Spotted · Opal Plum','●'),
    ('spots','melon-charcoal','Spotted · Melon Charcoal','●'),
    ('spots','gold-forest','Spotted · Gold Forest','●'),
    ('spots','iceberry-indigo','Spotted · Iceberry Indigo','●'),
    ('half','sunset-seafoam','Split · Sunset Seafoam','◧'),
    ('half','ice-flame','Split · Ice Flame','◧'),
    ('half','onyx-citrine','Split · Onyx Citrine','◧'),
    ('half','lavender-evergreen','Split · Lavender Evergreen','◧'),
    ('half','burgundy-blush','Split · Burgundy Blush','◧'),
    ('half','cobalt-gold','Split · Cobalt Gold','◧'),
    ('half','cloud-shadow','Split · Cloud Shadow','◧'),
    ('half','mint-rose','Split · Mint Rose','◧'),
    ('half','ocean-pumpkin','Split · Ocean Pumpkin','◧'),
    ('half','amethyst-snow','Split · Amethyst Snow','◧'),
    ('half','fern-coral','Split · Fern Coral','◧'),
    ('half','ruby-ivory','Split · Ruby Ivory','◧'),
    ('half','neon-indigo','Split · Neon Indigo','◧'),
    ('half','bronze-cyan','Split · Bronze Cyan','◧'),
    ('half','black-white','Split · Black and White','◧'),
    ('half','plum-chartreuse','Split · Plum Chartreuse','◧')
)
insert into public.bf_cosmetic_catalog(key, kind, name, symbol)
select 'duo-' || pattern || '-' || style_key, 'border', title, symbol
from styles
union all
select 'name-duo-' || pattern || '-' || style_key, 'name_color', title || ' Name', symbol
from styles
on conflict (key) do nothing;

commit;
