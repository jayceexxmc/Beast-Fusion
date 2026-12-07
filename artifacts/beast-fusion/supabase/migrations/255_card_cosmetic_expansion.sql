begin;

alter table public.bf_cosmetic_catalog
  drop constraint if exists bf_cosmetic_catalog_kind_check;
alter table public.bf_cosmetic_catalog
  add constraint bf_cosmetic_catalog_kind_check
  check(kind in('border','sticker','name_color','name_outline','footer_color'));

alter table public.bf_cosmetic_items
  drop constraint if exists bf_cosmetic_items_kind_check;
alter table public.bf_cosmetic_items
  add constraint bf_cosmetic_items_kind_check
  check(kind in('border','sticker','name_color','name_outline','footer_color'));

insert into public.bf_cosmetic_catalog(key,kind,name,symbol) values
 ('zig-zag','border','Zig-Zag','〽️'),
 ('swirly','border','Swirly','🌀'),
 ('braided','border','Braided','🪢'),
 ('jagged','border','Jagged','⚡'),
 ('concave','border','Concave Waves','🌊'),
 ('squiggly','border','Squiggly','〰️'),
 ('curvy','border','Curvy','➰'),
 ('name-cyan','name_color','Arctic Cyan','🩵'),
 ('name-lime','name_color','Electric Lime','🟢'),
 ('name-coral','name_color','Coral','🪸'),
 ('name-lavender','name_color','Lavender','🪻'),
 ('name-mint','name_color','Mint','🌱'),
 ('name-bronze','name_color','Bronze','🟤'),
 ('name-white','name_color','Snow White','⚪'),
 ('name-magenta','name_color','Magenta','💗'),
 ('outline-black','name_outline','Black Name Outline','⬛'),
 ('outline-white','name_outline','White Name Outline','⬜'),
 ('footer-emerald','footer_color','Emerald Card Footer','🟩'),
 ('footer-crimson','footer_color','Crimson Card Footer','🟥'),
 ('footer-cobalt','footer_color','Cobalt Card Footer','🟦'),
 ('footer-amethyst','footer_color','Amethyst Card Footer','🟪'),
 ('footer-sunset','footer_color','Sunset Card Footer','🟧'),
 ('footer-obsidian','footer_color','Obsidian Card Footer','⬛'),
 ('footer-rose','footer_color','Rose Card Footer','🌹')
on conflict(key) do nothing;

notify pgrst,'reload schema';
commit;
