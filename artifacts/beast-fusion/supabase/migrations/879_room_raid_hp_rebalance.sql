begin;
select set_config('search_path', 'public, pg_temp', true);

-- Apply the HP rebalance only to newly created difficulty-tier rooms.
-- Existing room snapshots retain their stored HP and scaling.
create or replace function public.bf_room_raid_difficulty_config(p_difficulty text)
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $function$
  select case lower(coalesce(p_difficulty, ''))
    when 'easy' then jsonb_build_object(
      'id', 'easy', 'label', 'Easy', 'base_hp', 25000, 'hp_per_pet_level', 1250,
      'base_rewards', jsonb_build_object('coins', 1000, 'account_xp', 1000, 'pet_xp', 1000, 'cells', 1)
    )
    when 'normal' then jsonb_build_object(
      'id', 'normal', 'label', 'Normal', 'base_hp', 50000, 'hp_per_pet_level', 2500,
      'base_rewards', jsonb_build_object('coins', 2000, 'account_xp', 2000, 'pet_xp', 2000, 'cells', 2)
    )
    when 'hard' then jsonb_build_object(
      'id', 'hard', 'label', 'Hard', 'base_hp', 100000, 'hp_per_pet_level', 5000,
      'base_rewards', jsonb_build_object('coins', 3000, 'account_xp', 3000, 'pet_xp', 3000, 'cells', 3)
    )
    when 'legendary' then jsonb_build_object(
      'id', 'legendary', 'label', 'Legendary', 'base_hp', 250000, 'hp_per_pet_level', 12500,
      'base_rewards', jsonb_build_object('coins', 5000, 'account_xp', 5000, 'pet_xp', 5000, 'cells', 4)
    )
    when 'nightmare' then jsonb_build_object(
      'id', 'nightmare', 'label', 'Nightmare', 'base_hp', 500000, 'hp_per_pet_level', 25000,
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

notify pgrst, 'reload schema';
commit;
