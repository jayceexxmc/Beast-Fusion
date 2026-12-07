-- Curated game rarity for the 314 Mote additions.
-- Names not listed below use the common baseline. Distinctive artwork/form is scored 0-2;
-- wild scarcity is scored 0-2 for conservation risk, restricted range, or specialized habitat.
-- Epic/Mythical require both factors. These are game rarities, not formal conservation labels.
-- Existing explicit admin rarity overrides are deliberately preserved.
begin;
set local lock_timeout='5s';
select pg_advisory_xact_lock(hashtextextended('bf-catalog-presentation',0));

create temporary table mote_rarity_scores (
  name text primary key,
  visual_score smallint not null check (visual_score between 0 and 2),
  wild_rarity_score smallint not null check (wild_rarity_score between 0 and 2)
) on commit drop;

insert into mote_rarity_scores(name, visual_score, wild_rarity_score) values
  ('Acan lord coral', 1, 0),
  ('Alligator snapping turtle', 2, 2),
  ('Angular sea whip', 1, 0),
  ('Arrow crab', 2, 0),
  ('Atlantic blue tang', 1, 0),
  ('Atlantic deer cowrie', 2, 0),
  ('Atlantic guitarfish', 2, 1),
  ('Atlantic sea nettle', 2, 0),
  ('Australian spotted jellyfish', 2, 0),
  ('Azure damselfish', 1, 0),
  ('Bahama cushion sea star', 1, 0),
  ('Banded coral shrimp', 1, 0),
  ('Banded sunfish', 1, 0),
  ('Banded tuskfish', 1, 0),
  ('Bandtail puffer', 1, 0),
  ('Banggai cardinalfish', 2, 2),
  ('Barred thicklip wrasse', 1, 0),
  ('Beaugregory', 1, 0),
  ('Bicolored foxface', 1, 0),
  ('Bicolour Anthias', 1, 0),
  ('Bignose unicorn tang', 1, 0),
  ('Bird wrasse', 1, 0),
  ('Black boring sea urchin', 2, 0),
  ('Black sea rod', 1, 0),
  ('Black turban snail', 2, 0),
  ('Black-and-yellow rockfish', 1, 0),
  ('Blackblotch foxface', 1, 0),
  ('Blackcap basslet', 1, 0),
  ('Bladdertipped anemone', 2, 0),
  ('Blotched fantail ray', 2, 0),
  ('Blue chromis', 1, 0),
  ('Blue razorfish', 1, 0),
  ('Blue swallow angelfish', 1, 0),
  ('Blueface angelfish', 1, 0),
  ('Bluefin killifish', 1, 0),
  ('Bluehead wrasse', 1, 0),
  ('Blueline rabbitfish', 1, 0),
  ('Bluespotted sunfish', 1, 0),
  ('Bluestripe snapper', 1, 0),
  ('Bluestriped grunt', 1, 0),
  ('Blushing star coral', 1, 0),
  ('Bottlenose wedgefish', 2, 2),
  ('Brain coral', 1, 0),
  ('Branch-capped coral', 1, 0),
  ('Bridled parrotfish', 1, 0),
  ('Brown chromis', 1, 0),
  ('Brown whiptail ray', 2, 0),
  ('Buffalo sculpin', 1, 0),
  ('Burrowing sea cucumber', 1, 0),
  ('California sheephead', 1, 0),
  ('Cardinal soldierfish', 1, 0),
  ('Cheeklined wrasse', 1, 0),
  ('Cherub angelfish', 1, 0),
  ('Clown Surgeonfish', 1, 0),
  ('Clown sweetlips', 1, 0),
  ('Coney', 1, 0),
  ('Coral beauty', 1, 0),
  ('Coral cat shark', 1, 0),
  ('Corky sea fingers', 1, 0),
  ('Deep sea isopod', 2, 1),
  ('Doctorfish tang', 1, 0),
  ('Donkey dung sea cucumber', 1, 0),
  ('Dusky pipefish', 1, 0),
  ('Dussumier surgeon', 1, 0),
  ('Dwarf seahorse', 2, 1),
  ('Ember parrotfish', 1, 0),
  ('Epaulette shark', 2, 1),
  ('Fire dartfish', 2, 0),
  ('Flagtail rockcod', 1, 0),
  ('Flame cardinalfish', 1, 0),
  ('Flat claw hermit crab', 2, 0),
  ('Foureye butterflyfish', 1, 0),
  ('Giant kelpfish', 2, 0),
  ('Giant red sea cucumber', 2, 0),
  ('Gilded triggerfish', 1, 0),
  ('Glass shrimp', 2, 0),
  ('Gold-spotted rabbitfish', 1, 0),
  ('Green birdsnest coral', 1, 0),
  ('Green slimer coral', 1, 0),
  ('Grooved brain coral', 1, 0),
  ('Harlequin brittle star', 2, 0),
  ('Honeycomb cowfish', 2, 0),
  ('Honeycomb rabbitfish', 1, 0),
  ('Honeycomb ray', 2, 0),
  ('Humboldt penguins', 2, 1),
  ('Leather sea star', 1, 0),
  ('Lesser devil ray', 2, 1),
  ('Longsnout butterflyfish', 1, 0),
  ('Mahi-mahi', 1, 0),
  ('Map puffer', 2, 0),
  ('Marine betta', 2, 0),
  ('Midnight parrotfish', 1, 0),
  ('Mountainous star coral', 1, 1),
  ('Mustard hill coral', 1, 0),
  ('Mutli-barred cardinalfish', 1, 0),
  ('Northern sea nettle', 2, 0),
  ('Ocean surgeon', 1, 0),
  ('Orange band surgeon', 1, 0),
  ('Orange clownfish', 1, 0),
  ('Orangespotted emperor', 1, 0),
  ('Oriental sweetlips', 1, 0),
  ('Pacific sea nettle', 2, 0),
  ('Palometa', 1, 0),
  ('Peacock mantis shrimp', 2, 0),
  ('Peppermint shrimp', 1, 0),
  ('Pincushion sea star', 1, 0),
  ('Pineapple starlet coral', 1, 0),
  ('Pinktail triggerfish', 1, 0),
  ('Porkfish', 1, 0),
  ('Potbelly seahorse', 2, 1),
  ('Purple queen basslet', 1, 0),
  ('Purple reeffish', 1, 0),
  ('Raccoon butterflyfish', 1, 0),
  ('Rainbow runner', 1, 0),
  ('Rainbow sea star', 2, 0),
  ('Rainbow seaperch', 1, 0),
  ('Red Irish lord', 2, 0),
  ('Red beaded anemone', 1, 0),
  ('Red rock crab', 1, 0),
  ('Redband parrotfish', 1, 0),
  ('Redbar basslet', 1, 0),
  ('Redspotted hawkfish', 1, 0),
  ('Reef squirrelfish', 1, 0),
  ('Regal angelfish', 1, 0),
  ('Rock beauty', 1, 0),
  ('Roughtail stingray', 1, 0),
  ('Royal gramma', 1, 0),
  ('Sailfin molly', 1, 0),
  ('Sandbar shark', 1, 0),
  ('Schooling bannerfish', 1, 0),
  ('Scribbled angelfish', 1, 0),
  ('Sea goldie', 1, 0),
  ('Señorita wrasse', 1, 0),
  ('Southern spider crab', 1, 0),
  ('Spiny flower coral', 1, 0),
  ('Splendid garden eel', 2, 0),
  ('Spotted lagoon sea jelly', 2, 0),
  ('Spotted scorpionfish', 2, 0),
  ('Staghorn coral', 2, 2),
  ('Stripe-legged slipper lobster', 1, 0),
  ('Sunrise dottyback', 1, 0),
  ('Swell shark', 2, 0),
  ('Symmetrical brain coral', 1, 0),
  ('Target rock shrimp', 1, 0),
  ('Tiger tail seahorse', 2, 2),
  ('Treefish', 1, 0),
  ('Twospot bristletooth tang', 1, 0),
  ('Waite’s splitfin', 1, 0),
  ('Yellowhead jawfish', 1, 0),
  ('Yellowtail rockfish', 1, 0);

do $curation$
declare catalog_count integer;
begin
  select count(*) into catalog_count
  from public.bf_animal_catalog
  where source_url like 'https://mote.org/animal-encyclopedia/%';
  if catalog_count <> 314 then
    raise exception 'Mote rarity review expects exactly 314 catalog entries';
  end if;
  if exists (
    select 1
    from pg_temp.mote_rarity_scores r
    left join public.bf_animal_catalog a
      on a.name = r.name
     and a.source_url like 'https://mote.org/animal-encyclopedia/%'
    where a.id is null
  ) then
    raise exception 'Mote rarity review contains a name outside the imported catalog';
  end if;
end
$curation$;

create temporary table mote_rarity_assignments on commit drop as
select a.id,
       'animal:' || a.id::text as identity,
       a.name,
       coalesce(r.visual_score, 0)::smallint as visual_score,
       coalesce(r.wild_rarity_score, 0)::smallint as wild_rarity_score,
       case coalesce(r.visual_score, 0) + coalesce(r.wild_rarity_score, 0)
         when 0 then 'common'
         when 1 then 'uncommon'
         when 2 then 'rare'
         when 3 then 'epic'
         else 'mythical'
       end as scored_rarity,
       s.rarity as existing_override
from public.bf_animal_catalog a
left join pg_temp.mote_rarity_scores r on r.name = a.name
left join public.bf_shared_defaults s on s.identity = 'animal:' || a.id::text
where a.source_url like 'https://mote.org/animal-encyclopedia/%';

do $assignments$
begin
  if (select count(*) from pg_temp.mote_rarity_assignments) <> 314 then
    raise exception 'Mote rarity assignment count did not match the imported catalog';
  end if;
end
$assignments$;

update public.bf_animal_catalog a
set rarity = x.scored_rarity
from pg_temp.mote_rarity_assignments x
where a.id = x.id
  and x.existing_override is null;

insert into public.bf_shared_defaults(identity, rarity)
select identity, scored_rarity
from pg_temp.mote_rarity_assignments
where existing_override is null
on conflict (identity) do update
  set rarity = excluded.rarity,
      updated_at = clock_timestamp()
  where public.bf_shared_defaults.rarity is null;

-- Match the admin catalog update path if any copies were acquired before curation.
do $cards$
declare assignment record; player record; previous text;
begin
  previous := coalesce(current_setting('bf.rank_reward_grant', true), '');
  for assignment in
    select identity, scored_rarity
    from pg_temp.mote_rarity_assignments
    where existing_override is null
  loop
    for player in
      select distinct owner_id
      from public.cards
      where discovery_identity = assignment.identity
    loop
      perform set_config('bf.rank_reward_grant', player.owner_id::text, true);
      update public.cards
      set rarity = assignment.scored_rarity
      where discovery_identity = assignment.identity
        and owner_id = player.owner_id
        and rarity is distinct from assignment.scored_rarity;
    end loop;
  end loop;
  perform set_config('bf.rank_reward_grant', previous, true);
end
$cards$;

commit;
