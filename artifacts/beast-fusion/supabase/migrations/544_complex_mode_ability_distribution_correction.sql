begin;
set local lock_timeout='5s';
set local statement_timeout='120s';
set local bf.complex_ability_migration='on';

create or replace function public.bf_complex_animal_ability(p_name text,p_species text,p_scientific_name text default null)
returns text
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
declare traits text:=lower(concat_ws(' ',p_name,p_species,p_scientific_name)); chosen text;
begin
  chosen:=case
    when traits ~ '(porcupine|hedgehog|armadillo|pangolin|echidna|tortoise|turtle|spiny|thorny|shellback)' then 'protector'
    when traits ~ '(mimic|octopus|cuttlefish|leaf-tailed|leaf tailed|camouflage|chameleon)' then 'mirage'
    when traits ~ '(poison|venom|toxin|toxic|stinging|stingray|box jellyfish)' then 'poisonous'
    when traits ~ '(cleaner|cleaning|doctor fish|wrasse)' then 'healer'
    when traits ~ '(leech|vampire bat|mosquito|tick|bloodworm|blood-sucking|bloodsucking)' then 'leech'
    when traits ~ '(vulture|condor|raven|carrion|scavenger|hyena|opossum)' then 'scavenger'
    when traits ~ '(lizard|gecko|skink|salamander|newt|starfish|sea star|autotomy)' then 'autotomy'
    when traits ~ '(meerkat|prairie dog|sentinel|watchman|suricate)' then 'sentry'
    when traits ~ '(kangaroo|wallaby|gazelle|springbok|hare|rabbit|frog|toad|pronking)' then 'pronking'
    when traits ~ '(migrat|albatross|swift|tern|arctic tern|monarch butterfly|humpback whale)' then 'traveler'
    when traits ~ '(bombardier beetle|electric eel|electric ray|spitting cobra|archerfish)' then 'blast'
    when traits ~ '(wolf|wild dog|lion|orca|killer whale|dolphin|penguin|wolf pack)' then 'pack_leader'
    when traits ~ '(bison|buffalo|wildebeest|zebra|elephant|antelope|musk ox|muskox)' then 'herd'
    when traits ~ '(squirrel|chipmunk|hamster|magpie|nutcracker|acorn|hoarder)' then 'hoard'
    when traits ~ '(anteater|aardvark|forager|honey badger|woodpecker|leafcutter ant)' then 'forager'
    when traits ~ '(falcon|eagle|hawk|owl|shark|crocodile|alligator|big cat|leopard|tiger|jaguar|cheetah|predator)' then 'predator'
    when traits ~ '(beaver|dam-builder|coral|reef-builder)' then 'eco_builder'
    when traits ~ '(brooding|brooder|seahorse|pouch|marsupial|incubat|nesting)' then 'brooder'
    when traits ~ '(parasite|parasitic|cuckoo)' then 'klepto'
    when traits ~ '(firefly|glowworm|bioluminescent|lanternfish)' then 'resonant'
    when traits ~ '(octopus|squid|cuttlefish|tentacle)' then 'magnetize'
    when traits ~ '(spider|tarantula|web-spinner|web spinner)' then 'spike_trap'
    when traits ~ '(ant colony|termite|honeybee|honey bee|social wasp|eusocial)' then 'supporter'
    when traits ~ '(sloth|hibernat|torpor)' then 'torpor'
    when traits ~ '(mole|burrowing|burrower|subterranean)' then 'submerged'
    when traits ~ '(bomb|explosive|blowfish|pufferfish)' then 'overclock'
    when traits ~ '(venomous snake|cone snail|blue-ringed)' then 'crusher'
    else null
  end;
  if chosen is not null then return chosen; end if;
  select id into chosen
  from public.bf_complex_ability_catalog
  where id not in ('mimicry','zombificate','eco_builder','geyser')
  order by md5(lower(concat_ws('|',coalesce(p_name,''),coalesce(p_species,''),coalesce(p_scientific_name,'')))||':'||id),sort_order
  limit 1;
  return chosen;
end;
$$;
revoke all on function public.bf_complex_animal_ability(text,text,text) from public,anon,authenticated;

update public.bf_animal_catalog
set complex_ability_id=public.bf_complex_animal_ability(name,species,scientific_name);

update public.bf_complex_fusion_ability_assignments assignment
set ability_id=(
  select ability.id
  from public.bf_complex_ability_catalog ability
  order by md5(assignment.identity||':'||ability.id)
  limit 1
);

update public.cards c
set complex_ability_id=coalesce(a.complex_ability_id,
  public.bf_complex_animal_ability(c.name,coalesce(c.species,c.name),null))
from public.bf_animal_catalog a
where c.category='Animal'
  and c.source_catalog_id=a.id;

update public.cards c
set complex_ability_id=public.bf_complex_animal_ability(c.name,coalesce(c.species,c.name),null)
where c.category='Animal' and c.source_catalog_id is null;

update public.cards c
set complex_ability_id=assignment.ability_id
from public.bf_complex_fusion_ability_assignments assignment
where c.category='Fusion'
  and assignment.identity=coalesce(c.discovery_identity,public.bf_recipe_identity(c.recipe));

notify pgrst,'reload schema';
commit;
