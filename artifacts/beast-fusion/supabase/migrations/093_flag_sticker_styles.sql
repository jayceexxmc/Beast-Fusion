begin;

-- Add flag stickers to the existing reusable cosmetic catalog. Existing
-- inventory and style reward probabilities are unchanged.
insert into public.bf_cosmetic_catalog(key,kind,name,symbol)
select key,'sticker',initcap(replace(key,'-',' ')),key
from unnest(array[
  'flag-france','flag-germany','flag-italy','flag-spain','flag-mexico',
  'flag-australia','flag-india','flag-south-korea','flag-ukraine',
  'flag-pride-progress','flag-trans-pride','flag-nonbinary-pride','flag-earth'
]) key
on conflict(key) do nothing;

commit;
