begin;
select set_config('search_path', 'public, pg_temp', true);

create or replace function public.bf_room_raid_difficulty_config(p_difficulty text)
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $function$
  select case lower(coalesce(p_difficulty, ''))
    when 'easy' then jsonb_build_object(
      'id', 'easy', 'label', 'Easy', 'base_hp', 50000, 'hp_per_pet_level', 5000,
      'base_rewards', jsonb_build_object('coins', 1000, 'account_xp', 1000, 'pet_xp', 1000, 'cells', 1)
    )
    when 'normal' then jsonb_build_object(
      'id', 'normal', 'label', 'Normal', 'base_hp', 100000, 'hp_per_pet_level', 10000,
      'base_rewards', jsonb_build_object('coins', 2000, 'account_xp', 2000, 'pet_xp', 2000, 'cells', 2)
    )
    when 'hard' then jsonb_build_object(
      'id', 'hard', 'label', 'Hard', 'base_hp', 200000, 'hp_per_pet_level', 20000,
      'base_rewards', jsonb_build_object('coins', 3000, 'account_xp', 3000, 'pet_xp', 3000, 'cells', 3)
    )
    when 'legendary' then jsonb_build_object(
      'id', 'legendary', 'label', 'Legendary', 'base_hp', 500000, 'hp_per_pet_level', 50000,
      'base_rewards', jsonb_build_object('coins', 5000, 'account_xp', 5000, 'pet_xp', 5000, 'cells', 4)
    )
    when 'nightmare' then jsonb_build_object(
      'id', 'nightmare', 'label', 'Nightmare', 'base_hp', 1000000, 'hp_per_pet_level', 100000,
      'base_rewards', jsonb_build_object('coins', 10000, 'account_xp', 10000, 'pet_xp', 10000, 'cells', 5)
    )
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
    public.bf_room_raid_difficulty_config('legendary'),
    public.bf_room_raid_difficulty_config('nightmare')
  )
$function$;

do $action_patch$
declare
  definition text := pg_get_functiondef('public.bf_room_raid_action(text,jsonb)'::regprocedure);
  anchor text := $anchor$'hp_per_pet_level', difficulty_hp_per_level
    );$anchor$;
  replacement text := $replacement$'hp_per_pet_level', difficulty_hp_per_level
    );
    -- room_raid_difficulty_rewards_v2
    raid_snapshot := jsonb_set(
      raid_snapshot,
      '{rewards}',
      coalesce(raid_snapshot->'rewards', '{}'::jsonb)
        || coalesce(difficulty_cfg->'base_rewards', '{}'::jsonb),
      true
    );$replacement$;
begin
  if position('room_raid_difficulty_rewards_v2' in definition) > 0 then
    return;
  end if;
  if position(anchor in definition) = 0 then
    raise exception 'Room Raid creation snapshot changed; review difficulty rewards';
  end if;
  definition := replace(definition, anchor, replacement);
  execute definition;
end
$action_patch$;

notify pgrst, 'reload schema';
commit;
