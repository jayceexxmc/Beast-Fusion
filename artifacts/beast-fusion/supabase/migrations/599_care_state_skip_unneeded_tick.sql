begin;
set local lock_timeout = '5s';

create or replace function public.bf_care_state_pre_activities()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  a public.bf_care_active;
  p public.bf_companions;
  w public.bf_care_wallets;
  c public.cards;
begin
  -- State reads need the mutating tick only when initialization or an hourly
  -- pet update is due. Avoid taking the wallet/advisory locks on ordinary polls.
  if not exists (
    select 1 from public.bf_wallets where user_id=uid
  ) or not exists (
    select 1 from public.bf_care_wallets where user_id=uid
  ) or not exists (
    select 1 from public.bf_care_active where user_id=uid
  ) or exists (
    select 1
    from public.bf_care_active active
    join public.bf_companions companion
      on companion.card_id=active.card_id
     and companion.user_id=uid
    where active.user_id=uid
      and companion.last_tick <= clock_timestamp()-interval '1 hour'
  ) or exists (
    select 1
    from public.bf_care_pet_slots slots
    join public.bf_companions companion
      on companion.card_id=slots.card_id
     and companion.user_id=uid
    where slots.user_id=uid
      and (
        companion.last_tick <= clock_timestamp()-interval '1 hour'
        or companion.hunger_updated_at <= clock_timestamp()-interval '1 hour'
      )
  ) then
    perform public.bf_care_tick();
  end if;

  select * into a from public.bf_care_active where user_id=uid;
  select * into w from public.bf_care_wallets where user_id=uid;
  select * into p from public.bf_companions where card_id=a.card_id;
  select * into c from public.cards where id=a.card_id;
  return jsonb_build_object(
    'food',w.food,
    'fusion_cells',w.fusion_cells,
    'level_reward_odds',public.bf_care_level_odds(),
    'server_time',clock_timestamp(),
    'active',case when c.id is null then null else
      to_jsonb(c)||jsonb_build_object(
        'name',coalesce(c.shared_name,c.name),
        'nickname',c.name,
        'cosmetics',public.bf_card_cosmetics(c.id)
      )
    end,
    'progress',case when p.card_id is null then null else
      jsonb_build_object(
        'level',p.level,
        'xp',p.xp,
        'needed',public.bf_care_xp_needed(p.level),
        'ready',p.xp>=public.bf_care_xp_needed(p.level),
        'passive_per_hour',10
      )
    end,
    'exploration',a.exploration,
    'exploration_rewards',case when a.exploration is null then null else
      public.bf_exploration_rewards((a.exploration->>'minutes')::integer)
    end,
    'exploration_reward_tiers',jsonb_build_array(
      public.bf_exploration_rewards(1),
      public.bf_exploration_rewards(5),
      public.bf_exploration_rewards(10)
    ),
    'next_battle_at',a.last_battle_at+interval '60 seconds'
  );
end
$function$;

revoke all on function public.bf_care_state_pre_activities() from public, anon, authenticated;
notify pgrst, 'reload schema';
commit;
