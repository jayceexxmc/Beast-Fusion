begin;
set local lock_timeout='5s';

with mapped(id, scientific_name, common_name) as (
  values
    ('0b51257f-7931-4645-8f47-6b5a03f3e0aa'::uuid, 'Chiasmocleis hudsoni', 'Hudson''s Humming Frog'),
    ('167aaab0-cc96-476e-b566-14e7fb0c7b55'::uuid, 'Melanophryniscus dorsalis', 'Red-belly Toad'),
    ('37f34084-a8e8-4d96-abc2-aca2fa580759'::uuid, 'Caragobius burmanicus', 'Burmese Geel Goby'),
    ('3828f755-fc9a-46aa-bb79-ec1be2f22cab'::uuid, 'Pseudotropheus socolofi', 'Pindani'),
    ('4f7626d8-916d-4393-b69b-cebe1553ff30'::uuid, 'Microhyla annamensis', 'Vietnam Rice Frog'),
    ('5642faeb-159f-4217-bf87-45aecdb11eda'::uuid, 'Pseudotropheus elongatus', 'Elongate Mbuna'),
    ('65726f65-309a-48a6-a1b3-378ff8976990'::uuid, 'Pseudotropheus cyaneus', 'Cyan Hap'),
    ('818ee7fb-e0b3-4c1f-89cc-a1adcca7ea28'::uuid, 'Malapterurus microstoma', 'Smallmouth Electric Catfish'),
    ('8cef49a1-7576-4783-afbc-94f4d28d7cc7'::uuid, 'Microhyla perparva', 'Labang Forest Rice Frog'),
    ('92c2d41c-edff-4cf6-a199-e199a8591840'::uuid, 'Microhyla nanapollexa', 'No-Thumb Pygmy Frog'),
    ('bf39f0e6-a89b-41c5-a5b1-b3f7d821562a'::uuid, 'Hypsophrys nematopus', 'Poor Man''s Tropheus'),
    ('d3292562-a2c7-4e53-9ee9-f30eb7de9e8f'::uuid, 'Microhyla fusca', 'Brown Rice Frog'),
    ('dc24277c-2547-4774-8681-8584fc3c64d0'::uuid, 'Cnemaspis koehleri', 'Koehler''s Gecko'),
    ('e3aad6a7-753d-4cfa-9e40-de26b482101b'::uuid, 'Gallirallus sharpei', 'Sharpe''s Rail'),
    ('e53e61da-dedd-4118-ba35-b68289d298fd'::uuid, 'Buteo poecilochrous', 'Puna Hawk'),
    ('f02116bc-d231-49bf-b147-e9a2f362cbe2'::uuid, 'Tridentiger nudicervicus', 'Bare-Naped Goby'),
    ('f5be6393-1a79-4fa2-9aea-2f66c3e8912c'::uuid, 'Myaka myaka', 'Myaka'),
    ('f613307e-f584-4cfe-8c11-f5cbac5e6ce7'::uuid, 'Pseudotropheus demasoni', 'Demasoni Cichlid'),
    ('fafa11c3-e8fd-497f-ad88-a918606844d3'::uuid, 'Alcolapia grahami', 'Lake Magadi Tilapia')
),
eligible as (
  select m.*
  from mapped m
  where not exists (
    select 1
    from public.bf_animal_catalog existing
    where lower(trim(existing.name))=lower(trim(m.common_name))
      and existing.id<>m.id
  )
)
update public.bf_shared_defaults d
set name=e.common_name
from eligible e
where d.identity='animal:'||e.id::text
  and d.name=e.scientific_name;

with mapped(id, scientific_name, common_name) as (
  values
    ('0b51257f-7931-4645-8f47-6b5a03f3e0aa'::uuid, 'Chiasmocleis hudsoni', 'Hudson''s Humming Frog'),
    ('167aaab0-cc96-476e-b566-14e7fb0c7b55'::uuid, 'Melanophryniscus dorsalis', 'Red-belly Toad'),
    ('37f34084-a8e8-4d96-abc2-aca2fa580759'::uuid, 'Caragobius burmanicus', 'Burmese Geel Goby'),
    ('3828f755-fc9a-46aa-bb79-ec1be2f22cab'::uuid, 'Pseudotropheus socolofi', 'Pindani'),
    ('4f7626d8-916d-4393-b69b-cebe1553ff30'::uuid, 'Microhyla annamensis', 'Vietnam Rice Frog'),
    ('5642faeb-159f-4217-bf87-45aecdb11eda'::uuid, 'Pseudotropheus elongatus', 'Elongate Mbuna'),
    ('65726f65-309a-48a6-a1b3-378ff8976990'::uuid, 'Pseudotropheus cyaneus', 'Cyan Hap'),
    ('818ee7fb-e0b3-4c1f-89cc-a1adcca7ea28'::uuid, 'Malapterurus microstoma', 'Smallmouth Electric Catfish'),
    ('8cef49a1-7576-4783-afbc-94f4d28d7cc7'::uuid, 'Microhyla perparva', 'Labang Forest Rice Frog'),
    ('92c2d41c-edff-4cf6-a199-e199a8591840'::uuid, 'Microhyla nanapollexa', 'No-Thumb Pygmy Frog'),
    ('bf39f0e6-a89b-41c5-a5b1-b3f7d821562a'::uuid, 'Hypsophrys nematopus', 'Poor Man''s Tropheus'),
    ('d3292562-a2c7-4e53-9ee9-f30eb7de9e8f'::uuid, 'Microhyla fusca', 'Brown Rice Frog'),
    ('dc24277c-2547-4774-8681-8584fc3c64d0'::uuid, 'Cnemaspis koehleri', 'Koehler''s Gecko'),
    ('e3aad6a7-753d-4cfa-9e40-de26b482101b'::uuid, 'Gallirallus sharpei', 'Sharpe''s Rail'),
    ('e53e61da-dedd-4118-ba35-b68289d298fd'::uuid, 'Buteo poecilochrous', 'Puna Hawk'),
    ('f02116bc-d231-49bf-b147-e9a2f362cbe2'::uuid, 'Tridentiger nudicervicus', 'Bare-Naped Goby'),
    ('f5be6393-1a79-4fa2-9aea-2f66c3e8912c'::uuid, 'Myaka myaka', 'Myaka'),
    ('f613307e-f584-4cfe-8c11-f5cbac5e6ce7'::uuid, 'Pseudotropheus demasoni', 'Demasoni Cichlid'),
    ('fafa11c3-e8fd-497f-ad88-a918606844d3'::uuid, 'Alcolapia grahami', 'Lake Magadi Tilapia')
),
eligible as (
  select m.*
  from mapped m
  where not exists (
    select 1
    from public.bf_animal_catalog existing
    where lower(trim(existing.name))=lower(trim(m.common_name))
      and existing.id<>m.id
  )
)
update public.cards c
set name=e.common_name,
    shared_name=case when c.shared_name=e.scientific_name then e.common_name else c.shared_name end
from eligible e
where c.category::text='Animal'
  and c.source_catalog_id=e.id
  and c.name=e.scientific_name;

with mapped(id, scientific_name, common_name) as (
  values
    ('0b51257f-7931-4645-8f47-6b5a03f3e0aa'::uuid, 'Chiasmocleis hudsoni', 'Hudson''s Humming Frog'),
    ('167aaab0-cc96-476e-b566-14e7fb0c7b55'::uuid, 'Melanophryniscus dorsalis', 'Red-belly Toad'),
    ('37f34084-a8e8-4d96-abc2-aca2fa580759'::uuid, 'Caragobius burmanicus', 'Burmese Geel Goby'),
    ('3828f755-fc9a-46aa-bb79-ec1be2f22cab'::uuid, 'Pseudotropheus socolofi', 'Pindani'),
    ('4f7626d8-916d-4393-b69b-cebe1553ff30'::uuid, 'Microhyla annamensis', 'Vietnam Rice Frog'),
    ('5642faeb-159f-4217-bf87-45aecdb11eda'::uuid, 'Pseudotropheus elongatus', 'Elongate Mbuna'),
    ('65726f65-309a-48a6-a1b3-378ff8976990'::uuid, 'Pseudotropheus cyaneus', 'Cyan Hap'),
    ('818ee7fb-e0b3-4c1f-89cc-a1adcca7ea28'::uuid, 'Malapterurus microstoma', 'Smallmouth Electric Catfish'),
    ('8cef49a1-7576-4783-afbc-94f4d28d7cc7'::uuid, 'Microhyla perparva', 'Labang Forest Rice Frog'),
    ('92c2d41c-edff-4cf6-a199-e199a8591840'::uuid, 'Microhyla nanapollexa', 'No-Thumb Pygmy Frog'),
    ('bf39f0e6-a89b-41c5-a5b1-b3f7d821562a'::uuid, 'Hypsophrys nematopus', 'Poor Man''s Tropheus'),
    ('d3292562-a2c7-4e53-9ee9-f30eb7de9e8f'::uuid, 'Microhyla fusca', 'Brown Rice Frog'),
    ('dc24277c-2547-4774-8681-8584fc3c64d0'::uuid, 'Cnemaspis koehleri', 'Koehler''s Gecko'),
    ('e3aad6a7-753d-4cfa-9e40-de26b482101b'::uuid, 'Gallirallus sharpei', 'Sharpe''s Rail'),
    ('e53e61da-dedd-4118-ba35-b68289d298fd'::uuid, 'Buteo poecilochrous', 'Puna Hawk'),
    ('f02116bc-d231-49bf-b147-e9a2f362cbe2'::uuid, 'Tridentiger nudicervicus', 'Bare-Naped Goby'),
    ('f5be6393-1a79-4fa2-9aea-2f66c3e8912c'::uuid, 'Myaka myaka', 'Myaka'),
    ('f613307e-f584-4cfe-8c11-f5cbac5e6ce7'::uuid, 'Pseudotropheus demasoni', 'Demasoni Cichlid'),
    ('fafa11c3-e8fd-497f-ad88-a918606844d3'::uuid, 'Alcolapia grahami', 'Lake Magadi Tilapia')
)
update public.bf_animal_catalog a
set name=m.common_name
from mapped m
where a.id=m.id
  and a.name=m.scientific_name
  and a.scientific_name=m.scientific_name
  and not exists (
    select 1
    from public.bf_animal_catalog existing
    where lower(trim(existing.name))=lower(trim(m.common_name))
      and existing.id<>m.id
  );

notify pgrst,'reload schema';
commit;
