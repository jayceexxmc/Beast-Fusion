begin;

insert into public.bf_cosmetic_catalog(key,kind,name,symbol) values
  ('footer-arctic-blue','footer_color','Arctic Blue Footer','🧊'),
  ('footer-pomegranate','footer_color','Pomegranate Footer','🍎'),
  ('footer-limestone','footer_color','Limestone Footer','🪨'),
  ('footer-jade','footer_color','Jade Footer','🟢'),
  ('footer-smoky-lilac','footer_color','Smoky Lilac Footer','🪻'),
  ('footer-cherrywood','footer_color','Cherrywood Footer','🪵'),
  ('footer-midnight-teal','footer_color','Midnight Teal Footer','🌑'),

  ('footer-dots-pearl','footer_color','Pearl Dot Pattern Footer','⚪'),
  ('footer-dots-copper','footer_color','Copper Dot Pattern Footer','🟠'),
  ('footer-dots-sky','footer_color','Sky Dot Pattern Footer','🔹'),
  ('footer-dots-rose','footer_color','Rose Dot Pattern Footer','🌸'),
  ('footer-dots-violet','footer_color','Violet Dot Pattern Footer','🟣'),

  ('footer-chevron','footer_color','Chevron Pattern Footer','⌃'),
  ('footer-diamond-grid','footer_color','Diamond Grid Footer','◇'),
  ('footer-wave-lines','footer_color','Wave Lines Footer','〰️'),
  ('footer-honeycomb','footer_color','Honeycomb Footer','⬡'),
  ('footer-starburst','footer_color','Starburst Footer','✴️'),
  ('footer-floral','footer_color','Floral Weave Footer','❀'),
  ('footer-stained-glass','footer_color','Stained Glass Footer','🪟'),
  ('footer-mosaic','footer_color','Mosaic Tile Footer','▦'),

  ('footer-frost-flow','footer_color','Frost Flow Footer','❄️'),
  ('footer-volcanic-flow','footer_color','Volcanic Flow Footer','🌋'),
  ('footer-solar-drift','footer_color','Solar Drift Footer','☀️'),
  ('footer-deep-current','footer_color','Deep Current Footer','🌊'),
  ('footer-prismatic-surge','footer_color','Prismatic Surge Footer','🌈'),

  ('footer-tropical-spectrum','footer_color','Tropical Spectrum Footer','🌴'),
  ('footer-candy-ribbon','footer_color','Candy Ribbon Footer','🍬'),
  ('footer-meteoric','footer_color','Meteoric Spectrum Footer','☄️'),
  ('footer-bloom-gradient','footer_color','Bloom Gradient Footer','🌺'),
  ('footer-reef-spectrum','footer_color','Reef Spectrum Footer','🪸')
on conflict(key) do nothing;

do $assert_footer_cosmetics$
declare
  added_count integer;
begin
  select count(*) into added_count
  from public.bf_cosmetic_catalog
  where key in (
    'footer-arctic-blue','footer-pomegranate','footer-limestone','footer-jade',
    'footer-smoky-lilac','footer-cherrywood','footer-midnight-teal',
    'footer-dots-pearl','footer-dots-copper','footer-dots-sky','footer-dots-rose','footer-dots-violet',
    'footer-chevron','footer-diamond-grid','footer-wave-lines','footer-honeycomb',
    'footer-starburst','footer-floral','footer-stained-glass','footer-mosaic',
    'footer-frost-flow','footer-volcanic-flow','footer-solar-drift','footer-deep-current','footer-prismatic-surge',
    'footer-tropical-spectrum','footer-candy-ribbon','footer-meteoric','footer-bloom-gradient','footer-reef-spectrum'
  ) and kind='footer_color';
  if added_count<>30 then
    raise exception 'Expected 30 new footer cosmetics, found %',added_count;
  end if;
end
$assert_footer_cosmetics$;

notify pgrst,'reload schema';
commit;
