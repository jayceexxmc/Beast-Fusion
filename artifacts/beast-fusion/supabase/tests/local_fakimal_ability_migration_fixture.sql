\set ON_ERROR_STOP on
insert into auth.users(id, email, raw_user_meta_data)
values (
  '70200000-0000-0000-0000-000000000001',
  'fakimal-unique-abilities@game.test',
  '{"username":"Fakimal Ability Test"}'
)
on conflict(id) do nothing;
select set_config('request.jwt.claim.sub', '70200000-0000-0000-0000-000000000001', false);
insert into public.bf_fakimal_catalog(
  name, element, power, rarity, complex_ability_id, created_by, create_request
) values
  ('Krenshaw','Air',4,'common','heavy','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Abyssmalrus','Water',4,'common','soar','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Magctopus','Earth',4,'common','consumer','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Aethyrdrift','Air',4,'common','massive','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Zephyrax','Air',4,'common','hoard','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Tentaviathan','Water',4,'common','sprayer','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Phasmos','Earth',4,'common','grouper','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Bootemis','Earth',4,'common','brooder','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Aurex','Air',4,'common','crusher','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Lunarch','Earth',4,'common','mimicry','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('K''ameos','Water',4,'common','autotomy','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Maskolo','Earth',4,'common','devour','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Neon Gulper','Water',4,'common','nullified','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Owlyniun','Air',4,'common','pack_leader','70200000-0000-0000-0000-000000000001',gen_random_uuid());
