begin;
-- Additive catalog expansion: existing inventory/assignments and exploration
-- bonus probabilities remain unchanged. New items use the existing award pool.
insert into public.bf_cosmetic_catalog(key,kind,name,symbol)
select key,'border',initcap(replace(key,'-',' ')),key
from unnest(array[
 'rocks','fire','galaxy-stars','clouds','ocean-waves','ice-crystals',
 'picket-fence','chainmail','silver','hearts','volcanic-stone','sunflowers',
 'blazing-fire','rolling-waves','storm-clouds','crystal-shimmer','electric-storm',
 'meteor-shower','cosmic-drift','beating-hearts','molten-gold','silver-shine',
 'enchanted-vines','northern-lights'
]) key
on conflict(key) do nothing;

insert into public.bf_cosmetic_catalog(key,kind,name,symbol)
select key,'sticker',initcap(replace(key,'-',' ')),key
from unnest(array[
 'knife','sparkles','dog-face','cat-face','fox-face','bear-face','rabbit-face',
 'owl-face','panda-face','frog-face','turtle-face','butterfly','bee','whale',
 'octopus','dolphin','raindrop','cloud','sun','snowflake','flame','mountain',
 'rainbow-symbol','anchor','crown','diamond','shield','sword','feather','clover',
 'flag-checkered','flag-rainbow','flag-ocean','flag-sunrise','flag-forest',
 'flag-us','flag-uk','flag-japan','flag-brazil','flag-canada'
]) key
on conflict(key) do nothing;

insert into public.bf_cosmetic_catalog(key,kind,name,symbol)
select 'name-'||key,'name_color',initcap(replace(key,'-',' ')),key
from unnest(array[
 'neon-green','lemon-yellow','sunshine-yellow','golden-yellow',
 'sky-blue','azure','royal-blue','cobalt','navy','midnight-blue','cyan','aqua',
 'ice-blue','mint','lime','emerald','pine','olive','sea-green','forest-green',
 'scarlet','crimson','cherry','rose-red','burgundy','coral-red','peach',
 'lavender','violet','magenta','hot-pink','white',
 'animated-neon','animated-ocean','animated-forest','animated-flame',
 'animated-rainbow','animated-galaxy','animated-gold','animated-ice',
 'animated-sunset','animated-candy'
]) key
on conflict(key) do nothing;
commit;
