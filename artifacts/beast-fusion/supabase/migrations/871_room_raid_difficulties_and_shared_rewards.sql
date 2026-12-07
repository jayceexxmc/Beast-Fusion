begin;
set local lock_timeout = '5s';

alter table public.bf_room_raid_members
  add column if not exists reward_level_snapshot integer;

update public.bf_room_raid_members
set reward_level_snapshot = greatest(0, coalesce((pet->>'level')::integer, 0))
where reward_level_snapshot is null;

alter table public.bf_room_raid_members
  alter column reward_level_snapshot set default 0,
  alter column reward_level_snapshot set not null;

do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.bf_room_raid_members'::regclass
      and conname = 'bf_room_raid_members_reward_level_snapshot_nonnegative'
  ) then
    alter table public.bf_room_raid_members
      add constraint bf_room_raid_members_reward_level_snapshot_nonnegative
      check (reward_level_snapshot >= 0);
  end if;
end
$constraints$;

create or replace function public.bf_room_raid_difficulty_config(p_difficulty text)
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $function$
  select case lower(coalesce(p_difficulty, ''))
    when 'easy' then jsonb_build_object('id', 'easy', 'label', 'Easy', 'base_hp', 50000, 'hp_per_pet_level', 5000)
    when 'normal' then jsonb_build_object('id', 'normal', 'label', 'Normal', 'base_hp', 100000, 'hp_per_pet_level', 10000)
    when 'hard' then jsonb_build_object('id', 'hard', 'label', 'Hard', 'base_hp', 200000, 'hp_per_pet_level', 20000)
    when 'nightmare' then jsonb_build_object('id', 'nightmare', 'label', 'Nightmare', 'base_hp', 500000, 'hp_per_pet_level', 50000)
    when 'legendary' then jsonb_build_object('id', 'legendary', 'label', 'Legendary', 'base_hp', 1000000, 'hp_per_pet_level', 100000)
    else null
  end
$function$;

create or replace function public.bf_room_raid_difficulty_options()
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $function$
  select jsonb_build_array(
    public.bf_room_raid_difficulty_config('easy'),
    public.bf_room_raid_difficulty_config('normal'),
    public.bf_room_raid_difficulty_config('hard'),
    public.bf_room_raid_difficulty_config('nightmare'),
    public.bf_room_raid_difficulty_config('legendary')
  )
$function$;

create or replace function public.bf_room_raid_apply_member_bonus(
  p_room uuid,
  p_user uuid,
  p_base_rewards jsonb
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  raid_row public.bf_room_raids;
  pet_level integer;
  joined_players bigint;
  bonus_steps bigint;
  reward_multiplier numeric;
  adjusted jsonb := p_base_rewards;
begin
  select * into raid_row
  from public.bf_room_raids
  where id = p_room;

  if raid_row.id is null
    or raid_row.summoned
    or not (raid_row.raid ? 'difficulty')
    or p_base_rewards is null
  then
    return p_base_rewards;
  end if;

  select reward_level_snapshot into pet_level
  from public.bf_room_raid_members
  where room_id = p_room and user_id = p_user;

  if not found then
    return p_base_rewards;
  end if;

  select count(*) into joined_players
  from public.bf_room_raid_members
  where room_id = p_room;

  bonus_steps :=
    greatest(joined_players - 1, 0)
    + floor(greatest(pet_level, 0)::numeric / 50)::bigint;
  reward_multiplier := 1 + bonus_steps::numeric * 0.2;

  adjusted := jsonb_set(
    adjusted,
    '{coins}',
    to_jsonb(least(
      2147483647::numeric,
      floor(raid_row.base_coin_reward::numeric * reward_multiplier)
    )::bigint),
    true
  );
  adjusted := jsonb_set(
    adjusted,
    '{account_xp}',
    to_jsonb(least(
      2147483647::numeric,
      floor(raid_row.base_account_xp_reward::numeric * reward_multiplier)
    )::bigint),
    true
  );
  adjusted := jsonb_set(
    adjusted,
    '{pet_xp}',
    to_jsonb(least(
      2147483647::numeric,
      floor(raid_row.base_pet_xp_reward::numeric * reward_multiplier)
    )::bigint),
    true
  );

  return adjusted || jsonb_build_object(
    'raid_reward_bonus_percent', bonus_steps * 20,
    'raid_reward_multiplier', reward_multiplier,
    'reward_pet_level', pet_level,
    'reward_participant_count', joined_players
  );
end
$function$;

revoke all on function public.bf_room_raid_difficulty_config(text),
  public.bf_room_raid_difficulty_options(),
  public.bf_room_raid_apply_member_bonus(uuid, uuid, jsonb)
  from public, anon, authenticated;

-- New-difficulty rooms keep their configured base rewards in the room snapshot.
-- The personalized player-count and pet-level bonus is computed at claim time.
create or replace function public.bf_room_raid_scale_coins_with_hp()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  previous_members bigint;
begin
  if tg_op = 'INSERT' then
    new.base_coin_reward := greatest(0, coalesce((new.raid #>> '{rewards,coins}')::bigint, 0));
    new.base_account_xp_reward := greatest(0, coalesce((new.raid #>> '{rewards,account_xp}')::bigint, 0));
    new.base_pet_xp_reward := greatest(0, coalesce((new.raid #>> '{rewards,pet_xp}')::bigint, 0));
    return new;
  end if;

  if new.max_hp <= old.max_hp then
    return new;
  end if;

  new.base_coin_reward := old.base_coin_reward;
  new.base_account_xp_reward := old.base_account_xp_reward;
  new.base_pet_xp_reward := old.base_pet_xp_reward;

  -- Preserve old room snapshots and their original reward rules.
  if old.raid ? 'difficulty' then
    return new;
  end if;

  select count(*) into previous_members
  from public.bf_room_raid_members
  where room_id = old.id;

  new.raid := jsonb_set(
    new.raid,
    '{rewards,coins}',
    to_jsonb(public.bf_room_raid_coins_for_members(old.base_coin_reward, previous_members)),
    true
  );

  if new.visibility = 'public'
    and not new.summoned
    and old.status = 'active'
    and new.status = 'active'
  then
    new.raid := jsonb_set(
      jsonb_set(
        new.raid,
        '{rewards,account_xp}',
        to_jsonb(public.bf_room_raid_coins_for_members(old.base_account_xp_reward, previous_members)),
        true
      ),
      '{rewards,pet_xp}',
      to_jsonb(public.bf_room_raid_coins_for_members(old.base_pet_xp_reward, previous_members)),
      true
    );
  end if;

  return new;
end
$function$;

revoke all on function public.bf_room_raid_scale_coins_with_hp()
  from public, anon, authenticated;

do $action_patch$
declare
  definition text := pg_get_functiondef('public.bf_room_raid_action(text,jsonb)'::regprocedure);
  anchor text;
  replacement text;
begin
  if position('room_raid_difficulty_v1' in definition) > 0 then
    return;
  end if;

  anchor := 'declare uid uuid:=auth.uid();';
  replacement := $replacement$declare uid uuid:=auth.uid();
  -- room_raid_difficulty_v1
  difficulty_value text;
  difficulty_cfg jsonb;
  difficulty_base_hp bigint;
  difficulty_hp_per_level bigint;
  hp_increment bigint;
  max_hp_value numeric;
  raid_snapshot jsonb;$replacement$;
  if position(anchor in definition) = 0 then
    raise exception 'Room Raid action declarations changed; review difficulty support';
  end if;
  definition := replace(definition, anchor, replacement);

  anchor := $anchor$code_value:=upper(encode(extensions.gen_random_bytes(8),'hex'));stamp:=clock_timestamp();$anchor$;
  replacement := $replacement$difficulty_value := coalesce(nullif(lower(trim(p_payload->>'difficulty')), ''), 'hard');
    difficulty_cfg := public.bf_room_raid_difficulty_config(difficulty_value);
    if difficulty_cfg is null then raise exception 'Choose a valid raid difficulty'; end if;
    difficulty_base_hp := (difficulty_cfg->>'base_hp')::bigint;
    difficulty_hp_per_level := (difficulty_cfg->>'hp_per_pet_level')::bigint;
    if coalesce((pet->>'level')::integer, 0) < 2 then raise exception 'Choose a level 2 or higher pet'; end if;
    max_hp_value := difficulty_base_hp::numeric
      + difficulty_hp_per_level::numeric * (pet->>'level')::bigint;
    if max_hp_value > 9007199254740991 then raise exception 'This raid has reached its HP capacity'; end if;
    raid_snapshot := public.bf_room_raid_template(c.id) || jsonb_build_object(
      'difficulty', difficulty_value,
      'difficulty_base_hp', difficulty_base_hp,
      'hp_per_pet_level', difficulty_hp_per_level
    );
    code_value:=upper(encode(extensions.gen_random_bytes(8),'hex'));stamp:=clock_timestamp();$replacement$;
  if position(anchor in definition) = 0 then
    raise exception 'Room Raid creation branch changed; review difficulty support';
  end if;
  definition := replace(definition, anchor, replacement);

  anchor := $anchor$public.bf_room_raid_template(c.id),p_payload->>'visibility',code_value,uid,c.base_hp,c.base_hp,date_trunc('hour',stamp)$anchor$;
  replacement := $replacement$raid_snapshot,p_payload->>'visibility',code_value,uid,difficulty_base_hp,max_hp_value::bigint,date_trunc('hour',stamp)$replacement$;
  if position(anchor in definition) = 0 then
    raise exception 'Room Raid creation values changed; review difficulty support';
  end if;
  definition := replace(definition, anchor, replacement);

  anchor := $anchor$if m.user_id is null and p_action='join' and not r.summoned then$anchor$;
  replacement := $replacement$if m.user_id is null and p_action='join' and not r.summoned then
    if r.raid ? 'difficulty' then
      hp_increment := (r.raid->>'hp_per_pet_level')::bigint * (pet->>'level')::bigint;
    else
      hp_increment := r.base_hp;
    end if;$replacement$;
  if position(anchor in definition) = 0 then
    raise exception 'Room Raid join HP branch changed; review difficulty support';
  end if;
  definition := replace(definition, anchor, replacement);

  anchor := $anchor$r.max_hp+r.base_hp>9007199254740991$anchor$;
  replacement := $replacement$r.max_hp::numeric + hp_increment::numeric > 9007199254740991$replacement$;
  if position(anchor in definition) = 0 then
    raise exception 'Room Raid HP capacity check changed; review difficulty support';
  end if;
  definition := replace(definition, anchor, replacement);

  anchor := $anchor$max_hp=max_hp+base_hp where id=r.id$anchor$;
  replacement := $replacement$max_hp=max_hp+hp_increment where id=r.id$replacement$;
  if position(anchor in definition) = 0 then
    raise exception 'Room Raid HP increment changed; review difficulty support';
  end if;
  definition := replace(definition, anchor, replacement);

  anchor := $anchor$insert into public.bf_room_raid_members(room_id,user_id,card_id,pet,enrolled_at) values(r.id,uid,card_value,pet,stamp)$anchor$;
  replacement := $replacement$insert into public.bf_room_raid_members(
      room_id,user_id,card_id,pet,enrolled_at,reward_level_snapshot
    ) values(r.id,uid,card_value,pet,stamp,(pet->>'level')::integer)$replacement$;
  if position(anchor in definition) = 0 then
    raise exception 'Room Raid member enrollment changed; review reward snapshots';
  end if;
  definition := replace(definition, anchor, replacement);

  execute definition;
end
$action_patch$;

do $claim_patch$
declare
  definition text := pg_get_functiondef('public.bf_room_raid_claim_reward(uuid,uuid)'::regprocedure);
  anchor text := $anchor$reward:=public.bf_room_raid_cosmetic_rewards(r.raid->'rewards');$anchor$;
  replacement text := $replacement$-- room_raid_member_bonus_v1
  reward:=public.bf_room_raid_cosmetic_rewards(
    public.bf_room_raid_apply_member_bonus(p_room,p_user,r.raid->'rewards')
  );$replacement$;
begin
  if position('room_raid_member_bonus_v1' in definition) > 0 then
    return;
  end if;
  if position(anchor in definition) = 0 then
    raise exception 'Room Raid claim reward preparation changed; review member bonuses';
  end if;
  definition := replace(definition, anchor, replacement);
  execute definition;
end
$claim_patch$;

create or replace function public.bf_room_raid_info(p_room uuid, p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select jsonb_build_object(
    'id', r.id,
    'title', r.title,
    'raid', r.raid,
    'visibility', r.visibility,
    'code', case
      when exists(select 1 from public.bf_room_raid_members where room_id = r.id and user_id = p_user)
        or public.bf_is_admin()
      then r.code else null end,
    'host_id', r.host_id,
    'status', r.status,
    'summoned', r.summoned,
    'base_hp', r.base_hp,
    'max_hp', r.max_hp,
    'total_damage', r.total_damage,
    'participant_count', (
      select count(*) from public.bf_room_raid_members
      where room_id = r.id and status = 'active'
    ),
    'reward_participant_count', (
      select count(*) from public.bf_room_raid_members where room_id = r.id
    ),
    'total_pet_levels', coalesce((
      select sum(reward_level_snapshot) from public.bf_room_raid_members where room_id = r.id
    ), 0),
    'reward_preview', case
      when r.raid ? 'difficulty'
        and exists(select 1 from public.bf_room_raid_members where room_id = r.id and user_id = p_user)
      then public.bf_room_raid_apply_member_bonus(r.id, p_user, r.raid->'rewards')
      else null
    end,
    'created_at', r.created_at,
    'completed_at', r.completed_at,
    'next_tick_at', case
      when r.status = 'active'
      then greatest(r.last_tick_at + interval '1 hour', date_trunc('hour', clock_timestamp()) + interval '1 hour')
      else null
    end
  )
  from public.bf_room_raids r
  where r.id = p_room
$function$;

do $board_patch$
declare
  definition text := pg_get_functiondef('public.bf_room_raid_board()'::regprocedure);
  anchor text := $anchor$'pet_pills',coalesce((select pet_pills from public.bf_care_wallets where user_id=uid),0),'server_time',clock_timestamp());$anchor$;
  replacement text := $replacement$'pet_pills',coalesce((select pet_pills from public.bf_care_wallets where user_id=uid),0),
  'difficulties',public.bf_room_raid_difficulty_options(),'server_time',clock_timestamp());$replacement$;
begin
  if position('bf_room_raid_difficulty_options()' in definition) > 0 then
    return;
  end if;
  if position(anchor in definition) = 0 then
    raise exception 'Room Raid board response changed; review difficulty options';
  end if;
  definition := replace(definition, anchor, replacement);
  execute definition;
end
$board_patch$;

do $state_patch$
declare
  definition text := pg_get_functiondef('public.bf_room_raid_state(uuid)'::regprocedure);
  anchor text := $anchor$'claimed',exists(select 1 from public.bf_room_raid_awards a where a.room_id=r.id and a.user_id=m.user_id and a.claimed_at is not null))value)j$anchor$;
  replacement text := $replacement$'claimed',exists(select 1 from public.bf_room_raid_awards a where a.room_id=r.id and a.user_id=m.user_id and a.claimed_at is not null),
   'reward_level_snapshot',m.reward_level_snapshot,
   'reward_preview',case when r.raid ? 'difficulty'
     then public.bf_room_raid_apply_member_bonus(r.id,m.user_id,r.raid->'rewards') else null end)value)j$replacement$;
begin
  if position('reward_level_snapshot' in definition) > 0 then
    return;
  end if;
  if position(anchor in definition) = 0 then
    raise exception 'Room Raid member response changed; review reward previews';
  end if;
  definition := replace(definition, anchor, replacement);
  execute definition;
end
$state_patch$;

notify pgrst, 'reload schema';
commit;
