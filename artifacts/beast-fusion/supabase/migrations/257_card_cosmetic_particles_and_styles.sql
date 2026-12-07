begin;

alter table public.bf_cosmetic_catalog
  drop constraint if exists bf_cosmetic_catalog_kind_check;
alter table public.bf_cosmetic_catalog
  add constraint bf_cosmetic_catalog_kind_check
  check(kind in('border','sticker','name_color','name_outline','footer_color','particle'));

alter table public.bf_cosmetic_items
  drop constraint if exists bf_cosmetic_items_kind_check;
alter table public.bf_cosmetic_items
  add constraint bf_cosmetic_items_kind_check
  check(kind in('border','sticker','name_color','name_outline','footer_color','particle'));

insert into public.bf_cosmetic_catalog(key,kind,name,symbol) values
  ('topographic','border','Topographic Lines','⌁'),
  ('fossil','border','Fossil Imprint','◇'),
  ('stained-glass','border','Stained Glass','◈'),
  ('reef','border','Coral Reef','⌇'),
  ('feathered','border','Feathered','⋰'),
  ('rune-carved','border','Rune-Carved','⌗'),
  ('mosaic','border','Mosaic Tiles','▦'),
  ('thorned-vine','border','Thorned Vine','⌘'),
  ('aurora-ribbons','border','Aurora Ribbons','≈'),
  ('copper-current','border','Copper Current','≋'),
  ('starlit-circuit','border','Starlit Circuit','✧'),
  ('footer-glacier','footer_color','Glacier Card Footer','▰'),
  ('footer-copper','footer_color','Copper Card Footer','◧'),
  ('footer-lagoon','footer_color','Lagoon Card Footer','◉'),
  ('footer-plum','footer_color','Plum Card Footer','◆'),
  ('footer-aurora','footer_color','Aurora Flow Footer','✧'),
  ('footer-prism','footer_color','Prism Flow Footer','◇'),
  ('footer-ember','footer_color','Ember Glow Footer','◈'),
  ('particles-starlight','particle','Starlight Motes','✦'),
  ('particles-embers','particle','Ember Drift','⋆'),
  ('particles-bubbles','particle','Ocean Bubbles','○'),
  ('particles-fireflies','particle','Forest Fireflies','·')
on conflict(key) do nothing;

notify pgrst,'reload schema';
commit;
