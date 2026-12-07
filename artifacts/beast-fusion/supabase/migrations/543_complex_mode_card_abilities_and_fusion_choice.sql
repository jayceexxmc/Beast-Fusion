begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

create table if not exists public.bf_complex_ability_catalog (
  id text primary key,
  name text not null unique,
  description text not null,
  deck_limit integer check (deck_limit is null or deck_limit > 0),
  lane_limit integer check (lane_limit is null or lane_limit > 0),
  sort_order integer not null unique
);

insert into public.bf_complex_ability_catalog(id,name,description,deck_limit,lane_limit,sort_order) values
('herd','Herd','At end of turn, copy this card into an open slot in this lane. The copy keeps Base Power and elements but has no ability.',null,null,1),
('pack_leader','Pack Leader','Your lane total gains +2 for each occupied slot beyond your side’s original four.',null,null,2),
('allogenic','Allogenic','When revealed, add one slot to either side of this lane, chosen by this card’s controller.',null,null,3),
('hoard','Hoard','Double Power gained by cards in this lane. Immune cards are unaffected.',null,null,4),
('nullified','Nullified','When revealed, cancel the ability of a random eligible enemy card in this lane.',null,null,5),
('sprayer','Sprayer','When revealed, give all enemy cards in this lane -3 Power.',null,null,6),
('grouper','Grouper','Gain +2 Power for every other allied card in this lane.',null,null,7),
('devour','Devour','Destroy the weakest allied card in this lane and gain +4 Power.',null,null,8),
('consumer','Consumer','When revealed, gain the combined Base Power of all destroyed friendly cards.',null,null,9),
('protector','Protector','Friendly cards in this lane cannot be destroyed while protection is active. Protection has reveal priority.',null,null,10),
('brooder','Brooder','When revealed, choose to spawn a 1-Power Egg on either side of this lane if a slot is open.',null,null,11),
('klepto','Klepto','Steal 3 Power from an enemy card in this lane and add it to this card.',null,null,12),
('mimicry','Mimicry','Limit 1 per deck and lane. Copy a random eligible allied or enemy ability in this lane and trigger only that ability twice.',1,1,13),
('thanatosis','Thanatosis','Remain at 0 Power and unmodifiable until game end; after reveal, gain +1 for each turn spent at 0.',null,null,14),
('autotomy','Autotomy','When hit by negative Power damage, split that value into a separate token on the enemy side if a slot is open.',null,null,15),
('batesian_mimicry','Batesian Mimicry','Remain unrevealed until game end; gain +1 Power for each turn unrevealed.',null,null,16),
('decoy','Decoy','Enemy abilities in this lane target this card when it is eligible. Unrevealed cards remain untargetable.',null,null,17),
('healer','Healer','Remove all negative Power from an allied card, then grant it +2 bonus Power.',null,null,18),
('forager','Forager','Randomly gain +1 to +3 Power each turn. If destroyed, the card that destroyed this one absorbs its Power.',null,null,19),
('crusher','Crusher','When revealed, destroy one random eligible enemy card in this lane.',null,null,20),
('pack','Pack','Fill every remaining open slot on your side of this lane with copies that retain this ability.',null,null,21),
('leech','Leech','Each turn, steal 1 to 3 Power from a random eligible enemy card in this lane.',null,null,22),
('farmer','Farmer','While in hand, each turn randomly gain +2 Power or lose -1 Power.',null,null,23),
('zombificate','Zombificate','Limit 1 per deck and lane. Steal an enemy card in this lane, move it to your side, and halve its Current Power.',1,1,24),
('torpor','Torpor','Convert negative Power afflictions into positive Power gains at twice their magnitude.',null,null,25),
('poisonous','Poisonous','When revealed, steal 1 Power from every card in this lane, allied and enemy.',null,null,26),
('commander','Commander','You may play one additional card on the turn this card is played.',null,null,27),
('pronking','Pronking','Jump to a different lane once per turn.',null,null,28),
('traveler','Traveler','At end of turn, move to a lane your side would be winning.',null,null,29),
('blast','Blast','Deal 2 to 5 Power damage to a random eligible enemy card in this lane.',null,null,30),
('supporter','Supporter','Allied cards sharing this lane gain +1 to +3 Power.',null,null,31),
('eco_builder','Eco Builder','Limit 1 per deck. When revealed, randomly change this lane factor to another factor.',1,null,32),
('carrion','Carrion','Gain +2 Power for every card destroyed throughout the game.',null,null,33),
('immune','Immune','This card’s Power cannot be changed by positive or negative effects, including Hoard.',null,null,34),
('overclock','Overclock','Double this card’s Power for this turn, then destroy it at end of turn.',null,null,35),
('phase','Phase','Ignore lane-factor placement restrictions, including Heavyweight Lane’s extra action cost. Movement penalties still apply.',null,null,36),
('vampiric','Vampiric','Whenever an enemy card in this lane loses Power, permanently gain half that loss, rounded up.',null,null,37),
('sentry','Sentry','Enemy cards cannot move into or out of this lane while Sentry is active.',null,null,38),
('catalyst','Catalyst','When destroyed, trigger the When Revealed abilities of other friendly cards in this lane.',null,null,39),
('mirage','Mirage','Disguise this card as a random card from your deck to the opponent until revealed or damaged.',null,null,40),
('resonant','Resonant','At end of turn, gain +3 Power if you control at least one card in all three lanes.',null,null,41),
('synergy_link','Synergy Link','Gain +2 Power for every other allied card in this lane sharing at least one element.',null,null,42),
('submerged','Submerged','Cannot be destroyed or targeted by enemy card abilities during the turn it is revealed.',null,null,43),
('geyser','Geyser','Limit 1 per deck. When revealed, move a random eligible enemy card to a random open slot in another lane.',1,null,44),
('overburden','Overburden','Give enemy cards in this lane -1 Power for each slot the enemy has filled here.',null,null,45),
('tithe','Tithe','Each turn while in hand, transfer this card’s Power to the highest-Power card in your hand.',null,null,46),
('reclaim','Reclaim','When destroyed, return this card to hand with +2 bonus Power. Does not activate in Dead Zone.',null,null,47),
('spike_trap','Spike Trap','When revealed, the next enemy card played in this lane receives -2 Power.',null,null,48),
('scavenger','Scavenger','Steal 1 Power from every card destroyed anywhere on the board.',null,null,49),
('magnetize','Magnetize','When revealed, pull one random allied card from another lane into an open slot here.',null,null,50),
('overgrowth','Overgrowth','If your side is full at end of turn, grant all allied cards in this lane +1 Power.',null,null,51),
('ambusher','Ambusher','Gain +3 Power if an enemy card was revealed earlier this turn.',null,null,52),
('berserk','Berserk','Gain +2 Power whenever another allied card here is destroyed. Cannot be destroyed by allied cards.',null,null,53),
('reinforcer','Reinforcer','When revealed, grant +2 Power to allied cards in adjacent lanes, following this card’s configured target rule.',null,null,54),
('opportunist','Opportunist','Gain +1 Power whenever an enemy card is played in this lane.',null,null,55),
('blood_pact','Blood Pact','Lose 3 Power to grant +2 Power to every other allied card in this lane.',null,null,56),
('predator','Predator','Gain +3 Power whenever an enemy card in this lane has less Current Power.',null,null,57)
on conflict (id) do update set
  name=excluded.name, description=excluded.description,
  deck_limit=excluded.deck_limit, lane_limit=excluded.lane_limit,
  sort_order=excluded.sort_order;

alter table public.bf_animal_catalog
  add column if not exists complex_ability_id text
  references public.bf_complex_ability_catalog(id);
alter table public.cards
  add column if not exists complex_ability_id text
  references public.bf_complex_ability_catalog(id);

create table if not exists public.bf_complex_fusion_ability_assignments (
  identity text primary key,
  ability_id text not null references public.bf_complex_ability_catalog(id),
  created_at timestamptz not null default clock_timestamp()
);
revoke all on public.bf_complex_fusion_ability_assignments from public,anon,authenticated;

create table if not exists public.bf_complex_fusion_ability_options (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  parent_card_ids uuid[] not null,
  fusion_identity text not null,
  options jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id,request_id)
);
alter table public.bf_complex_fusion_ability_options enable row level security;
revoke all on public.bf_complex_fusion_ability_options from public,anon,authenticated;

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
set complex_ability_id=public.bf_complex_animal_ability(name,species,scientific_name)
where complex_ability_id is null;
alter table public.bf_animal_catalog alter column complex_ability_id set not null;

create or replace function public.bf_complex_animal_ability_insert()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
begin
  if new.complex_ability_id is null then
    new.complex_ability_id:=public.bf_complex_animal_ability(new.name,new.species,new.scientific_name);
  end if;
  return new;
end;
$$;
drop trigger if exists bf_complex_animal_ability_insert on public.bf_animal_catalog;
create trigger bf_complex_animal_ability_insert
before insert on public.bf_animal_catalog
for each row execute function public.bf_complex_animal_ability_insert();

-- Existing fusions are assigned once per shared recipe identity, so all copies
-- of a lineage retain the same ability.
insert into public.bf_complex_fusion_ability_assignments(identity,ability_id)
select identity,
       (select ability.id
        from public.bf_complex_ability_catalog ability
        order by md5(identities.identity||':'||ability.id)
        limit 1)
from (
  select distinct coalesce(discovery_identity,public.bf_recipe_identity(recipe)) as identity
  from public.cards
  where category='Fusion' and recipe is not null
) identities
where identity is not null
on conflict (identity) do nothing;

-- Backfill animal rows with and without a current catalog entry.
update public.cards c
set complex_ability_id=coalesce(a.complex_ability_id,
  public.bf_complex_animal_ability(c.name,coalesce(c.species,c.name),null))
from public.bf_animal_catalog a
where c.category='Animal'
  and c.complex_ability_id is null
  and c.source_catalog_id=a.id;
update public.cards c
set complex_ability_id=public.bf_complex_animal_ability(c.name,coalesce(c.species,c.name),null)
where c.category='Animal' and c.complex_ability_id is null;
update public.cards c
set complex_ability_id=assignment.ability_id
from public.bf_complex_fusion_ability_assignments assignment
where c.category='Fusion'
  and c.complex_ability_id is null
  and assignment.identity=coalesce(c.discovery_identity,public.bf_recipe_identity(c.recipe));
alter table public.cards alter column complex_ability_id set not null;

create or replace function public.bf_complex_card_ability_apply()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare v_ability text; v_identity text; v_choice text;
begin
  if tg_op='UPDATE'
    and new.complex_ability_id is distinct from old.complex_ability_id
    and new.category is not distinct from old.category
    and new.source_catalog_id is not distinct from old.source_catalog_id
    and new.recipe is not distinct from old.recipe
    and new.discovery_identity is not distinct from old.discovery_identity
    and coalesce(current_setting('bf.complex_ability_migration',true),'')<>'on' then
    raise exception 'Complex Mode abilities are fixed for each card';
  end if;

  if new.category='Animal' then
    if new.source_catalog_id is not null then
      select complex_ability_id into v_ability
      from public.bf_animal_catalog where id=new.source_catalog_id;
    end if;
    new.complex_ability_id:=coalesce(v_ability,
      public.bf_complex_animal_ability(new.name,coalesce(new.species,new.name),null));
    return new;
  end if;

  if new.category<>'Fusion' then
    raise exception 'Complex Mode supports Animal and Fusion cards only';
  end if;
  if new.recipe is null then
    raise exception 'A Fusion card needs its recipe before it can receive a Complex Mode ability';
  end if;

  v_identity:=coalesce(new.discovery_identity,public.bf_recipe_identity(new.recipe));
  v_choice:=nullif(current_setting('bf.complex_ability_choice',true),'');
  select ability_id into v_ability
  from public.bf_complex_fusion_ability_assignments
  where identity=v_identity
  for update;

  if v_ability is not null then
    if v_choice is not null and v_choice<>v_ability then
      raise exception 'This fusion lineage already has a fixed Complex Mode ability';
    end if;
    new.complex_ability_id:=v_ability;
    return new;
  end if;

  if v_choice is not null then
    if not exists(select 1 from public.bf_complex_ability_catalog where id=v_choice) then
      raise exception 'Choose a valid Complex Mode ability';
    end if;
    v_ability:=v_choice;
  else
    select id into v_ability
    from public.bf_complex_ability_catalog
    order by gen_random_uuid()
    limit 1;
  end if;
  insert into public.bf_complex_fusion_ability_assignments(identity,ability_id)
  values(v_identity,v_ability)
  on conflict(identity) do nothing;
  select ability_id into v_ability
  from public.bf_complex_fusion_ability_assignments
  where identity=v_identity;
  if v_choice is not null and v_choice<>v_ability then
    raise exception 'This fusion lineage already has a different fixed Complex Mode ability';
  end if;
  new.complex_ability_id:=v_ability;
  return new;
end;
$$;
revoke all on function public.bf_complex_card_ability_apply() from public,anon,authenticated;
drop trigger if exists bf_complex_card_ability_apply on public.cards;
create trigger bf_complex_card_ability_apply
before insert or update of category,source_catalog_id,recipe,discovery_identity,complex_ability_id
on public.cards
for each row execute function public.bf_complex_card_ability_apply();

create or replace function public.bf_complex_fusion_ability_options(p_request uuid,p_parent_cards uuid[])
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  uid uuid:=auth.uid();
  fusion_identity text;
  prior public.bf_complex_fusion_ability_options;
  result jsonb:='[]'::jsonb;
  parent record;
  selected_id text;
  selected_name text;
  selected_description text;
  used_ids text[]:='{}';
  fixed_id text;
begin
  if uid is null or p_request is null then raise exception 'Sign in and supply a Complex Mode ability request ID'; end if;
  if p_parent_cards is null or cardinality(p_parent_cards) not between 2 and 3
    or cardinality(p_parent_cards)<>(select count(distinct x.id) from unnest(p_parent_cards) x(id)) then
    raise exception 'Choose two or three different fusion ingredients';
  end if;
  fusion_identity:=public.bf_recipe_identity(jsonb_build_object('parents',to_jsonb(p_parent_cards),'special',cardinality(p_parent_cards)=3));
  perform pg_advisory_xact_lock(hashtextextended('complex-ability-options:'||uid::text||':'||p_request::text,0));
  select * into prior from public.bf_complex_fusion_ability_options
  where user_id=uid and request_id=p_request;
  if found then
    if prior.parent_card_ids is distinct from p_parent_cards or prior.fusion_identity is distinct from fusion_identity then
      raise exception 'This ability request was already used for different ingredients';
    end if;
    return prior.options;
  end if;
  if (select count(*) from public.cards
      where id=any(p_parent_cards) and owner_id=uid and category in('Animal','Fusion') and copies>=2)<>cardinality(p_parent_cards) then
    raise exception 'Each ingredient must be an Animal or Fusion you own with a spare copy';
  end if;

  select ability_id into fixed_id
  from public.bf_complex_fusion_ability_assignments
  where identity=fusion_identity;
  if fixed_id is not null then
    select jsonb_build_array(jsonb_build_object(
      'parent_card_id',p_parent_cards[1],
      'parent_name',c.name,
      'ability_id',ability.id,
      'ability_name',ability.name,
      'description',ability.description,
      'fixed',true
    )) into result
    from public.cards c
    join public.bf_complex_ability_catalog ability on ability.id=fixed_id
    where c.id=p_parent_cards[1] and c.owner_id=uid;
  else
    for parent in
      select c.id,c.name
      from unnest(p_parent_cards) with ordinality chosen(id,position)
      join public.cards c on c.id=chosen.id and c.owner_id=uid
      order by chosen.position
    loop
      select ability.id,ability.name,ability.description
      into selected_id,selected_name,selected_description
      from public.bf_complex_ability_catalog ability
      where ability.id<>all(used_ids)
      order by gen_random_uuid()
      limit 1;
      used_ids:=array_append(used_ids,selected_id);
      result:=result||jsonb_build_array(jsonb_build_object(
        'parent_card_id',parent.id,
        'parent_name',parent.name,
        'ability_id',selected_id,
        'ability_name',selected_name,
        'description',selected_description,
        'fixed',false
      ));
    end loop;
  end if;
  insert into public.bf_complex_fusion_ability_options(user_id,request_id,parent_card_ids,fusion_identity,options)
  values(uid,p_request,p_parent_cards,fusion_identity,result);
  return result;
end;
$$;
revoke all on function public.bf_complex_fusion_ability_options(uuid,uuid[]) from public,anon;
grant execute on function public.bf_complex_fusion_ability_options(uuid,uuid[]) to authenticated;

create or replace function public.bf_fusion_create_once_complex(
  p_request uuid,
  p_name text,
  p_element text,
  p_secondary_element text,
  p_power integer,
  p_parent_cards uuid[],
  p_image_path text,
  p_confirmed_duplicate boolean,
  p_tertiary_element text,
  p_mythic_upgrade boolean,
  p_complex_ability_id text
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  uid uuid:=auth.uid();
  args jsonb;
  prior public.bf_fusion_create_requests;
  options_row public.bf_complex_fusion_ability_options;
  result jsonb;
  legacy_args jsonb;
  prior_card_ability text;
  upgrade_coins integer:=0;
  previous_user text:=coalesce(current_setting('bf.fusion_create_user',true),'');
  previous_third text:=coalesce(current_setting('bf.fusion_create_third',true),'');
  previous_mode text:=coalesce(current_setting('bf.fusion_create_mode',true),'');
  previous_upgrade text:=coalesce(current_setting('bf.fusion_mythic_upgrade',true),'');
  previous_ability text:=coalesce(current_setting('bf.complex_ability_choice',true),'');
begin
  if uid is null or p_request is null then raise exception 'Sign in and supply a fusion request ID'; end if;
  if p_complex_ability_id is null or not exists(
    select 1 from public.bf_complex_ability_catalog where id=p_complex_ability_id
  ) then raise exception 'Choose a valid Complex Mode ability'; end if;
  if p_mythic_upgrade and (p_parent_cards is null or cardinality(p_parent_cards) not in (2,3)) then
    raise exception 'The guaranteed Mythic upgrade is available for two- or three-ingredient fusions';
  end if;

  args:=jsonb_build_object(
    'name',p_name,'element',p_element,'secondary_element',p_secondary_element,
    'power',p_power,'parents',p_parent_cards,'image',p_image_path,
    'confirmed',p_confirmed_duplicate,'tertiary_element',p_tertiary_element,
    'mythic_upgrade',p_mythic_upgrade,'complex_ability_id',p_complex_ability_id
  );
  perform pg_advisory_xact_lock(hashtextextended('fusion-request:'||uid::text||':'||p_request::text,0));
  select * into prior from public.bf_fusion_create_requests where user_id=uid and request_id=p_request;
  if found then
    if prior.payload= args then
      return prior.result;
    end if;
    -- A browser may still be retrying a fusion request submitted by the older
    -- client. Preserve its idempotent result, but require the existing card's
    -- now-fixed ability to match the option the player selected here.
    legacy_args:=jsonb_build_object(
      'name',p_name,'element',p_element,'secondary_element',p_secondary_element,
      'power',p_power,'parents',p_parent_cards,'image',p_image_path,
      'confirmed',p_confirmed_duplicate
    );
    if p_tertiary_element is not null and p_tertiary_element<>'__legacy__' then
      legacy_args:=legacy_args||jsonb_build_object('tertiary_element',p_tertiary_element);
    end if;
    if p_mythic_upgrade then
      legacy_args:=legacy_args||jsonb_build_object(
        'mythic_upgrade_coins',case cardinality(p_parent_cards) when 2 then 5000 else 10000 end
      );
    end if;
    select c.complex_ability_id into prior_card_ability
    from public.cards c
    where c.id=(prior.result->'card'->>'id')::uuid and c.owner_id=uid;
    if prior.payload is distinct from legacy_args
      or prior_card_ability is distinct from p_complex_ability_id then
      raise exception 'This fusion request was already used for a different draft or ability';
    end if;
    delete from public.bf_complex_fusion_ability_options
    where user_id=uid and request_id=p_request;
    return jsonb_set(prior.result,'{card,complex_ability_id}',to_jsonb(prior_card_ability),true);
  end if;

  select * into options_row
  from public.bf_complex_fusion_ability_options
  where user_id=uid and request_id=p_request
  for update;
  if not found
    or options_row.parent_card_ids is distinct from p_parent_cards
    or not exists(
      select 1 from jsonb_array_elements(options_row.options) choice
      where choice->>'ability_id'=p_complex_ability_id
    ) then
    raise exception 'The selected ability is not one of the saved offers for these ingredients';
  end if;

  if p_mythic_upgrade then
    upgrade_coins:=case cardinality(p_parent_cards) when 2 then 5000 else 10000 end;
    update public.bf_wallets
    set balance=balance-upgrade_coins,updated_at=clock_timestamp()
    where user_id=uid and balance>=upgrade_coins;
    if not found then
      if not exists(select 1 from public.bf_wallets where user_id=uid) then
        raise exception 'Your coin wallet is unavailable. Refresh and try again.';
      end if;
      raise exception 'The Mythic upgrade costs % coins; your balance is too low.',upgrade_coins;
    end if;
  end if;

  perform set_config('bf.fusion_create_user',uid::text,true);
  perform set_config('bf.fusion_create_third',coalesce(p_tertiary_element,''),true);
  perform set_config('bf.fusion_create_mode','explicit',true);
  perform set_config('bf.complex_ability_choice',p_complex_ability_id,true);
  if p_mythic_upgrade then perform set_config('bf.fusion_mythic_upgrade',uid::text,true); end if;

  result:=public.bf_fusion_create(
    p_name,p_element,p_secondary_element,p_power,p_parent_cards,p_image_path,p_confirmed_duplicate
  );

  perform set_config('bf.fusion_create_user',previous_user,true);
  perform set_config('bf.fusion_create_third',previous_third,true);
  perform set_config('bf.fusion_create_mode',previous_mode,true);
  perform set_config('bf.fusion_mythic_upgrade',previous_upgrade,true);
  perform set_config('bf.complex_ability_choice',previous_ability,true);
  if upgrade_coins>0 then
    result:=jsonb_set(result,'{coins_spent}',to_jsonb(coalesce((result->>'coins_spent')::integer,0)+upgrade_coins),true);
  end if;
  insert into public.bf_fusion_create_requests(user_id,request_id,payload,result)
  values(uid,p_request,args,result);
  delete from public.bf_complex_fusion_ability_options
  where user_id=uid and request_id=p_request;
  return result;
end;
$$;
revoke all on function public.bf_fusion_create_once_complex(uuid,text,text,text,integer,uuid[],text,boolean,text,boolean,text) from public,anon;
grant execute on function public.bf_fusion_create_once_complex(uuid,text,text,text,integer,uuid[],text,boolean,text,boolean,text) to authenticated;

grant select on public.bf_complex_ability_catalog to authenticated;
alter table public.bf_complex_ability_catalog enable row level security;
drop policy if exists bf_complex_ability_catalog_read on public.bf_complex_ability_catalog;
create policy bf_complex_ability_catalog_read on public.bf_complex_ability_catalog
for select to authenticated using (true);
revoke all on public.bf_complex_ability_catalog from public,anon;
grant select on public.bf_animal_catalog to authenticated;

notify pgrst,'reload schema';
commit;
