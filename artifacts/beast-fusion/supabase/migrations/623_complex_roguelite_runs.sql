begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table if not exists public.bf_complex_roguelite_relics (
  id text primary key,
  name text not null unique,
  description text not null,
  cursed boolean not null default false
);

insert into public.bf_complex_roguelite_relics(id,name,description,cursed) values
('lucky_purse','Lucky Purse','Begin the run with +20 RP.',false),
('victory_dividend','Victory Dividend','Gain +5 RP after winning a battle.',false),
('lane_investor','Lane Investor','Your first lane victory each turn awards an additional +1 RP.',false),
('boss_bounty','Boss Bounty','Gain +15 RP after defeating a Boss.',false),
('bargain_hunter','Bargain Hunter','All standard packs cost 5 less RP.',false),
('mythic_collector','Mythic Collector','Mythic Packs cost 10 less RP.',false),
('treasure_map','Treasure Map','Random events that award RP give you an additional 10 RP.',false),
('golden_ticket','Golden Ticket','The first pack purchased in each shop costs 5 less RP.',false),
('interest','Interest','Receive +5 RP after every 3 consecutive battle victories.',false),
('scavengers_coin','Scavenger''s Coin','Gain +3 RP after winning a battle with at least one enemy card remaining on the board.',false),
('sharpened_claws','Sharpened Claws','Your first card played each battle gains +2 Power until the battle ends.',false),
('iron_hide','Iron Hide','Your first allied card to lose Power each battle has its Power loss reduced by 2.',false),
('elemental_heart','Elemental Heart','Allied cards with at least 2 elements gain +1 Power.',false),
('giants_strength','Giant''s Strength','Your highest-Base-Power card gains +2 Power during each battle.',false),
('small_but_mighty','Small but Mighty','Your lowest-Base-Power card gains +3 Power during each battle.',false),
('evolution_stone','Evolution Stone','At the beginning of each battle, a random allied card gains +1 Power until the battle ends.',false),
('bloodstone','Bloodstone','Whenever an allied card destroys an enemy, it gains +2 Power.',false),
('elemental_bond','Elemental Bond','Allied cards sharing an element with at least 2 other allied cards in their lane gain +1 Power.',false),
('overcharger','Overcharger','The first allied card that gains Power each turn gains an additional +1 Power.',false),
('ancient_core','Ancient Core','Your Mythic cards gain +2 Power during Boss battles.',false),
('architect_blueprint','Architect''s Blueprint','Begin each battle with one additional allied slot in a random lane.',false),
('migration_charm','Migration Charm','Once per battle, move one allied card to another lane without using its normal movement allowance.',false),
('territorial_totem','Territorial Totem','Your cards gain +1 Power when an enemy enters their lane.',false),
('windrunner','Windrunner','The first allied card moved each turn gains +1 Power.',false),
('battlefield_compass','Battlefield Compass','Once per battle, move one card from your hand to a different lane before revealing it.',false),
('earthshaker','Earthshaker','At the beginning of each battle, randomly give one enemy lane -1 Power to all enemy cards there until the battle ends.',false),
('lane_guardian','Lane Guardian','Your allied cards gain +1 Power while you control more cards than your opponent in their lane.',false),
('wild_passage','Wild Passage','Once per battle, ignore the movement restrictions of one allied card.',false),
('reinforced_ground','Reinforced Ground','Your additional lane slots created by abilities cannot be removed during the battle.',false),
('threefold_crown','Threefold Crown','If you win all three lanes at the end of a turn, gain +2 Power distributed randomly among your allied cards.',false),
('guardian_angel','Guardian Angel','The first time an allied card would be destroyed each battle, prevent its destruction and set its Power to 1 instead.',false),
('phoenix_feather','Phoenix Feather','Once per run, when you lose a battle, automatically consume a Bonus Life if available and retry without returning to the shop.',false),
('protective_shell','Protective Shell','The first enemy ability that targets an allied card each turn fails.',false),
('emergency_rations','Emergency Rations','At the beginning of a battle, your lowest-Power allied card gains +3 Power until the battle ends.',false),
('last_resort','Last Resort','When you are losing all three lanes at the end of a turn, your lowest-Power allied card gains +3 Power. Once per battle.',false),
('cleansing_stone','Cleansing Stone','At the beginning of each battle, remove one random negative Power modifier from an allied card.',false),
('sturdy_bones','Sturdy Bones','All allied cards take 1 less Power damage from enemy abilities.',false),
('second_wind','Second Wind','At the beginning of Turn 4, give all allied cards +1 Power.',false),
('revival_charm','Revival Charm','The first time an allied card returns to your hand or board after being destroyed, it gains +2 Power.',false),
('unbreakable_will','Unbreakable Will','When you are behind in two or more lanes at the end of a turn, all allied cards gain +1 Power until the next turn.',false),
('extra_pocket','Extra Pocket','Draw one additional card on Turn 1 of every battle.',false),
('prepared_mind','Prepared Mind','Draw one additional card on Turn 2 of every battle.',false),
('fortune_teller','Fortune Teller','Once per battle, reroll the Power of one allied card before it is revealed.',false),
('ability_crystal','Ability Crystal','Once per run, randomly replace the ability of one card in your deck.',false),
('fusion_catalyst','Fusion Catalyst','Once per battle, one allied card gains an additional element until the battle ends.',false),
('scouts_eye','Scout''s Eye','Reveal one random unrevealed enemy card before the first turn begins.',false),
('boss_hunter','Boss Hunter','Bosses lose their additional +5–10 Power bonus.',false),
('event_magnet','Event Magnet','After the guaranteed event, you have a 10% chance to find an extra 5 RP.',false),
('lucky_clover','Lucky Clover','Random events have a 10% chance to award an additional reward.',false),
('trophy_hunter','Trophy Hunter','Whenever you defeat a Boss, gain a random cosmetic or trophy.',false),
('withering_crown','Withering Crown','All allied cards begin the battle with -2 Power.',true),
('weakening_hex','Weakening Hex','Whenever an allied card gains Power, it gains 1 less Power (minimum 0 gained).',true),
('frailty_stone','Frailty Stone','All allied cards with 10 or more Power lose 2 Power at the beginning of each turn.',true),
('diminishing_curse','Diminishing Curse','The first card you play each turn loses 2 Power upon being revealed.',true),
('hollow_heart','Hollow Heart','Your highest-Power allied card loses 3 Power at the beginning of each turn.',true),
('rusted_fang','Rusted Fang','All allied cards lose 1 Power whenever they move between lanes.',true),
('gravity_seal','Gravity Seal','Allied cards with 5 or less Base Power cannot gain Power.',true),
('siphoning_idol','Siphoning Idol','Whenever an allied card gains Power, the Boss''s highest-Power card gains 1 Power.',true),
('cracked_mirror','Cracked Mirror','Your cards receive only half of their positive Power bonuses, rounded down.',true),
('curse_of_frailty','Curse of Frailty','Your allied cards cannot exceed their Base Power during the battle.',true),
('collapsing_earth','Collapsing Earth','At the beginning of Turn 3, remove one random additional slot from each allied lane, if possible.',true),
('shifting_labyrinth','Shifting Labyrinth','At the end of every even-numbered turn, randomly move one allied card to another lane, if possible.',true),
('frozen_chains','Frozen Chains','Your first card played each turn cannot move lanes until the following turn.',true),
('gravity_well','Gravity Well','All allied cards moved into a lane lose 2 Power.',true),
('sealed_passage','Sealed Passage','You cannot voluntarily move cards between lanes during the first two turns.',true),
('empty_throne','Empty Throne','The Boss gains +3 Power on its cards in any lane where you have no cards.',true),
('unstable_foundations','Unstable Foundations','At the beginning of Turn 4, randomly swap the positions of two occupied allied slots in different lanes.',true),
('territorial_curse','Territorial Curse','Whenever you play a card into a lane you already occupy, that card loses 2 Power.',true),
('lane_lock','Lane Lock','At the beginning of Turn 3, randomly lock one allied lane. You cannot play cards into it for the remainder of the battle.',true),
('cramped_battlefield','Cramped Battlefield','Your allied cards cannot use additional slots created by abilities.',true),
('executioners_bell','Executioner''s Bell','At the end of Turn 3, destroy your lowest-Power allied card.',true),
('blood_tax','Blood Tax','Whenever one of your allied cards is destroyed, all remaining allied cards lose 1 Power.',true),
('venomous_curse','Venomous Curse','At the end of every turn, a random allied card loses 1 Power.',true),
('fragile_existence','Fragile Existence','The first time each turn an allied card is targeted by an enemy ability, it loses 1 Power.',true),
('soul_collector','Soul Collector','Whenever an allied card is destroyed, the Boss gains +2 Power on a random card.',true),
('ruptured_armor','Ruptured Armor','Enemy cards deal an additional 1 Power damage to allied cards.',true),
('death_sentence','Death Sentence','Your highest-Power allied card is marked when revealed. The Boss''s cards gain +2 Power when damaging it.',true),
('plague_vessel','Plague Vessel','Whenever an allied card loses Power, one other random allied card loses 1 Power.',true),
('shattered_protection','Shattered Protection','Your cards cannot prevent destruction using their abilities.',true),
('endless_hunger','Endless Hunger','Whenever the Boss destroys an allied card, its destroying card gains +3 Power.',true),
('hand_of_misfortune','Hand of Misfortune','Begin the battle with one fewer card in your hand.',true),
('sealed_grimoire','Sealed Grimoire','You cannot draw cards on Turn 2.',true),
('forgetting_curse','Forgetting Curse','At the beginning of Turn 4, randomly discard one card from your hand.',true),
('heavy_burden','Heavy Burden','Your first card played each turn costs one additional play action.',true),
('mimics_curse','Mimic''s Curse','The first card you play each battle has its ability nullified.',true),
('corrupted_selection','Corrupted Selection','Before each turn, one random card in your hand is temporarily unavailable for that turn.',true),
('empty_quiver','Empty Quiver','Your maximum playable cards per turn is reduced by 1, minimum 1.',true),
('dull_instinct','Dull Instinct','Your cards reveal after the Boss''s cards, regardless of normal reveal order.',true),
('broken_compass','Broken Compass','Your first card played each battle is randomly assigned to a lane instead of your chosen lane.',true),
('locked_potential','Locked Potential','Your cards cannot activate abilities until Turn 2.',true),
('elemental_suppression','Elemental Suppression','Elemental Resonance bonuses are disabled for your cards.',true),
('corrupted_elements','Corrupted Elements','All allied cards lose one randomly selected element for the battle, if they have multiple.',true),
('nullifying_crown','Nullifying Crown','The first allied ability revealed each turn is nullified.',true),
('silent_battlefield','Silent Battlefield','Your cards cannot activate abilities that trigger when revealed.',true),
('elemental_drain','Elemental Drain','Whenever an allied card shares an element with an enemy card in the same lane, it loses 1 Power.',true),
('cursed_reflection','Cursed Reflection','Whenever you activate an ability that gives an allied card Power, the Boss gains the same amount of Power on a random card.',true),
('ability_rot','Ability Rot','All allied cards with the same ability as another allied card lose 2 Power.',true),
('unnatural_evolution','Unnatural Evolution','The Boss''s cards gain +2 Power whenever one of your cards gains an additional element.',true),
('ancient_silence','Ancient Silence','Your cards cannot trigger abilities that summon additional cards or tokens.',true),
('elemental_catastrophe','Elemental Catastrophe','At the end of every even-numbered turn, randomly select one element. Allied cards with that element lose 2 Power.',true)
on conflict (id) do update set name=excluded.name,description=excluded.description,cursed=excluded.cursed;

create table if not exists public.bf_complex_roguelite_boss_catalog (
  boss_number integer primary key check(boss_number between 1 and 20),
  name text not null unique,
  archetype text not null,
  personality text not null,
  ability_ids text[] not null
);
insert into public.bf_complex_roguelite_boss_catalog values
(1,'Packula','Packmaster','Strategic',array['pack_hunter','alpha','coordinator','swarm','colony','common_bond','blocker']),
(2,'Tempest Rex','Elemental Sovereign','Unpredictable',array['symbiosis','nurture','common_bond','caretaker','predators_mark']),
(3,'Sir Hissington','Plague King','Calculating',array['venomous','toxic','poisonous','sting','swatter','lickback','overwhelm']),
(4,'Shelldon the Unbroken','Iron Colossus','Defensive',array['armored','thick_skin','reinforced','bodyguard','protector','regenerate','gigantic']),
(5,'Talon T. Terror','Apex Predator','Ruthless',array['ambush','predators_mark','finisher','overwhelm','intimidate','pursuit','opportunistic']),
(6,'Professor Tentacles','Trickster','Deceptive',array['tunnel','burrow','migratory','agile','escape_artist','dive','camouflage']),
(7,'Grizzilla','Titan','Aggressive',array['massive','heavy','gigantic','lone_hunter','trample','intimidate','pack_leader']),
(8,'The Bone Collector','Necromancer','Relentless',array['swarm','blocker','scavenge','regenerate','lickback','colony','herd']),
(9,'Skybreaker','Skybreaker','Adaptive',array['soar','dive','pursuit','ambush','echolocation','migratory','agile']),
(10,'The Abyssal Empress','Abyssal Empress','Patient',array['venomous','sting','poisonous','camouflage','dive','territorial','lickback']),
(11,'The Rootwarden','Rootwarden','Methodical',array['burrow','caretaker','thick_skin','armored','bodyguard','reinforced','territorial']),
(12,'The Hive Matriarch','Hive Matriarch','Strategic',array['colony','blocker','herd','swarm','common_bond','coordinator','pack_hunter']),
(13,'The Mirror Beast','Mirror Beast','Deceptive',array['mimicry','echolocation','camouflage','inflate','escape_artist','opportunistic']),
(14,'The Blood Broker','Blood Broker','Calculating',array['retaliation','lickback','scavenge','opportunistic','predators_mark','thick_skin']),
(15,'Frostfang, the Whiteout','Frostfang','Relentless',array['intimidate','swatter','overwhelm','territorial','camouflage','thick_skin']),
(16,'Stormcoil','Stormcoil','Unpredictable',array['zap','sting','echolocation','soar','ambush','pursuit','opportunistic']),
(17,'The Buried King','Buried King','Patient',array['burrow','tunnel','migratory','territorial','escape_artist','pursuit','coordinator']),
(18,'The Glass Regent','Glass Regent','Defensive',array['reinforced','armored','camouflage','inflate','regenerate','protector','bodyguard']),
(19,'The Wildfire','Wildfire','Aggressive',array['trample','cleave','finisher','ambush','massive','predators_mark','opportunistic']),
(20,'The Oracle of the Wild','Oracle','Adaptive',array['echolocation','nurture','coordinator','caretaker','symbiosis','colony','mimicry'])
on conflict(boss_number) do update set name=excluded.name,archetype=excluded.archetype,
  personality=excluded.personality,ability_ids=excluded.ability_ids;
alter table public.bf_complex_roguelite_boss_catalog enable row level security;
revoke all on public.bf_complex_roguelite_boss_catalog from public,anon,authenticated;

create table if not exists public.bf_complex_roguelite_event_weights (
  event_id text primary key,
  weight integer not null check(weight between 1 and 100),
  title text not null,
  description text not null
);
insert into public.bf_complex_roguelite_event_weights(event_id,weight,title,description) values
('nonexclusive_card',14,'Wild Encounter','A new non-exclusive animal joins your run and permanent collection.'),
('rogue_points',14,'Rogue Points','Find a random cache of Rogue Points.'),
('coins',11,'Coin Stash','Recover a random amount of coins.'),
('cosmetic',9,'Cosmetic Find','Discover an avatar cosmetic.'),
('pack',9,'Pack Find','Find a random three-card pack.'),
('variant',7,'Variant Find','Add a random card variant to your collection.'),
('bonus_life',6,'Bonus Life','Gain a retry life, up to three.'),
('card_restriction',6,'Temporary Setback','One run card is unavailable for the next three non-Boss battles.'),
('coin_shield',5,'Coin Shield','Add a Coin Shield to your inventory.'),
('trophy',5,'Trophy Find','Add a random trophy to your collection.'),
('fusion_cell',4,'Fusion Cell','Add a Fusion Cell to your inventory.'),
('pet_pill',3,'Pet Pill','Add a Pet Pill to your inventory.'),
('custom_voucher',3,'Custom Card Voucher','Add a Custom Card Voucher to your account.'),
('optional_boss',4,'Optional Boss','Choose whether to face an extra Boss encounter.')
on conflict(event_id) do update set weight=excluded.weight,title=excluded.title,description=excluded.description;
do $$ begin
  if (select sum(weight) from public.bf_complex_roguelite_event_weights)<>100 then
    raise exception 'Roguelite event weights must total 100 percent.';
  end if;
end $$;
alter table public.bf_complex_roguelite_event_weights enable row level security;
revoke all on public.bf_complex_roguelite_event_weights from public,anon,authenticated;

create table if not exists public.bf_complex_roguelite_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'active' check(status in ('active','awaiting_life','complete','forfeited')),
  level integer not null default 1 check(level > 0),
  streak integer not null default 0 check(streak >= 0),
  rogue_points integer not null default 0 check(rogue_points >= 0),
  bonus_lives integer not null default 0 check(bonus_lives between 0 and 3),
  phoenix_retry_pending boolean not null default false,
  recent_outcomes text[] not null default '{}',
  bosses_defeated integer not null default 0 check(bosses_defeated>=0),
  battles_won integer not null default 0 check(battles_won>=0),
  cards_played integer not null default 0 check(cards_played>=0),
  lanes_won integer not null default 0 check(lanes_won>=0),
  coins_earned bigint not null default 0 check(coins_earned>=0),
  restricted_card_id uuid,
  restriction_battles_remaining integer not null default 0 check(restriction_battles_remaining between 0 and 3),
  card_restrictions jsonb not null default '{}',
  deck_card_ids uuid[] not null default '{}',
  obtained_card_ids uuid[] not null default '{}',
  card_modifiers jsonb not null default '{}',
  relics jsonb not null default '[]',
  saved_relic_ids text[] not null default '{}',
  upgrades jsonb not null default '{}',
  shop jsonb not null default '[]',
  event jsonb,
  pending_battle jsonb,
  last_result jsonb,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create unique index if not exists bf_complex_roguelite_one_active_run
  on public.bf_complex_roguelite_runs(user_id) where status in ('active','awaiting_life');
create index if not exists bf_complex_roguelite_runs_history
  on public.bf_complex_roguelite_runs(user_id,created_at desc);
alter table public.bf_complex_roguelite_runs enable row level security;
revoke all on public.bf_complex_roguelite_runs from public,anon,authenticated;

create table if not exists public.bf_complex_roguelite_leaderboard (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  username text not null,
  highest_streak integer not null default 0,
  bosses_defeated integer not null default 0,
  battles_won integer not null default 0,
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.bf_complex_roguelite_leaderboard enable row level security;
revoke all on public.bf_complex_roguelite_leaderboard from public,anon,authenticated;

create table if not exists public.bf_complex_roguelite_requests (
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  response jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id,request_id)
);
revoke all on public.bf_complex_roguelite_requests from public,anon,authenticated;
alter table public.bf_complex_roguelite_requests enable row level security;

create table if not exists public.bf_complex_roguelite_rp_events (
  run_id uuid not null references public.bf_complex_roguelite_runs(id) on delete cascade,
  event_key text not null,
  amount integer not null,
  reason text not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(run_id,event_key)
);
alter table public.bf_complex_roguelite_rp_events enable row level security;
revoke all on public.bf_complex_roguelite_rp_events from public,anon,authenticated;

create table if not exists public.bf_complex_roguelite_turn_rewards (
  match_id uuid not null references public.bf_complex_matches(id) on delete cascade,
  run_id uuid not null references public.bf_complex_roguelite_runs(id) on delete cascade,
  turn integer not null check(turn>0),
  cards_played integer not null check(cards_played>=0),
  lanes_won integer not null check(lanes_won between 0 and 3),
  created_at timestamptz not null default clock_timestamp(),
  primary key(match_id,turn)
);
alter table public.bf_complex_roguelite_turn_rewards enable row level security;
revoke all on public.bf_complex_roguelite_turn_rewards from public,anon,authenticated;

create table if not exists public.bf_complex_roguelite_battles (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.bf_complex_roguelite_runs(id) on delete cascade,
  match_id uuid unique references public.bf_complex_matches(id) on delete set null,
  level integer not null,
  boss boolean not null default false,
  optional_boss boolean not null default false,
  retry_count integer not null default 0 check(retry_count>=0),
  opponent_name text not null,
  opponent_deck jsonb not null,
  player_deck_id uuid references public.bf_complex_decks(id) on delete set null,
  status text not null default 'prepared' check(status in ('prepared','playing','complete','lost','skipped')),
  event_id text references public.bf_complex_roguelite_event_weights(event_id),
  event_payload jsonb,
  event_rolled_at timestamptz,
  restrictions_applied boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  settled_at timestamptz
);
alter table public.bf_complex_roguelite_battles enable row level security;
revoke all on public.bf_complex_roguelite_battles from public,anon,authenticated;
alter table public.bf_complex_matches
  add column if not exists roguelite_run_id uuid references public.bf_complex_roguelite_runs(id) on delete set null;
alter table public.bf_complex_matches
  add column if not exists roguelite_battle_id uuid;
alter table public.bf_complex_matches
  add column if not exists roguelite_opponent_name text;

alter table public.bf_coin_events drop constraint if exists bf_coin_events_kind_check;
alter table public.bf_coin_events add constraint bf_coin_events_kind_check
  check(kind in ('match','level','hourly','daily','crate','minigame','care','admin',
    'paid_store','bible','market','trade','supporter','quest','raffle','trophy_purchase',
    'trophy_upgrade','trophy_upgrade_refund','complex_roguelite'));

create or replace function public.bf_roguelite_award_points(p_run uuid,p_amount integer,p_reason text)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare current_rp integer;
begin
  if p_amount=0 or p_reason is null or length(p_reason)>160 then
    select rogue_points into current_rp from public.bf_complex_roguelite_runs where id=p_run;
    return coalesce(current_rp,0);
  end if;
  insert into public.bf_complex_roguelite_rp_events(run_id,event_key,amount,reason)
  values(p_run,p_reason,p_amount,p_reason)
  on conflict do nothing;
  if not found then
    select rogue_points into current_rp from public.bf_complex_roguelite_runs where id=p_run;
    return coalesce(current_rp,0);
  end if;
  update public.bf_complex_roguelite_runs set rogue_points=greatest(0,rogue_points+p_amount),
    updated_at=clock_timestamp() where id=p_run returning rogue_points into current_rp;
  return coalesce(current_rp,0);
end $$;

create or replace function public.bf_roguelite_refresh_shop(p_run uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_complex_roguelite_runs; relic_items jsonb; result jsonb;
  bargain_discount integer:=0; mythic_discount integer:=0; ticket_discount integer:=0;
begin
  select * into r from public.bf_complex_roguelite_runs where id=p_run for update;
  if exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) item where item->>'id'='bargain_hunter') then
    bargain_discount:=5;
  end if;
  if exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) item where item->>'id'='mythic_collector') then
    mythic_discount:=10;
  end if;
  if exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) item where item->>'id'='golden_ticket') then
    ticket_discount:=5;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',picked.id,'name',picked.name,
    'description',picked.description,'cost',30,'kind','relic','purchased',false,'saved',picked.pinned)
    order by picked.pinned desc,picked.id),'[]'::jsonb)
  into relic_items
  from (
    select c.id,c.name,c.description,(c.id=any(r.saved_relic_ids)) pinned
    from public.bf_complex_roguelite_relics c
    where not c.cursed and not exists(
      select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) owned
      where owned->>'id'=c.id
    )
    order by (c.id=any(r.saved_relic_ids)) desc,gen_random_uuid()
    limit 3
  ) picked;
  select jsonb_build_array(
    jsonb_build_object('id','air_pack','name','Air Pack','description','3 random Air cards · 5% Mythic, 10% Legendary chance each','cost',20-bargain_discount-ticket_discount,'base_cost',20-bargain_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
    jsonb_build_object('id','earth_pack','name','Earth Pack','description','3 random Earth cards · 5% Mythic, 10% Legendary chance each','cost',20-bargain_discount-ticket_discount,'base_cost',20-bargain_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
    jsonb_build_object('id','water_pack','name','Water Pack','description','3 random Water cards · 5% Mythic, 10% Legendary chance each','cost',20-bargain_discount-ticket_discount,'base_cost',20-bargain_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
    jsonb_build_object('id','wild_pack','name','Wild Pack','description','3 random cards · 5% Mythic, 10% Legendary chance each','cost',20-bargain_discount-ticket_discount,'base_cost',20-bargain_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
    jsonb_build_object('id','mythic_pack','name','Mythic Pack','description','3 cards, including at least 1 guaranteed Mythic','cost',80-mythic_discount-ticket_discount,'base_cost',80-mythic_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
    jsonb_build_object('id','draft_pack_16','name','16-card Draft Pack','description','Add 16 random cards to this run and your permanent collection.','cost',1000,'currency','coins','kind','draft_pack','purchased',false),
    jsonb_build_object('id','bonus_life','name','Bonus Life','description','Keep one more retry available · maximum 3','cost',100,'kind','upgrade','purchased',false),
    jsonb_build_object('id','turn1_draw','name','Extra Turn 1 Draw','description','Draw one additional card on Turn 1 of every battle','cost',40,'kind','upgrade','purchased',coalesce((r.upgrades->>'turn1_draw')::boolean,false)),
    jsonb_build_object('id','turn2_draw','name','Extra Turn 2 Draw','description','Draw one additional card on Turn 2 of every battle','cost',50,'kind','upgrade','purchased',coalesce((r.upgrades->>'turn2_draw')::boolean,false))
  )||relic_items into result;
  return result;
end $$;

create or replace function public.bf_roguelite_grant_card(p_user uuid,p_catalog uuid)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare c record; image_path text; result uuid;
begin
  select * into c from public.bf_active_animal_catalog where id=p_catalog;
  if not found then raise exception 'That card is not available in the current catalog.'; end if;
  select d.image_path into image_path from public.bf_shared_defaults d
    where d.identity='animal:'||p_catalog::text;
  insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,
    description,shared_image_path)
  values(p_user,c.name,c.element,c.power,'Animal',c.rarity,c.id,c.species,c.art_seed,'',image_path)
  on conflict(owner_id,source_catalog_id) where source_catalog_id is not null
  do update set copies=least(public.cards.copies+1,99)
  returning id into result;
  return result;
end $$;

create or replace function public.bf_roguelite_bot_name(p_index integer)
returns text language plpgsql immutable as $$
declare names text[]:=array[
  'Otterly Swift','Mole-ificent','Paw McCartney','Hare Jordan','Fur-gie','Clawdia Purrington',
  'Purrlock Holmes','Bear Grylls','Al Paca-chino','Moo-donna','Tina Spay','Bark Wahlberg',
  'Fuzzy Wuzzy','Dolly Purrton','Meowly Cyrus','Leonardo DiCatrio','Paw Revere','Catthew McConaughey',
  'Fur-dinand','Wool Smith','Meryl Sheep','Hugh Jackrabbit','Llama Del Rey','Otter Space',
  'Quack Sparrow','Hamlet the Pig','Crocodile Dundee','Mane Attraction','Paw-drey Hepburn','Purrseus',
  'Baa-rack O-Llama','Mittens McGraw','Winnie the Pooch','Squirrel Lock Holmes','Hiss Hemsworth',
  'Hedgehog Day','Raccoon City','Duck Norris','Cat Benatar','Paw-lice Academy','Mothra Stewart',
  'Bunny DeVito','Aardvark Twain','Fawn Jovi','Gopher Broke','Panda Express','Bee Arthur',
  'Salmon Rushdie','Elvis Parsley','Deerly Beloved','Marmot Freeman','Seal Team Six','Flamingo Starr',
  'Fox Mulder','Drew Hareymore','Gnu Direction','Fur Real','Mantis Toboggan','Cheetah Rivera',
  'Roar-y McIlroy','Wildebeest Mode','Tad Pole','Lady Bug','Bison Tannen','Kangaroo Jack',
  'Turtle Recall','Pigeon Forge','Lynx Lohan','Crabby Patty','Goose Springsteen','Rita Ora-ngutan',
  'Chimpanzee Chan','Pug Life','Wolf Blitzer','Bobcat Ross','Swan Solo','Koala Lumpur',
  'Macaque-a-Doodle','Dachshund Through the Snow','Cobra Kai','Owl Pacino','Mink Pink','Fur-guson',
  'Dolph Lundgren','Hawkward','Hound Solo','Mantis Shrugged','Prawn Connery','Cat Sajak',
  'Mule-y Cyrus','Arctic Monkeys','Elk-beth Taylor','Possum Kingdom','Otterly Unbothered','Frogurt',
  'Beaver Cleaver','Puma Thurman','Snail Armstrong','Purrcy Jackson','Seal-ena Gomez','Yakety Yak'
];
begin
  return names[greatest(1,least(coalesce(p_index,1),array_length(names,1)))];
end $$;

create or replace function public.bf_roguelite_state()
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); result jsonb; board jsonb;
begin
  if uid is null then raise exception 'Sign in to open Complex Roguelite.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'position',ranked.position,'username',ranked.username,'highest_streak',ranked.highest_streak,
    'bosses_defeated',ranked.bosses_defeated,'battles_won',ranked.battles_won
  ) order by ranked.highest_streak desc,ranked.bosses_defeated desc,ranked.battles_won desc,
    ranked.updated_at,ranked.user_id),'[]'::jsonb)
  into board
  from (
    select row_number() over(order by l.highest_streak desc,l.bosses_defeated desc,l.battles_won desc,
      l.updated_at,l.user_id)::integer position,
      l.username,l.highest_streak,l.bosses_defeated,l.battles_won,l.updated_at,l.user_id
    from public.bf_complex_roguelite_leaderboard l
    where l.highest_streak>0
    order by l.highest_streak desc,l.bosses_defeated desc,l.battles_won desc,l.updated_at,l.user_id
    limit 100
  ) ranked;
  select public.bf_roguelite_run_json(r.id) into result
  from public.bf_complex_roguelite_runs r
  where r.user_id=uid
  order by (r.status in ('active','awaiting_life')) desc,r.created_at desc limit 1;
  return jsonb_build_object('run',result,'leaderboard',board);
end $$;

create or replace function public.bf_roguelite_card_json(p_card public.cards,p_modifier jsonb,p_run_copies integer default 1)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object('id',p_card.id,'name',p_card.name,
    'rarity',coalesce(p_modifier->>'rarity',p_card.rarity),
    'power',p_card.power+coalesce((p_modifier->>'power')::integer,0),
    'elements',to_jsonb(array_remove(array[p_card.element,p_card.secondary_element,p_card.tertiary_element],null)
      || array(select jsonb_array_elements_text(coalesce(p_modifier->'elements','[]'::jsonb)))),
    'complex_ability_id',coalesce(p_modifier->>'ability_id',
      (select catalog.complex_ability_id from public.bf_animal_catalog catalog where catalog.id=p_card.source_catalog_id)),
    'image_path',coalesce(p_card.shared_image_path,p_card.image_path),'run_copies',p_run_copies,
    'run_modifier',p_modifier)
$$;

create or replace function public.bf_roguelite_run_json(p_run uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare r public.bf_complex_roguelite_runs; cards jsonb; deck jsonb; wallet_balance bigint;
begin
  select * into r from public.bf_complex_roguelite_runs where id=p_run;
  if not found then return null; end if;
  select coalesce(w.balance,0) into wallet_balance from public.bf_wallets w where w.user_id=r.user_id;
  select coalesce(jsonb_agg(public.bf_roguelite_card_json(c,
    coalesce(r.card_modifiers->c.id::text,'{}'::jsonb),pool.run_copies) order by c.name),'[]'::jsonb)
  into cards
  from (select owned.card_id,count(*)::integer run_copies from unnest(r.obtained_card_ids) owned(card_id)
    group by owned.card_id) pool
  join public.cards c on c.id=pool.card_id and c.owner_id=r.user_id;
  select coalesce(jsonb_agg(card order by idx),'[]'::jsonb) into deck
  from unnest(r.deck_card_ids) with ordinality d(card_id,idx)
  join public.cards c on c.id=d.card_id and c.owner_id=r.user_id
  cross join lateral (select public.bf_roguelite_card_json(c,
    coalesce(r.card_modifiers->c.id::text,'{}'::jsonb),1) card) v;
  return jsonb_build_object(
    'id',r.id,'status',r.status,'level',r.level,'streak',r.streak,'rogue_points',r.rogue_points,
    'bonus_lives',r.bonus_lives,'phoenix_retry_pending',r.phoenix_retry_pending,
    'wallet_coins',coalesce(wallet_balance,0),'deck',deck,'obtained_cards',cards,
    'relics',r.relics,'shop',r.shop,'event',r.event,'pending_battle',r.pending_battle,
    'card_modifiers',r.card_modifiers,'upgrades',r.upgrades,
    'recent_outcomes',to_jsonb(r.recent_outcomes),'bosses_defeated',r.bosses_defeated,
    'battles_won',r.battles_won,'cards_played',r.cards_played,'lanes_won',r.lanes_won,
    'coins_earned',r.coins_earned,'restricted_card_id',r.restricted_card_id,
    'restriction_battles_remaining',r.restriction_battles_remaining,'card_restrictions',r.card_restrictions,
    'last_result',r.last_result,'updated_at',r.updated_at
  );
end $$;

create or replace function public.bf_roguelite_start(p_request uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); prior jsonb; wallet public.bf_wallets; new_run public.bf_complex_roguelite_runs;
  selected record; card_id uuid; ids uuid[]:='{}'; i integer:=0; pool_count integer;
begin
  if uid is null then raise exception 'Sign in to begin a run.'; end if;
  if p_request is null then raise exception 'Start request is invalid.'; end if;
  select response into prior from public.bf_complex_roguelite_requests where user_id=uid and request_id=p_request;
  if prior is not null then return prior; end if;
  perform pg_advisory_xact_lock(hashtextextended('roguelite:'||uid::text,0));
  select public.bf_roguelite_run_json(id) into prior from public.bf_complex_roguelite_runs
    where user_id=uid and status in ('active','awaiting_life') order by created_at desc limit 1;
  if prior is not null then return jsonb_build_object('run',prior,'leaderboard',public.bf_roguelite_state()->'leaderboard'); end if;
  select count(*) into pool_count from public.bf_active_animal_catalog a
    join public.bf_animal_catalog catalog on catalog.id=a.id
    where catalog.complex_ability_id is not null
      and not coalesce((select d.exclusive from public.bf_shared_defaults d where d.identity='animal:'||a.id::text),false);
  if pool_count<16 then raise exception 'At least 16 eligible animal cards are needed to draft a run.'; end if;
  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  select * into wallet from public.bf_wallets where user_id=uid for update;
  if wallet.balance<2000 then raise exception 'A run costs 2,000 coins. Your balance is too low.'; end if;
  update public.bf_wallets set balance=balance-2000,updated_at=clock_timestamp() where user_id=uid;
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
  values(uid,'roguelite-entry:'||p_request::text,'complex_roguelite',-2000,
    jsonb_build_object('source','complex_roguelite_entry','request_id',p_request));
  insert into public.bf_complex_roguelite_runs(user_id,status,level,streak,rogue_points,bonus_lives)
  values(uid,'active',1,0,0,0) returning * into new_run;
  for selected in
    select pick.id,pick.name,pick.element,pick.power,pick.rarity,pick.species,pick.art_seed,
      pick.complex_ability_id,pick.image_path
    from generate_series(1,16) draw
    cross join lateral (
      select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,catalog.complex_ability_id,
        s.image_path
      from public.bf_active_animal_catalog a
      join public.bf_animal_catalog catalog on catalog.id=a.id
      left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
      where catalog.complex_ability_id is not null and not coalesce(s.exclusive,false)
      order by gen_random_uuid() limit 1
    ) pick
  loop
    select c.id into card_id from public.cards c where c.owner_id=uid and c.source_catalog_id=selected.id for update;
    if card_id is null then
      insert into public.cards(owner_id,name,element,power,category,rarity,
        source_catalog_id,species,art_seed,description,shared_image_path)
      values(uid,selected.name,selected.element,selected.power,'Animal',selected.rarity,
        selected.id,selected.species,selected.art_seed,'',selected.image_path)
      returning id into card_id;
    else
      update public.cards set copies=least(copies+1,99) where id=card_id;
    end if;
    ids:=array_append(ids,card_id);
    card_id:=null;
  end loop;
  update public.bf_complex_roguelite_runs set deck_card_ids=ids,obtained_card_ids=ids,updated_at=clock_timestamp()
    where id=new_run.id returning * into new_run;
  update public.bf_complex_roguelite_runs set shop=public.bf_roguelite_refresh_shop(new_run.id),
    updated_at=clock_timestamp() where id=new_run.id;
  select jsonb_build_object('run',public.bf_roguelite_run_json(new_run.id),'leaderboard',public.bf_roguelite_state()->'leaderboard')
  into prior;
  insert into public.bf_complex_roguelite_requests(user_id,request_id,response) values(uid,p_request,prior);
  return prior;
end $$;

create or replace function public.bf_roguelite_action(p_request uuid,p_action text,p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid(); r public.bf_complex_roguelite_runs; replay jsonb; item jsonb;
  item_id text; price integer; card_uuid uuid; modifier jsonb; amount integer; new_rarity text;
  current_rarity text; current_ability text; element_name text; ability_name text; catalog_id uuid; granted_id uuid;
  deck_ids uuid[]; counter integer; draw_rarity text; element_filter text; event_choice text;
  base_elements text[]; selected record; boss_config public.bf_complex_roguelite_boss_catalog;
  boss_relics jsonb; boss_deck jsonb; boss_id uuid;
begin
  if uid is null then raise exception 'Sign in to update this run.'; end if;
  if p_request is null or p_action not in ('buy_shop_item','save_relic','upgrade_card','edit_deck','choose_event','skip_boss','forfeit_run') then
    raise exception 'This Roguelite action is invalid.';
  end if;
  select response into replay from public.bf_complex_roguelite_requests
    where user_id=uid and request_id=p_request;
  if replay is not null then return replay; end if;
  select * into r from public.bf_complex_roguelite_runs
    where user_id=uid and status in ('active','awaiting_life')
    order by created_at desc limit 1 for update;
  if not found then raise exception 'There is no active Roguelite run.'; end if;
  if r.status='awaiting_life' and p_action<>'forfeit_run' then
    raise exception 'Retry or forfeit this battle before changing your run.';
  end if;

  if p_action='edit_deck' then
    select array_agg(value::uuid order by ordinality) into deck_ids
    from jsonb_array_elements_text(coalesce(p_payload->'card_ids','[]'::jsonb)) with ordinality;
    if coalesce(cardinality(deck_ids),0)<>16 then raise exception 'Choose exactly 16 cards for this run deck.'; end if;
    if exists(select 1 from unnest(deck_ids) selected(card_id)
      where not selected.card_id=any(r.obtained_card_ids)) then
      raise exception 'Run decks can only use cards collected during this run.';
    end if;
    if exists(select selected.card_id from unnest(deck_ids) selected(card_id)
      group by selected.card_id
      having count(*)>(select count(*) from unnest(r.obtained_card_ids) pool(card_id)
        where pool.card_id=selected.card_id)) then
      raise exception 'Your deck cannot use more copies than this run has collected.';
    end if;
    update public.bf_complex_roguelite_runs set deck_card_ids=deck_ids,updated_at=clock_timestamp() where id=r.id;

  elsif p_action='save_relic' then
    item_id:=p_payload->>'item_id';
    if not exists(select 1 from public.bf_complex_roguelite_relics where id=item_id and not cursed) then
      raise exception 'That relic is not available to save.';
    end if;
    if not exists(select 1 from jsonb_array_elements(r.shop) offer
      where offer->>'id'=item_id and offer->>'kind'='relic') then
      raise exception 'That relic is not in the current shop.';
    end if;
    if exists(select 1 from jsonb_array_elements(r.relics) owned where owned->>'id'=item_id) then
      raise exception 'That relic is already part of this run.';
    end if;
    update public.bf_complex_roguelite_runs set
      saved_relic_ids=case when item_id=any(saved_relic_ids)
        then array_remove(saved_relic_ids,item_id) else array[item_id] end,
      shop=(select jsonb_agg(case when value->>'id'=item_id
        then jsonb_set(value,'{saved}',to_jsonb(not (item_id=any(r.saved_relic_ids))),true)
        else value end) from jsonb_array_elements(shop) value),
      updated_at=clock_timestamp() where id=r.id;

  elsif p_action='buy_shop_item' then
    item_id:=p_payload->>'item_id';
    select value into item from jsonb_array_elements(r.shop) value where value->>'id'=item_id;
    if item is null or coalesce((item->>'purchased')::boolean,false) then raise exception 'That shop item is no longer available.'; end if;
    price:=(item->>'cost')::integer;
    if item->>'currency'='coins' then
      insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
      update public.bf_wallets set balance=balance-price,updated_at=clock_timestamp()
        where user_id=uid and balance>=price;
      if not found then raise exception 'You need % more coins for that purchase.',
        greatest(0,price-coalesce((select balance from public.bf_wallets where user_id=uid),0)); end if;
      insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
        values(uid,'roguelite-purchase:'||p_request::text,'complex_roguelite',-price,
          jsonb_build_object('source','complex_roguelite_draft_pack','run_id',r.id));
    else
      if r.rogue_points<price then raise exception 'You need % more Rogue Points for that purchase.',price-r.rogue_points; end if;
      update public.bf_complex_roguelite_runs set rogue_points=rogue_points-price,updated_at=clock_timestamp() where id=r.id;
    end if;
    if item->>'kind'='relic' then
      if exists(select 1 from jsonb_array_elements(r.relics) owned where owned->>'id'=item_id) then
        raise exception 'That relic is already part of this run.';
      end if;
      update public.bf_complex_roguelite_runs set relics=relics||jsonb_build_array(jsonb_build_object(
        'id',item->>'id','name',item->>'name','description',item->>'description','cursed',false,'locked',false)),
        saved_relic_ids=array_remove(saved_relic_ids,item_id),
        shop=(select jsonb_agg(case when value->>'id'=item_id then jsonb_set(value,'{purchased}','true'::jsonb) else value end)
          from jsonb_array_elements(shop) value),updated_at=clock_timestamp()
      where id=r.id;
      if item_id='lucky_purse' then
        perform public.bf_roguelite_award_points(r.id,20,'relic:lucky_purse:'||r.id::text);
      elsif item_id='ability_crystal' then
        select deck.card_id,coalesce(r.card_modifiers->deck.card_id::text->>'ability_id',catalog.complex_ability_id)
          into card_uuid,current_ability
        from unnest(r.deck_card_ids) deck(card_id)
        join public.cards c on c.id=deck.card_id and c.owner_id=uid
        join public.bf_animal_catalog catalog on catalog.id=c.source_catalog_id
        order by gen_random_uuid() limit 1;
        if card_uuid is null then raise exception 'No card is available for Ability Crystal.'; end if;
        select id into ability_name from public.bf_complex_ability_catalog
          where id is distinct from current_ability and id<>'freeze'
          order by gen_random_uuid() limit 1;
        if ability_name is null then raise exception 'No different ability is available for Ability Crystal.'; end if;
        update public.bf_complex_roguelite_runs set card_modifiers=jsonb_set(card_modifiers,
          array[card_uuid::text],coalesce(card_modifiers->card_uuid::text,'{}'::jsonb)||jsonb_build_object('ability_id',ability_name),true)
          where id=r.id;
      end if;
    elsif item->>'kind'='pack' then
      element_filter:=case item_id when 'air_pack' then 'Air' when 'earth_pack' then 'Earth' when 'water_pack' then 'Water' else null end;
      for counter in 1..3 loop
        if item_id='mythic_pack' and counter=1 then draw_rarity:='mythical';
        else
          draw_rarity:=case when random()<0.05 then 'mythical' when random()<0.105263 then 'legendary' else null end;
        end if;
        select a.id into catalog_id from public.bf_active_animal_catalog a
          join public.bf_animal_catalog catalog on catalog.id=a.id
          left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
          where catalog.complex_ability_id is not null and (element_filter is null or a.element=element_filter)
            and (draw_rarity is null or a.rarity=draw_rarity)
            and not coalesce(sd.exclusive,false)
          order by gen_random_uuid() limit 1;
        if catalog_id is null then
          if item_id='mythic_pack' and counter=1 then
            raise exception 'No eligible Mythical cards are available for this pack right now.';
          end if;
          select a.id into catalog_id from public.bf_active_animal_catalog a
            join public.bf_animal_catalog catalog on catalog.id=a.id
            left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
            where catalog.complex_ability_id is not null and (element_filter is null or a.element=element_filter)
              and not coalesce(sd.exclusive,false)
            order by gen_random_uuid() limit 1;
        end if;
        if catalog_id is null then raise exception 'No eligible cards are available for that pack.'; end if;
        granted_id:=public.bf_roguelite_grant_card(uid,catalog_id);
        update public.bf_complex_roguelite_runs set obtained_card_ids=array_append(obtained_card_ids,granted_id)
          where id=r.id;
        catalog_id:=null;
      end loop;
      update public.bf_complex_roguelite_runs set shop=(select jsonb_agg(
        case when value->>'id'=item_id then
          jsonb_set(jsonb_set(value,'{purchased}','true'::jsonb),'{ticket_discount}','false'::jsonb)
        when (value->>'ticket_discount')::boolean is true then
          jsonb_set(jsonb_set(value,'{cost}',value->'base_cost'),'{ticket_discount}','false'::jsonb)
        else value end)
        from jsonb_array_elements(shop) value),updated_at=clock_timestamp() where id=r.id;
    elsif item->>'kind'='upgrade' then
      if item_id='bonus_life' then
        if r.bonus_lives>=3 then raise exception 'You already have the maximum of three Bonus Lives.'; end if;
        update public.bf_complex_roguelite_runs set bonus_lives=bonus_lives+1 where id=r.id;
      elsif item_id in ('turn1_draw','turn2_draw') then
        if coalesce((r.upgrades->>item_id)::boolean,false) then raise exception 'That extra draw is already active for this run.'; end if;
        update public.bf_complex_roguelite_runs set upgrades=jsonb_set(upgrades,array[item_id],'true'::jsonb,true) where id=r.id;
      else raise exception 'That upgrade is unavailable.'; end if;
      update public.bf_complex_roguelite_runs set shop=(select jsonb_agg(
        case when value->>'id'=item_id then jsonb_set(value,'{purchased}','true'::jsonb) else value end)
        from jsonb_array_elements(shop) value),updated_at=clock_timestamp() where id=r.id;
    elsif item->>'kind'='draft_pack' then
      for selected in
        select pick.id from generate_series(1,16) draw
        cross join lateral (
          select a.id from public.bf_active_animal_catalog a
          join public.bf_animal_catalog catalog on catalog.id=a.id
          left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
          where catalog.complex_ability_id is not null and not coalesce(sd.exclusive,false)
          order by gen_random_uuid() limit 1
        ) pick
      loop
        granted_id:=public.bf_roguelite_grant_card(uid,selected.id);
        update public.bf_complex_roguelite_runs set obtained_card_ids=array_append(obtained_card_ids,granted_id)
          where id=r.id;
      end loop;
      update public.bf_complex_roguelite_runs set
        shop=(select jsonb_agg(case when value->>'id'=item_id then jsonb_set(value,'{purchased}','true'::jsonb) else value end)
          from jsonb_array_elements(shop) value),updated_at=clock_timestamp() where id=r.id;
    else raise exception 'That shop item cannot be purchased.'; end if;

  elsif p_action='upgrade_card' then
    card_uuid:=(p_payload->>'card_id')::uuid;
    if not card_uuid=any(r.deck_card_ids) then raise exception 'Upgrades can only be applied to cards in your run deck.'; end if;
    select coalesce(r.card_modifiers->card_uuid::text,'{}'::jsonb) into modifier;
    case p_payload->>'upgrade'
      when 'power' then
        amount:=coalesce((modifier->>'power')::integer,0);
        if amount>=6 then raise exception 'This card has reached its six Power upgrades.'; end if;
        price:=10; modifier:=jsonb_set(modifier,'{power}',to_jsonb(amount+1),true);
      when 'ability' then
        price:=10;
        select coalesce(modifier->>'ability_id',catalog.complex_ability_id)
          into current_ability from public.cards c
          join public.bf_animal_catalog catalog on catalog.id=c.source_catalog_id
          where c.id=card_uuid and c.owner_id=uid;
        select id into ability_name from public.bf_complex_ability_catalog
          where id is distinct from current_ability
            and id<>'freeze'
          order by gen_random_uuid() limit 1;
        if ability_name is null then raise exception 'No alternate ability is available.'; end if;
        modifier:=jsonb_set(modifier,'{ability_id}',to_jsonb(ability_name),true);
      when 'rarity' then
        price:=50;
        select coalesce(modifier->>'rarity',rarity) into current_rarity
          from public.cards where id=card_uuid and owner_id=uid;
        new_rarity:=case current_rarity when 'common' then 'uncommon' when 'uncommon' then 'rare'
          when 'rare' then 'epic' when 'epic' then 'legendary' when 'legendary' then 'mythical' else null end;
        if new_rarity is null then raise exception 'This card cannot gain a higher rarity.'; end if;
        modifier:=jsonb_set(modifier,'{rarity}',to_jsonb(new_rarity),true);
      when 'element' then
        price:=35;
        select array_remove(array[c.element,c.secondary_element,c.tertiary_element],null) into base_elements
          from public.cards c where c.id=card_uuid and c.owner_id=uid;
        select value into element_name from unnest(array['Air','Earth','Water']) value
          where not value=any(coalesce(base_elements,array[]::text[]))
            and not value=any(array(select jsonb_array_elements_text(coalesce(modifier->'elements','[]'::jsonb))))
          order by random() limit 1;
        if element_name is null then raise exception 'This card already has all three elements.'; end if;
        modifier:=jsonb_set(modifier,'{elements}',coalesce(modifier->'elements','[]'::jsonb)||jsonb_build_array(element_name),true);
      else raise exception 'That card upgrade is invalid.';
    end case;
    if r.rogue_points<price then raise exception 'You need % more Rogue Points for that upgrade.',price-r.rogue_points; end if;
    update public.bf_complex_roguelite_runs set rogue_points=rogue_points-price,
      card_modifiers=jsonb_set(card_modifiers,array[card_uuid::text],modifier,true),updated_at=clock_timestamp() where id=r.id;

  elsif p_action='choose_event' then
    event_choice:=p_payload->>'choice';
    if r.event is null or r.event->>'id'<>'optional_boss' then raise exception 'There is no optional Boss event waiting for a choice.'; end if;
    if event_choice='skip_boss_event' then
      update public.bf_complex_roguelite_runs set event=null,updated_at=clock_timestamp() where id=r.id;
    elsif event_choice='fight_boss' then
      select * into boss_config from public.bf_complex_roguelite_boss_catalog order by gen_random_uuid() limit 1;
      select coalesce(jsonb_agg(jsonb_build_object('id',curse.id,'name',curse.name,'description',curse.description)),'[]'::jsonb)
        into boss_relics from (select * from public.bf_complex_roguelite_relics
          where cursed order by gen_random_uuid() limit greatest(1,least(50,r.level/50))) curse;
      select coalesce(jsonb_agg(jsonb_build_object('cardId',picked.id::text,'name',picked.name,
        'rarity',picked.rarity,'elements',jsonb_build_array(picked.element),
        'abilityId',picked.ability_id,'category','Animal') order by picked.priority,gen_random_uuid()),'[]'::jsonb)
        into boss_deck from (
          select a.id,a.name,a.rarity,a.element,catalog.complex_ability_id ability_id,
            case when catalog.complex_ability_id=any(boss_config.ability_ids) then 0 else 1 end priority
          from public.bf_active_animal_catalog a join public.bf_animal_catalog catalog on catalog.id=a.id
          left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
          where catalog.complex_ability_id is not null and not coalesce(sd.exclusive,false)
          order by priority,gen_random_uuid() limit 16
        ) picked;
      insert into public.bf_complex_roguelite_battles(run_id,level,boss,optional_boss,opponent_name,opponent_deck)
        values(r.id,r.level,true,true,boss_config.name,jsonb_build_object(
          'cards',boss_deck,'boss_power_bonus',5+floor(random()*6)::integer,'power_ceiling',0,
          'boss_archetype',boss_config.archetype,'cursed_relics',boss_relics
        )) returning id into boss_id;
      update public.bf_complex_roguelite_runs set event=null,pending_battle=jsonb_build_object(
        'id',boss_id,'match_id',null,'boss',true,'optional',true,'opponent_name',boss_config.name,
        'cursed_relics',boss_relics
      ),updated_at=clock_timestamp() where id=r.id;
    else raise exception 'Choose whether to face or skip this Boss.'; end if;

  elsif p_action='skip_boss' then
    if coalesce((r.pending_battle->>'boss')::boolean,false) is not true
      or coalesce((r.pending_battle->>'optional')::boolean,false) is not true then
      raise exception 'Only optional Boss encounters can be skipped.';
    end if;
    update public.bf_complex_roguelite_battles set status='skipped'
      where id=(r.pending_battle->>'id')::uuid and run_id=r.id and status='prepared';
    update public.bf_complex_roguelite_runs set pending_battle=null,
      event=null,updated_at=clock_timestamp() where id=r.id;

  elsif p_action='forfeit_run' then
    update public.bf_complex_roguelite_runs set status='forfeited',streak=0,pending_battle=null,event=null,
      last_result=jsonb_build_object('outcome','forfeit','points_earned',0,'streak',0,
        'summary','Run forfeited. Your highest streak remains on the leaderboard.'),
      updated_at=clock_timestamp() where id=r.id;
  end if;

  select jsonb_build_object('run',public.bf_roguelite_run_json(r.id),'leaderboard',public.bf_roguelite_state()->'leaderboard')
    into replay;
  insert into public.bf_complex_roguelite_requests(user_id,request_id,response) values(uid,p_request,replay);
  return replay;
end $$;

create or replace function public.bf_roguelite_record_turn(p_match uuid,p_turn integer,p_played_cards integer,p_lane_wins integer)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.bf_complex_matches; b public.bf_complex_roguelite_battles;
  r public.bf_complex_roguelite_runs; amount integer;
  inserted integer;
begin
  select * into m from public.bf_complex_matches where id=p_match;
  if not found or m.roguelite_run_id is null or m.roguelite_battle_id is null then
    raise exception 'This is not a Roguelite match.';
  end if;
  if p_turn<1 or p_played_cards<0 or p_played_cards>16 or p_lane_wins<0 or p_lane_wins>3 then
    raise exception 'Roguelite turn rewards are invalid.';
  end if;
  select * into b from public.bf_complex_roguelite_battles where id=m.roguelite_battle_id
    and run_id=m.roguelite_run_id for update;
  if not found or b.status not in ('playing','complete','lost') then raise exception 'Roguelite battle reward is unavailable.'; end if;
  select * into r from public.bf_complex_roguelite_runs where id=m.roguelite_run_id;
  insert into public.bf_complex_roguelite_turn_rewards(match_id,run_id,turn,cards_played,lanes_won)
    values(p_match,m.roguelite_run_id,p_turn,p_played_cards,p_lane_wins)
    on conflict(match_id,turn) do nothing;
  get diagnostics inserted=row_count;
  if inserted=0 then return 0; end if;
  amount:=p_played_cards+p_lane_wins;
  if p_lane_wins>0 and exists(select 1 from jsonb_array_elements(r.relics) relic where relic->>'id'='lane_investor') then
    amount:=amount+1;
  end if;
  if amount>0 then perform public.bf_roguelite_award_points(m.roguelite_run_id,amount,
    'turn:'||p_match::text||':'||p_turn::text); end if;
  update public.bf_complex_roguelite_runs set cards_played=cards_played+p_played_cards,
    lanes_won=lanes_won+p_lane_wins,updated_at=clock_timestamp()
  where id=m.roguelite_run_id;
  return amount;
end $$;

create or replace function public.bf_roguelite_roll_event(p_run uuid,p_battle uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  r public.bf_complex_roguelite_runs; b public.bf_complex_roguelite_battles;
  roll integer:=1+floor(random()*100)::integer; selected public.bf_complex_roguelite_event_weights;
  v_event_payload jsonb; reward_text text; item_id uuid; item_name text; cosmetic_key text; award integer;
  category text; element_filter text; card_id uuid; counter integer; rarity_pick text; rarity_roll double precision;
  event_order text[]:=array['nonexclusive_card','rogue_points','coins','cosmetic','pack','variant',
    'bonus_life','card_restriction','coin_shield','trophy','fusion_cell','pet_pill','custom_voucher','optional_boss'];
begin
  select * into b from public.bf_complex_roguelite_battles where id=p_battle and run_id=p_run for update;
  if not found then raise exception 'Roguelite event battle not found.'; end if;
  if b.event_rolled_at is not null then return b.event_payload; end if;
  select * into r from public.bf_complex_roguelite_runs where id=p_run for update;
  if not found then raise exception 'Roguelite run not found.'; end if;
  select choice.event_id,choice.weight,choice.title,choice.description into selected from (
    select w.*,sum(w.weight) over(order by array_position(event_order,w.event_id)) cumulative
    from public.bf_complex_roguelite_event_weights w
  ) choice where roll<=choice.cumulative
  order by choice.cumulative limit 1;
  if not found then raise exception 'Roguelite event weights are incomplete.'; end if;
  reward_text:=selected.description;

  case selected.event_id
    when 'nonexclusive_card' then
      select a.id,a.name into item_id,item_name
      from public.bf_active_animal_catalog a join public.bf_animal_catalog catalog on catalog.id=a.id
      left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
      where catalog.complex_ability_id is not null and not coalesce(sd.exclusive,false)
      order by gen_random_uuid() limit 1;
      if item_id is not null then
        card_id:=public.bf_roguelite_grant_card(r.user_id,item_id);
        update public.bf_complex_roguelite_runs set obtained_card_ids=array_append(obtained_card_ids,card_id) where id=p_run;
        reward_text:='Added '||item_name||' to this run and your collection.';
      else
        perform public.bf_roguelite_award_points(p_run,5+case when exists(select 1 from jsonb_array_elements(r.relics) relic
          where relic->>'id'='treasure_map') then 10 else 0 end,'event-fallback:'||p_battle::text);
        reward_text:='No eligible card was available, so you found 5 RP instead.';
      end if;
    when 'rogue_points' then
      award:=(1+floor(random()*20)::integer)*5+
        case when exists(select 1 from jsonb_array_elements(r.relics) relic where relic->>'id'='treasure_map') then 10 else 0 end;
      perform public.bf_roguelite_award_points(p_run,award,'event:'||p_battle::text);
      reward_text:='Found '||award::text||' Rogue Points.';
    when 'coins' then
      award:=(1+floor(random()*10)::integer)*100;
      insert into public.bf_wallets(user_id) values(r.user_id) on conflict do nothing;
      update public.bf_wallets set balance=balance+award,updated_at=clock_timestamp() where user_id=r.user_id;
      insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
      values(r.user_id,'roguelite-event:'||p_battle::text,'complex_roguelite',award,
        jsonb_build_object('source','roguelite_event','run_id',p_run,'battle_id',p_battle));
      update public.bf_complex_roguelite_runs set coins_earned=coins_earned+award where id=p_run;
      reward_text:='Found '||award::text||' coins.';
    when 'cosmetic' then
      select c.cosmetic_type,c.cosmetic_key,c.display_name into category,cosmetic_key,item_name
      from public.bf_avatar_cosmetic_catalog c
      where not c.is_exclusive and not exists(select 1 from public.bf_avatar_cosmetics o where o.user_id=r.user_id
        and o.cosmetic_type=c.cosmetic_type and o.cosmetic_key=c.cosmetic_key)
      order by gen_random_uuid() limit 1;
      if cosmetic_key is null then
        perform public.bf_roguelite_award_points(p_run,5+case when exists(select 1 from jsonb_array_elements(r.relics) relic
          where relic->>'id'='treasure_map') then 10 else 0 end,'event-fallback:'||p_battle::text);
        reward_text:='Every cosmetic is already owned, so you found 5 RP instead.';
      else
        insert into public.bf_avatar_cosmetics(user_id,cosmetic_type,cosmetic_key,source)
          values(r.user_id,category,cosmetic_key,'legacy') on conflict do nothing;
        reward_text:='Unlocked the '||item_name||' cosmetic.';
      end if;
    when 'pack' then
  element_filter:=(array['Air','Earth','Water'])[1+floor(random()*3)::integer];
      for counter in 1..3 loop
        rarity_roll:=random();
        rarity_pick:=case when rarity_roll<0.05 then 'mythical' when rarity_roll<0.15 then 'legendary' else null end;
        select a.id into item_id from public.bf_active_animal_catalog a
        join public.bf_animal_catalog catalog on catalog.id=a.id
        left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
        where catalog.complex_ability_id is not null and a.element=element_filter
          and (rarity_pick is null or a.rarity=rarity_pick)
          and not coalesce(sd.exclusive,false) order by gen_random_uuid() limit 1;
        if item_id is null and rarity_pick is not null then
          select a.id into item_id from public.bf_active_animal_catalog a
          join public.bf_animal_catalog catalog on catalog.id=a.id
          left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
          where catalog.complex_ability_id is not null and a.rarity=rarity_pick
            and not coalesce(sd.exclusive,false) order by gen_random_uuid() limit 1;
        end if;
        if item_id is null then
          select a.id into item_id from public.bf_active_animal_catalog a
          join public.bf_animal_catalog catalog on catalog.id=a.id
          left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
          where catalog.complex_ability_id is not null and a.element=element_filter and not coalesce(sd.exclusive,false)
          order by gen_random_uuid() limit 1;
        end if;
        if item_id is not null then
          card_id:=public.bf_roguelite_grant_card(r.user_id,item_id);
          update public.bf_complex_roguelite_runs set obtained_card_ids=array_append(obtained_card_ids,card_id) where id=p_run;
        end if;
        item_id:=null;
      end loop;
      reward_text:='Opened a random '||element_filter||' Pack and added its cards to your run and collection.';
    when 'variant' then
      select v.id,v.label into item_id,item_name from public.bf_card_variants v
      where v.active and not exists(select 1 from public.bf_variant_ownership o
        where o.user_id=r.user_id and o.variant_id=v.id)
      order by gen_random_uuid() limit 1;
      if item_id is null then
        perform public.bf_roguelite_award_points(p_run,5+case when exists(select 1 from jsonb_array_elements(r.relics) relic
          where relic->>'id'='treasure_map') then 10 else 0 end,'event-fallback:'||p_battle::text);
        reward_text:='Every available variant is already owned, so you found 5 RP instead.';
      else
        insert into public.bf_variant_ownership(user_id,variant_id) values(r.user_id,item_id) on conflict do nothing;
        reward_text:='Added the '||item_name||' variant to your collection.';
      end if;
    when 'bonus_life' then
      if r.bonus_lives<3 then
        update public.bf_complex_roguelite_runs set bonus_lives=bonus_lives+1 where id=p_run;
        reward_text:='Gained one Bonus Life.';
      else reward_text:='You already have three Bonus Lives. The extra life was lost.'; end if;
    when 'card_restriction' then
      select card_id into item_id from unnest(r.deck_card_ids) card_id order by gen_random_uuid() limit 1;
      if item_id is not null then
        update public.bf_complex_roguelite_runs set
          card_restrictions=jsonb_set(card_restrictions,array[item_id::text],'3'::jsonb,true)
          where id=p_run;
        select name into item_name from public.cards where id=item_id;
        reward_text:=(coalesce(item_name,'A card'))||' is unavailable for the next 3 non-Boss battles.';
      end if;
    when 'coin_shield' then
      insert into public.bf_coin_shields(user_id,balance) values(r.user_id,1)
      on conflict(user_id) do update set balance=public.bf_coin_shields.balance+1,updated_at=clock_timestamp();
      insert into public.bf_coin_shield_ledger(user_id,event_key,source,delta,details)
      values(r.user_id,'roguelite-event:'||p_battle::text,'roguelite_event',1,jsonb_build_object('run_id',p_run));
      reward_text:='Added one Coin Shield.';
    when 'trophy' then
      select c.id,c.name into item_id,item_name from public.bf_trophy_catalog c
      where c.active and c.is_public and not exists(select 1 from public.bf_player_trophies p where p.user_id=r.user_id and p.trophy_id=c.id)
      order by gen_random_uuid() limit 1;
      if item_id is null then
        perform public.bf_roguelite_award_points(p_run,5+case when exists(select 1 from jsonb_array_elements(r.relics) relic
          where relic->>'id'='treasure_map') then 10 else 0 end,'event-fallback:'||p_battle::text);
        reward_text:='No new trophy was available, so you found 5 RP instead.';
      else
        insert into public.bf_player_trophies(user_id,trophy_id,quantity) values(r.user_id,item_id,1)
          on conflict(user_id,trophy_id) do update set quantity=public.bf_player_trophies.quantity+1,acquired_at=clock_timestamp();
        reward_text:='Added the '||item_name||' trophy to your collection.';
      end if;
    when 'fusion_cell' then
      insert into public.bf_care_wallets(user_id) values(r.user_id) on conflict do nothing;
      update public.bf_care_wallets set fusion_cells=fusion_cells+1 where user_id=r.user_id;
      reward_text:='Added one Fusion Cell.';
    when 'pet_pill' then
      insert into public.bf_care_wallets(user_id) values(r.user_id) on conflict do nothing;
      update public.bf_care_wallets set pet_pills=pet_pills+1 where user_id=r.user_id;
      reward_text:='Added one Pet Pill.';
    when 'custom_voucher' then
      insert into public.bf_ranked_custom_requests(user_id,month,source,status)
        values(r.user_id,null,'coin_shop','available');
      reward_text:='Added one Custom Card Voucher.';
    when 'optional_boss' then
      reward_text:=case when r.status='complete'
        then 'An optional Boss was found, but the run ended before it could be challenged.'
        else 'Choose whether to challenge an optional Boss. Skipping does not roll another event.' end;
  end case;

  if exists(select 1 from jsonb_array_elements(r.relics) relic where relic->>'id'='event_magnet')
    and random()<0.10 then
    perform public.bf_roguelite_award_points(p_run,5,'event-magnet:'||p_battle::text);
    reward_text:=reward_text||' Event Magnet found 5 extra RP.';
  end if;
  if exists(select 1 from jsonb_array_elements(r.relics) relic where relic->>'id'='lucky_clover')
    and random()<0.10 then
    perform public.bf_roguelite_award_points(p_run,5,'lucky-clover:'||p_battle::text);
    reward_text:=reward_text||' Lucky Clover added 5 RP.';
  end if;
  v_event_payload:=jsonb_build_object('id',selected.event_id,'type',selected.event_id,
    'title',selected.title,'description',reward_text,
    'choices',case when selected.event_id='optional_boss' and r.status='active' then jsonb_build_array(
      jsonb_build_object('id','fight_boss','title','Challenge the Boss'),
      jsonb_build_object('id','skip_boss_event','title','Skip this encounter')
    ) else '[]'::jsonb end,
    'roll',roll,'battle_id',p_battle);
  update public.bf_complex_roguelite_battles set event_id=selected.event_id,
    event_payload=v_event_payload,event_rolled_at=clock_timestamp() where id=p_battle;
  update public.bf_complex_roguelite_runs set event=v_event_payload,updated_at=clock_timestamp() where id=p_run;
  return v_event_payload;
end $$;

create or replace function public.bf_roguelite_settle_match(p_match uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  m public.bf_complex_matches; b public.bf_complex_roguelite_battles; r public.bf_complex_roguelite_runs;
  won boolean; own_power integer:=0; enemy_power integer:=0; margin_rp integer:=0;
  rp_before integer; rp_after integer; points_earned integer; coin_reward integer:=0;
  next_status text; summary text; event_result jsonb; recent text[];
  bonus_rp integer:=0; item_uuid uuid; reward_name text; cosmetic_kind text; cosmetic_id text; auto_retry boolean:=false;
begin
  select * into m from public.bf_complex_matches where id=p_match for update;
  if not found or m.roguelite_run_id is null or m.roguelite_battle_id is null then
    raise exception 'This is not a Roguelite match.';
  end if;
  if m.status not in ('complete','forfeited') then raise exception 'This Roguelite battle is not finished.'; end if;
  select * into r from public.bf_complex_roguelite_runs where id=m.roguelite_run_id for update;
  select * into b from public.bf_complex_roguelite_battles where id=m.roguelite_battle_id
    and run_id=r.id for update;
  if not found then raise exception 'Roguelite battle was not found.'; end if;
  if b.settled_at is not null then return public.bf_roguelite_run_json(r.id); end if;
  if m.status='forfeited' then
    select coalesce(sum(amount),0) into points_earned
      from public.bf_complex_roguelite_rp_events
      where run_id=r.id and event_key like 'turn:'||p_match::text||':%';
    update public.bf_complex_roguelite_runs set rogue_points=greatest(0,rogue_points-points_earned),
      streak=0,status='forfeited',pending_battle=null,event=null,
      last_result=jsonb_build_object('outcome','forfeit','points_earned',0,'streak',0,
        'summary','Forfeit · this run has ended and battle rewards were discarded.'),
      updated_at=clock_timestamp() where id=r.id;
    insert into public.bf_complex_roguelite_rp_events(run_id,event_key,amount,reason)
      values(r.id,'forfeit:'||p_match::text,-points_earned,'forfeited battle reward reversal')
      on conflict(run_id,event_key) do nothing;
    update public.bf_complex_roguelite_battles set status='lost',settled_at=clock_timestamp() where id=b.id;
    return public.bf_roguelite_run_json(r.id);
  end if;
  rp_before:=r.rogue_points;
  won:=m.state->>'winnerUserId'=m.host_user_id::text;
  if m.state#>'{result,laneTotals}' is not null then
    select coalesce(sum(coalesce((lane.value->>m.host_user_id::text)::integer,0)),0),
      coalesce(sum(coalesce((lane.value->>'00000000-0000-4000-8000-000000000001')::integer,0)),0)
    into own_power,enemy_power
    from jsonb_each(m.state#>'{result,laneTotals}') lane;
  end if;
  margin_rp:=greatest(0,floor(greatest(0,own_power-enemy_power)/5.0)::integer);
  if margin_rp>0 then perform public.bf_roguelite_award_points(r.id,margin_rp,'margin:'||p_match::text); end if;
  if won then
    bonus_rp:=0;
    if exists(select 1 from jsonb_array_elements(r.relics) relic where relic->>'id'='victory_dividend') then bonus_rp:=bonus_rp+5; end if;
    if b.boss and exists(select 1 from jsonb_array_elements(r.relics) relic where relic->>'id'='boss_bounty') then bonus_rp:=bonus_rp+15; end if;
    if exists(select 1 from jsonb_array_elements(r.relics) relic where relic->>'id'='interest')
      and mod(r.streak+1,3)=0 then bonus_rp:=bonus_rp+5; end if;
    if exists(select 1 from jsonb_array_elements(r.relics) relic where relic->>'id'='scavengers_coin')
      and exists(select 1 from jsonb_array_elements(coalesce(m.state->'board','[]'::jsonb)) card
        where card->>'ownerId'='00000000-0000-4000-8000-000000000001'
          and not coalesce((card->>'destroyed')::boolean,false)) then bonus_rp:=bonus_rp+3; end if;
    if bonus_rp>0 then perform public.bf_roguelite_award_points(r.id,bonus_rp,'relic-win:'||p_match::text); end if;
    coin_reward:=case when b.boss then 1000 else 200 end;
    insert into public.bf_wallets(user_id) values(r.user_id) on conflict do nothing;
    update public.bf_wallets set balance=balance+coin_reward,updated_at=clock_timestamp() where user_id=r.user_id;
    insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
      values(r.user_id,'roguelite-win:'||p_match::text,'complex_roguelite',coin_reward,
        jsonb_build_object('source','complex_roguelite_win','run_id',r.id,'boss',b.boss));
    update public.bf_complex_roguelite_runs set coins_earned=coins_earned+coin_reward where id=r.id;
    next_status:='active';
    recent:=array_append(r.recent_outcomes,'win');
    update public.bf_complex_roguelite_runs set level=level+1,streak=streak+1,battles_won=battles_won+1,
      bosses_defeated=bosses_defeated+case when b.boss then 1 else 0 end,
      recent_outcomes=recent[greatest(1,array_length(recent,1)-9):array_length(recent,1)],
      pending_battle=null,status=next_status,updated_at=clock_timestamp()
    where id=r.id;
    summary:='Victory · +'||coin_reward::text||' coins.';
    if margin_rp>0 then summary:=summary||' +'||margin_rp::text||' margin RP.'; end if;
    update public.bf_complex_roguelite_battles set status='complete',settled_at=clock_timestamp() where id=b.id;
    if not b.boss then
      update public.bf_complex_roguelite_runs set card_restrictions=(
        select coalesce(jsonb_object_agg(key,greatest(0,value::integer-1)),'{}'::jsonb)
        from jsonb_each_text(card_restrictions) where value::integer>1
      ) where id=r.id;
    end if;
    if b.retry_count=0 then
      update public.bf_complex_roguelite_runs set shop=public.bf_roguelite_refresh_shop(id) where id=r.id;
    end if;
    if b.boss and exists(select 1 from jsonb_array_elements(r.relics) relic where relic->>'id'='trophy_hunter') then
      if random()<0.5 then
        select c.id,c.name into item_uuid,reward_name from public.bf_trophy_catalog c
          where c.active and c.is_public and not exists(select 1 from public.bf_player_trophies p where p.user_id=r.user_id and p.trophy_id=c.id)
          order by gen_random_uuid() limit 1;
        if item_uuid is not null then
          insert into public.bf_player_trophies(user_id,trophy_id,quantity) values(r.user_id,item_uuid,1)
            on conflict(user_id,trophy_id) do update set quantity=public.bf_player_trophies.quantity+1,acquired_at=clock_timestamp();
          summary:=summary||' Trophy Hunter found '||reward_name||'.';
        end if;
      else
        select c.cosmetic_type,c.cosmetic_key,c.display_name into cosmetic_kind,cosmetic_id,reward_name
        from public.bf_avatar_cosmetic_catalog c
        where not c.is_exclusive and not exists(select 1 from public.bf_avatar_cosmetics o where o.user_id=r.user_id
          and o.cosmetic_type=c.cosmetic_type and o.cosmetic_key=c.cosmetic_key)
        order by gen_random_uuid() limit 1;
        if cosmetic_id is not null then
          insert into public.bf_avatar_cosmetics(user_id,cosmetic_type,cosmetic_key,source)
            values(r.user_id,cosmetic_kind,cosmetic_id,'legacy') on conflict do nothing;
          summary:=summary||' Trophy Hunter found the '||reward_name||' cosmetic.';
        end if;
      end if;
    end if;
  else
    recent:=array_append(r.recent_outcomes,'loss');
    auto_retry:=r.bonus_lives>0 and exists(select 1 from jsonb_array_elements(r.relics) relic
      where relic->>'id'='phoenix_feather' and not coalesce((relic->>'used')::boolean,false));
    next_status:=case when r.bonus_lives>0 then 'awaiting_life' else 'complete' end;
    update public.bf_complex_roguelite_runs set streak=0,
      bonus_lives=bonus_lives-case when auto_retry then 1 else 0 end,
      phoenix_retry_pending=auto_retry,
      relics=case when auto_retry then (select jsonb_agg(case when relic->>'id'='phoenix_feather'
        then jsonb_set(relic,'{used}','true'::jsonb,true) else relic end) from jsonb_array_elements(relics) relic)
        else relics end,
      recent_outcomes=recent[greatest(1,array_length(recent,1)-9):array_length(recent,1)],
      status=next_status,updated_at=clock_timestamp() where id=r.id;
    summary:=case when auto_retry
      then 'Defeat · Phoenix Feather consumed one Bonus Life and is retrying this battle.'
      when next_status='awaiting_life' then 'Defeat · use a Bonus Life to retry this same battle, or forfeit the run.'
      else 'Defeat · the run has ended.' end;
    update public.bf_complex_roguelite_battles set status='lost',settled_at=clock_timestamp() where id=b.id;
    if next_status='complete' then
      if not b.boss then
        update public.bf_complex_roguelite_runs set card_restrictions=(
          select coalesce(jsonb_object_agg(key,greatest(0,value::integer-1)),'{}'::jsonb)
          from jsonb_each_text(card_restrictions) where value::integer>1
        ) where id=r.id;
      end if;
    end if;
  end if;
  select rogue_points into rp_after from public.bf_complex_roguelite_runs where id=r.id;
  points_earned:=greatest(0,rp_after-rp_before);
  if points_earned>0 then summary:=summary||' +'||points_earned::text||' RP.'; end if;
  update public.bf_complex_roguelite_runs set last_result=jsonb_build_object(
    'outcome',case when won then 'win' else 'loss' end,'points_earned',points_earned,
    'streak',case when won then r.streak+1 else 0 end,'summary',summary,'auto_retry',auto_retry
  ),updated_at=clock_timestamp() where id=r.id;

  if won or (not won and next_status='complete') then
    insert into public.bf_complex_roguelite_leaderboard(user_id,username,highest_streak,bosses_defeated,battles_won)
      select r.user_id,coalesce(nullif(trim(p.username),''),'Explorer'),
        case when won then r.streak+1 else r.streak end,
        r.bosses_defeated+case when won and b.boss then 1 else 0 end,
        r.battles_won+case when won then 1 else 0 end
      from public.profiles p where p.id=r.user_id
    on conflict(user_id) do update set
      highest_streak=greatest(public.bf_complex_roguelite_leaderboard.highest_streak,excluded.highest_streak),
      bosses_defeated=greatest(public.bf_complex_roguelite_leaderboard.bosses_defeated,excluded.bosses_defeated),
      battles_won=greatest(public.bf_complex_roguelite_leaderboard.battles_won,excluded.battles_won),
      username=excluded.username,updated_at=clock_timestamp();
  end if;
  if (won and not b.optional_boss) or (not won and next_status='complete' and not b.optional_boss) then
    event_result:=public.bf_roguelite_roll_event(r.id,b.id);
  end if;
  return public.bf_roguelite_run_json(r.id);
end $$;

create or replace function public.bf_roguelite_prepare_battle(p_request uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid(); r public.bf_complex_roguelite_runs; battle public.bf_complex_roguelite_battles;
  deck_id uuid; match_data jsonb; match_uuid uuid; opponent_name text; enemy_deck jsonb;
  cursed_relics jsonb; is_boss boolean; v_boss_number integer; boss_config public.bf_complex_roguelite_boss_catalog;
  power_ceiling integer; recent_losses integer; recent_wins integer;
begin
  if uid is null then raise exception 'Sign in to prepare a battle.'; end if;
  if p_request is null then raise exception 'Battle request is invalid.'; end if;
  select response into match_data from public.bf_complex_roguelite_requests
    where user_id=uid and request_id=p_request;
  if match_data is not null then return match_data; end if;
  select * into r from public.bf_complex_roguelite_runs
    where user_id=uid and status in ('active','awaiting_life') order by created_at desc limit 1 for update;
  if not found then raise exception 'There is no active Roguelite run.'; end if;
  if cardinality(r.deck_card_ids)<>16 then raise exception 'Choose a full 16-card run deck first.'; end if;

  select * into battle from public.bf_complex_roguelite_battles
    where run_id=r.id and status in ('prepared','playing','lost')
    order by created_at desc limit 1 for update;
  if found and battle.status='playing' then
    raise exception 'This battle is already in progress.';
  elsif found and battle.status='prepared' and battle.match_id is not null then
    match_data:=jsonb_build_object('run',public.bf_roguelite_run_json(r.id),
      'battle',jsonb_build_object('id',battle.id,'match_id',battle.match_id,'boss',battle.boss,
      'optional',battle.optional_boss,'opponent_name',battle.opponent_name));
    insert into public.bf_complex_roguelite_requests(user_id,request_id,response) values(uid,p_request,match_data);
    return match_data;
  elsif found and battle.status='lost' and r.status='awaiting_life' then
    if r.bonus_lives<=0 and not r.phoenix_retry_pending then raise exception 'No Bonus Lives remain for a retry.'; end if;
    update public.bf_complex_roguelite_runs set
      bonus_lives=bonus_lives-case when phoenix_retry_pending then 0 else 1 end,
      phoenix_retry_pending=false,status='active' where id=r.id;
    update public.bf_complex_roguelite_battles set status='prepared',match_id=null,settled_at=null,
      retry_count=retry_count+1
      where id=battle.id returning * into battle;
  elsif found and battle.status='prepared' and battle.match_id is null then
    null;
  else
    if r.event->>'id'='optional_boss' then
      raise exception 'Choose whether to face or skip the optional Boss before continuing.';
    end if;
    is_boss:=r.level%50=0;
    opponent_name:=public.bf_roguelite_bot_name(((r.level-1)%100)+1);
    if is_boss then
      v_boss_number:=((r.level/50-1)%20)+1;
      select * into boss_config from public.bf_complex_roguelite_boss_catalog where boss_number=v_boss_number;
      opponent_name:=boss_config.name;
      select coalesce(jsonb_agg(jsonb_build_object(
        'cardId',picked.id::text,'name',picked.name,'rarity',picked.rarity,
        'elements',jsonb_build_array(picked.element),'abilityId',picked.ability_id,'category','Animal'
      ) order by picked.priority,gen_random_uuid()),'[]'::jsonb)
      into enemy_deck
      from (
        select a.id,a.name,a.rarity,a.element,catalog.complex_ability_id ability_id,
          case when catalog.complex_ability_id=any(boss_config.ability_ids) then 0 else 1 end priority
        from public.bf_active_animal_catalog a
        join public.bf_animal_catalog catalog on catalog.id=a.id
        left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
        where catalog.complex_ability_id is not null and not coalesce(sd.exclusive,false)
          and a.rarity in ('rare','epic','legendary','mythical')
        order by priority,gen_random_uuid() limit 16
      ) picked;
      if jsonb_array_length(coalesce(enemy_deck,'[]'::jsonb))<16 then
        select coalesce(jsonb_agg(jsonb_build_object(
          'cardId',a.id::text,'name',a.name,'rarity',a.rarity,'elements',jsonb_build_array(a.element),
          'abilityId',catalog.complex_ability_id,'category','Animal'
        ) order by gen_random_uuid()),'[]'::jsonb)
        into enemy_deck
        from (select a.*,catalog.complex_ability_id from public.bf_active_animal_catalog a
          join public.bf_animal_catalog catalog on catalog.id=a.id
          left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
          where catalog.complex_ability_id is not null and not coalesce(sd.exclusive,false)
          order by gen_random_uuid() limit 16) a
        join public.bf_animal_catalog catalog on catalog.id=a.id;
      end if;
      select coalesce(jsonb_agg(jsonb_build_object('id',curse.id,'name',curse.name,'description',curse.description)
        order by curse.id),'[]'::jsonb) into cursed_relics
      from (select * from public.bf_complex_roguelite_relics where cursed
        order by gen_random_uuid() limit greatest(1,least(50,r.level/50))) curse;
    else
      select count(*) filter(where outcome='loss'),count(*) filter(where outcome='win')
        into recent_losses,recent_wins
      from unnest(r.recent_outcomes[greatest(1,cardinality(r.recent_outcomes)-2):cardinality(r.recent_outcomes)]) outcome;
      power_ceiling:=greatest(1,least(5,1+floor(r.level/25.0)::integer+floor(r.streak/10.0)::integer
        +case when cardinality(r.recent_outcomes)>=3 and recent_losses>=2 then -1
              when cardinality(r.recent_outcomes)>=3 and recent_wins=3 then 1 else 0 end));
      select coalesce(jsonb_agg(jsonb_build_object(
        'cardId',a.id::text,'name',a.name,'rarity',a.rarity,
        'elements',jsonb_build_array(a.element),'abilityId',catalog.complex_ability_id,'category','Animal'
      ) order by picked.ordinal),'[]'::jsonb)
      into enemy_deck
      from (
        select a.id,row_number() over() ordinal
        from public.bf_active_animal_catalog a
        join public.bf_animal_catalog catalog on catalog.id=a.id
        left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
        where catalog.complex_ability_id is not null and not coalesce(sd.exclusive,false)
        order by gen_random_uuid() limit 16
      ) picked
      join public.bf_active_animal_catalog a on a.id=picked.id
      join public.bf_animal_catalog catalog on catalog.id=a.id;
    end if;
    if jsonb_array_length(coalesce(enemy_deck,'[]'::jsonb))<16 then
      raise exception 'Not enough eligible cards are available to prepare an opponent.';
    end if;
    enemy_deck:=jsonb_build_object('cards',enemy_deck,'boss_power_bonus',
      case when is_boss then 5+floor(random()*6)::integer else 0 end,
      'power_ceiling',case when is_boss then 0 else coalesce(power_ceiling,1) end,
      'boss_archetype',case when is_boss then boss_config.archetype else null end,
      'cursed_relics',coalesce(cursed_relics,'[]'::jsonb));
    insert into public.bf_complex_roguelite_battles(run_id,level,boss,opponent_name,opponent_deck,optional_boss)
      values(r.id,r.level,is_boss,opponent_name,enemy_deck,false)
      returning * into battle;
  end if;

  insert into public.bf_complex_decks(owner_id,name,card_ids)
    values(uid,'Roguelite Floor '||r.level,r.deck_card_ids) returning id into deck_id;
  match_data:=public.bf_complex_match_create_bot(uid,deck_id);
  match_uuid:=(match_data->>'id')::uuid;
  update public.bf_complex_matches set roguelite_run_id=r.id,roguelite_battle_id=battle.id,
    roguelite_opponent_name=battle.opponent_name where id=match_uuid;
  update public.bf_complex_roguelite_battles set match_id=match_uuid,status='playing',player_deck_id=deck_id
    where id=battle.id returning * into battle;
  update public.bf_complex_roguelite_runs set pending_battle=jsonb_build_object(
    'id',battle.id,'match_id',match_uuid,'boss',battle.boss,'optional',battle.optional_boss,
    'opponent_name',battle.opponent_name,'cursed_relics',battle.opponent_deck->'cursed_relics'
  ),updated_at=clock_timestamp() where id=r.id;
  match_data:=jsonb_build_object('run',public.bf_roguelite_run_json(r.id),
    'battle',jsonb_build_object('id',battle.id,'match_id',match_uuid,'boss',battle.boss,
    'opponent_name',battle.opponent_name));
  insert into public.bf_complex_roguelite_requests(user_id,request_id,response) values(uid,p_request,match_data);
  return match_data;
end $$;

create or replace function public.bf_roguelite_battle_setup(p_user uuid,p_match uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare b public.bf_complex_roguelite_battles; r public.bf_complex_roguelite_runs;
begin
  select * into b from public.bf_complex_roguelite_battles where match_id=p_match;
  if not found then raise exception 'Roguelite battle was not found.'; end if;
  select * into r from public.bf_complex_roguelite_runs where id=b.run_id and user_id=p_user;
  if not found then raise exception 'Roguelite run does not belong to this player.'; end if;
  return jsonb_build_object('run_id',r.id,'battle_id',b.id,'boss',b.boss,'level',b.level,
    'opponent_name',b.opponent_name,'opponent_deck',b.opponent_deck->'cards',
    'boss_power_bonus',coalesce((b.opponent_deck->>'boss_power_bonus')::integer,0),
    'opponent_power_ceiling',coalesce((b.opponent_deck->>'power_ceiling')::integer,1),
    'boss_archetype',b.opponent_deck->>'boss_archetype',
    'cursed_relics',coalesce(b.opponent_deck->'cursed_relics','[]'::jsonb),'relics',r.relics,
    'card_modifiers',r.card_modifiers,'upgrades',r.upgrades,
    'player_deck_ids',to_jsonb(r.deck_card_ids),
    'restricted_card_ids',case when not b.boss then coalesce((select jsonb_agg(key::uuid)
      from jsonb_each_text(r.card_restrictions) where value::integer>0),'[]'::jsonb) else '[]'::jsonb end);
end $$;

create or replace function public.bf_complex_match_commit_resolution(
  p_user uuid,p_match uuid,p_version integer,p_state jsonb,p_events jsonb,p_status text,p_winner uuid
)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare v_match public.bf_complex_matches; v_bot_won boolean:=false;
begin
  if p_status not in ('planning','complete') or jsonb_typeof(p_events)<>'array' then
    raise exception 'Invalid resolution result.';
  end if;
  select * into v_match from public.bf_complex_matches where id=p_match for update;
  if not found or (v_match.host_user_id is distinct from p_user and v_match.guest_user_id is distinct from p_user) then
    raise exception 'Complex Mode match not found.';
  end if;
  if p_status='complete' then
    if v_match.guest_is_bot then
      if p_winner is not null and p_winner<>v_match.host_user_id then raise exception 'Complex Mode bot match winner is invalid.'; end if;
      v_bot_won:=p_state->>'winnerUserId'='00000000-0000-4000-8000-000000000001';
    elsif p_winner is not null and p_winner not in (v_match.host_user_id,v_match.guest_user_id) then
      raise exception 'Complex Mode winner is not a match participant.';
    end if;
  end if;
  update public.bf_complex_matches set state=p_state,last_events=p_events,status=p_status,winner_user_id=p_winner,
    host_plan=null,guest_plan=null,host_draft='[]'::jsonb,guest_draft='[]'::jsonb,
    turn_deadline_at=case when p_status='planning' then clock_timestamp()+interval '15 seconds' else null end,
    version=version+1,updated_at=clock_timestamp()
  where id=p_match and version=p_version and status='resolving';
  if not found then return false; end if;
  if p_status='complete' and v_match.roguelite_run_id is null then
    if v_match.guest_is_bot then perform public.bf_complex_match_bot_settle(p_match,v_bot_won);
    else perform public.bf_complex_settle_completed_match(p_match,p_winner); end if;
  end if;
  return true;
end $$;

create or replace function public.bf_complex_match_forfeit(p_user uuid,p_match uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_match public.bf_complex_matches; v_state_winner uuid; v_column_winner uuid;
begin
  select * into v_match from public.bf_complex_matches where id=p_match for update;
  if not found or (v_match.host_user_id is distinct from p_user and v_match.guest_user_id is distinct from p_user) then
    raise exception 'Complex Mode match not found.';
  end if;
  if v_match.status in ('complete','forfeited') then raise exception 'This match is already over.'; end if;
  if v_match.roguelite_run_id is null then
    insert into public.bf_complex_mode_streaks(user_id) values(p_user) on conflict(user_id) do nothing;
    update public.bf_complex_mode_streaks set current_streak=0,updated_at=clock_timestamp() where user_id=p_user;
  end if;
  if v_match.guest_is_bot and p_user=v_match.host_user_id then
    v_state_winner:='00000000-0000-4000-8000-000000000001'::uuid; v_column_winner:=null;
  else
    v_state_winner:=case when v_match.host_user_id=p_user then v_match.guest_user_id else v_match.host_user_id end;
    v_column_winner:=v_state_winner;
  end if;
  update public.bf_complex_matches set status='forfeited',
    state=case when state is null then null else jsonb_set(jsonb_set(state,'{phase}','"complete"'::jsonb,true),
      '{winnerUserId}',to_jsonb(v_state_winner),true) end,
    winner_user_id=v_column_winner,host_plan=null,guest_plan=null,host_draft='[]'::jsonb,
    guest_draft='[]'::jsonb,turn_deadline_at=null,version=version+1,updated_at=clock_timestamp()
  where id=p_match returning * into v_match;
  return jsonb_build_object('status',v_match.status,'winner_user_id',v_match.winner_user_id,'version',v_match.version);
end $$;

revoke all on function public.bf_roguelite_state() from public,anon;
revoke all on function public.bf_roguelite_run_json(uuid) from public,anon,authenticated;
revoke all on function public.bf_roguelite_award_points(uuid,integer,text) from public,anon,authenticated;
revoke all on function public.bf_roguelite_action(uuid,text,jsonb) from public,anon;
revoke all on function public.bf_roguelite_prepare_battle(uuid) from public,anon;
revoke all on function public.bf_roguelite_battle_setup(uuid,uuid) from public,anon,authenticated;
revoke all on function public.bf_roguelite_start(uuid) from public,anon;
revoke all on function public.bf_roguelite_record_turn(uuid,integer,integer,integer) from public,anon,authenticated;
revoke all on function public.bf_roguelite_roll_event(uuid,uuid) from public,anon,authenticated;
revoke all on function public.bf_roguelite_settle_match(uuid) from public,anon,authenticated;
grant execute on function public.bf_roguelite_state() to authenticated;
grant execute on function public.bf_roguelite_start(uuid) to authenticated;
grant execute on function public.bf_roguelite_action(uuid,text,jsonb) to authenticated;
grant execute on function public.bf_roguelite_prepare_battle(uuid) to authenticated;
grant execute on function public.bf_roguelite_battle_setup(uuid,uuid) to service_role;
grant execute on function public.bf_roguelite_record_turn(uuid,integer,integer,integer) to service_role;
grant execute on function public.bf_roguelite_settle_match(uuid) to service_role;

commit;
