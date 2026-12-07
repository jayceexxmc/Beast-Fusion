begin;
set local lock_timeout='5s';
set local statement_timeout='120s';
set local bf.complex_ability_migration='on';

insert into public.bf_complex_ability_catalog(id,name,description,deck_limit,lane_limit,sort_order) values
('shell','Shell','At the end of each turn when no lane factor or enemy ability targeted this card, gain 1–2 Power.',null,null,58),
('thick_skin','Thick Skin','Reduce Power damage dealt to allied cards in this lane by 1. Gain +1 Power on turns this reduces damage.',null,null,59),
('intimidate','Intimidate','When revealed, the highest-Power enemy card in this lane loses 2–4 Power.',null,null,60),
('pack_hunter','Pack Hunter','Gain +2 Power for every other allied Pack Hunter in this lane.',null,null,61),
('lone_hunter','Lone Hunter','Gain +4–8 Power if this is the only card in its lane.',null,null,62),
('colony','Colony','When revealed, gain +1 Power for every allied card on the board.',null,null,63),
('alpha','Alpha','Other allied cards in this lane gain +1 Power while this card has the highest Power on your side.',null,null,64),
('ambush','Ambush','If revealed after an enemy card in this lane, deal 2–4 Power damage to that enemy card.',null,null,65),
('pursuit','Pursuit','When an enemy card moves out of this lane, gain +3 Power. On your next turn, you may move this card to that lane if possible.',null,null,66),
('scavenge','Scavenge','When an enemy card is destroyed anywhere on the board, gain 1–2 Power.',null,null,67),
('camouflage','Camouflage','The first enemy ability that would target this card each turn fails.',null,null,68),
('escape_artist','Escape Artist','The first time this card would be destroyed, move it to a random open slot in another lane instead.',null,null,69),
('regenerate','Regenerate','The first time this card is destroyed, return it to your hand with its Base Power.',null,null,70),
('venomous','Venomous','When revealed, choose a random enemy card in this lane. At the end of every turn, it loses 1–2 Power.',null,null,71),
('toxic','Toxic','Whenever an enemy card in this lane loses Power, it loses 1 additional Power.',null,null,72),
('sting','Sting','When revealed, deal 1–3 Power damage to a random enemy card in this lane.',null,null,73),
('agile','Agile','This card costs no play actions. Limit 2 per deck.',2,null,74),
('migratory','Migratory','At the end of every turn, move to the lane where your side has the lowest total Power, if possible. Gain +1 Power whenever this card moves.',null,null,75),
('territorial','Territorial','Gain +2 Power whenever an enemy card enters this lane.',null,null,76),
('trample','Trample','When revealed, every enemy card in this lane loses 1 Power.',null,null,77),
('massive','Massive','Gain +3 Power if played on Turn 5 or later.',null,null,78),
('heavy','Heavy','Gain +5 Power, but this card cannot move between lanes.',null,null,79),
('soar','Soar','On your next turn, you may move one allied card from this lane to another lane.',null,null,80),
('dive','Dive','When this card moves into a lane containing an enemy card, gain +2 Power.',null,null,81),
('inflate','Inflate','Whenever an enemy ability would target this card, gain +3 Power instead.',null,null,82),
('play_dead','Play Dead','The first time this card would be destroyed, set its Power to 0 instead. At the end of each later turn, gain +3 Power.',null,null,83),
('zap','Zap','When revealed, a random enemy card in this lane loses 1–4 Power.',null,null,84),
('echolocation','Echolocation','When revealed, reveal a random unrevealed enemy card on the board and nullify its ability.',null,null,85),
('lickback','LickBack','When this card is destroyed or permanently loses Power, deal 2 Power damage to a random enemy card in this lane.',null,null,86)
on conflict (id) do update set
  name=excluded.name, description=excluded.description, deck_limit=excluded.deck_limit,
  lane_limit=excluded.lane_limit, sort_order=excluded.sort_order;

create or replace function public.bf_complex_animal_ability(p_name text,p_species text,p_scientific_name text default null)
returns text
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
declare
  traits text:=lower(concat_ws(' ',p_name,p_species,p_scientific_name));
  chosen text;
begin
  chosen:=case
    when traits ~ '(opossum|hognose|death-feigning beetle|european adder)' then 'play_dead'
    when traits ~ '(pufferfish|porcupinefish|balloon frog|frilled lizard)' then 'inflate'
    when traits ~ '(porcupine|hedgehog|thorny devil|lionfish|stingray)' then 'lickback'
    when traits ~ '(axolotl|salamander|newt|sea star|starfish|planarian|brittle star)' then 'regenerate'
    when traits ~ '(electric eel|electric ray|electric catfish|knifefish)' then 'zap'
    when traits ~ '(black mamba|king cobra|wandering spider|deathstalker scorpion|box jellyfish|cone snail|tiger snake|tiger rattlesnake|tiger keelback|rhinoceros viper)' then 'venomous'
    when traits ~ '(arctic tern|monarch butterfly|canada goose|wildebeest|humpback whale|caribou|reindeer)' then 'migratory'
    when traits ~ '(poison dart frog|cane toad|blue-ringed octopus)' then 'toxic'
    when traits ~ '(leaf-tailed gecko|leaf tailed gecko|stick insect|flounder|chameleon|cuttlefish)' then 'camouflage'
    when traits ~ '(octopus|squid|lobster|wall lizard)' then 'escape_artist'
    when traits ~ '(tortoise|turtle|armadillo|pangolin|echidna|hermit crab|horseshoe crab)' then 'shell'
    when traits ~ '(leafcutter ant|honey bee|honeybee|termite|emperor penguin|naked mole.?rat|prairie dog)' then 'colony'
    when traits ~ '(wolf|wild dog|hyena|killer whale|orca|dolphin|penguin|lion)'
      and traits !~ '(aardwolf|beewolf|wolf spider|dolphinfish|dolphin fish)' then 'pack_hunter'
    when traits ~ '(^|[^a-z])(tiger|jaguar|snow leopard|leopard|polar bear)([^a-z]|$)|leopardus'
      and traits !~ '(catahoula leopard dog|blunt-nosed leopard lizard|giant leopard moth|leopard gecko|leopard seal|leopard hound|leopard frog|leopard shark|leopard slug|leopard tortoise|tiger.?mosquito|tiger.?parrot|tiger.?swallowtail|tiger.?moth|tiger.?barb|tiger.?dwarfgoby|tiger.?mangrove goby|tiger.?trout|tiger.?prawn|tiger.?salamander|tiger.?heron|red tiger)' then 'lone_hunter'
    when traits ~ '(grizzly bear|cassowary)' then 'intimidate'
    when traits ~ '(silverback gorilla|gorilla)' then 'alpha'
    when traits ~ '(crocodile|praying mantis|trapdoor spider)'
      and traits !~ '(crocodile lizard|crocodile monitor|crocodile shark|crocodile-faced|crocodile faced)' then 'ambush'
    when traits ~ '(cheetah|peregrine falcon)' then 'pursuit'
    when traits ~ '(^|[^a-z])(vulture|condor|crow|raven)([^a-z]|$)|carrion beetle|(^|[^a-z])crab([^a-z]|$)'
      and traits !~ '(crab spider|crab-eating macaque)' then 'scavenge'
    when traits ~ '(capuchin monkey|dragonfly|flea|squirrel)' then 'agile'
    when traits ~ '(hippopotamus|bull moose|moose)' then 'territorial'
    when traits ~ '(^|[^a-z])(elephant|bison)([^a-z]|$)'
      and traits !~ '(elephant seal|elephant shrew|elephantnose fish|elephant fish|elephant beetle|elephant bird|elephant hawk.?moth|elephant.?nose cichlid)' then 'trample'
    when traits ~ '(blue whale|giraffe|giant squid)' then 'massive'
    when traits ~ '(walrus|manatee|elephant seal)' then 'heavy'
    when traits ~ '(eagle|albatross|red-tailed hawk|great horned owl)'
      and traits !~ '(eagle ray)' then 'soar'
    when traits ~ '(osprey|kingfisher|great white shark)' then 'dive'
    when traits ~ '(^|[^a-z])bats?([^a-z]|$)|fruit-bat|fruit bat|flying fox|beluga|sperm whale'
      and traits !~ '(batfish|bat ray|bat star|bat-eared fox)' then 'echolocation'
    when traits ~ '(^|[^a-z])(rhinoceros|hippopotamus|alligator|buffalo|crocodile|elephant)([^a-z]|$)'
      and traits !~ '(alligator gar|buffalo fish|bigmouth buffalo|smallmouth buffalo|black buffalo|buffalo sculpin|buffalo treehopper|rhinoceros beetle|rhinoceros auklet|rhinoceros hornbill|rhinoceros viper|elephant seal|elephant shrew|elephantnose fish|elephant fish|elephant beetle|elephant bird|elephant hawk.?moth|elephant.?nose cichlid|crocodile monitor|crocodile shark|crocodile lizard)' then 'thick_skin'
    when traits ~ '(yellowjacket|scorpion|jellyfish|stingray|lionfish|(^|[^a-z])bee([^a-z]|$)|bumblebee)'
      and traits !~ '(whip scorpion|tailless whip scorpion|beewolf|bee.?eater)' then 'sting'
    when traits ~ '(beetle)' then 'shell'
    else null
  end;
  if chosen is not null then return chosen; end if;
  select id into chosen
  from public.bf_complex_ability_catalog
  where id not in (
    'mimicry','zombificate','eco_builder','geyser',
    'shell','thick_skin','intimidate','pack_hunter','lone_hunter','colony','alpha','ambush','pursuit','scavenge',
    'camouflage','escape_artist','regenerate','venomous','toxic','sting','agile','migratory','territorial','trample',
    'massive','heavy','soar','dive','inflate','play_dead','zap','echolocation','lickback'
  )
  order by md5(lower(concat_ws('|',coalesce(p_name,''),coalesce(p_species,''),coalesce(p_scientific_name,'')))||':'||id),sort_order
  limit 1;
  return chosen;
end;
$$;
revoke all on function public.bf_complex_animal_ability(text,text,text) from public,anon,authenticated;

update public.bf_animal_catalog a
set complex_ability_id=public.bf_complex_animal_ability(a.name,a.species,a.scientific_name)
where public.bf_complex_animal_ability(a.name,a.species,a.scientific_name) in (
  'shell','thick_skin','intimidate','pack_hunter','lone_hunter','colony','alpha','ambush','pursuit','scavenge',
  'camouflage','escape_artist','regenerate','venomous','toxic','sting','agile','migratory','territorial','trample',
  'massive','heavy','soar','dive','inflate','play_dead','zap','echolocation','lickback'
)
and a.complex_ability_id is distinct from public.bf_complex_animal_ability(a.name,a.species,a.scientific_name);

update public.cards c
set complex_ability_id=a.complex_ability_id
from public.bf_animal_catalog a
where c.category='Animal'
  and c.source_catalog_id=a.id
  and c.complex_ability_id is distinct from a.complex_ability_id;

update public.cards c
set complex_ability_id=public.bf_complex_animal_ability(c.name,coalesce(c.species,c.name),null)
where c.category='Animal'
  and c.source_catalog_id is null
  and public.bf_complex_animal_ability(c.name,coalesce(c.species,c.name),null) in (
    'shell','thick_skin','intimidate','pack_hunter','lone_hunter','colony','alpha','ambush','pursuit','scavenge',
    'camouflage','escape_artist','regenerate','venomous','toxic','sting','agile','migratory','territorial','trample',
    'massive','heavy','soar','dive','inflate','play_dead','zap','echolocation','lickback'
  )
  and c.complex_ability_id is distinct from public.bf_complex_animal_ability(c.name,coalesce(c.species,c.name),null);

notify pgrst,'reload schema';
commit;
