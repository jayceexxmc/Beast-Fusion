begin;
set local lock_timeout = '5s';

alter table public.bf_community_weekly_goal_settings
  drop constraint if exists bf_community_weekly_goal_settings_reward_kind_check;
alter table public.bf_community_weekly_goal_settings
  add constraint bf_community_weekly_goal_settings_reward_kind_check
  check (reward_kind in ('card', 'variant', 'trophy'));

alter table public.bf_community_weekly_goal_runs
  drop constraint if exists bf_community_weekly_goal_runs_reward_kind_check;
alter table public.bf_community_weekly_goal_runs
  add constraint bf_community_weekly_goal_runs_reward_kind_check
  check (reward_kind in ('card', 'variant', 'trophy'));

do $community_goal_trophy_reward$
declare
  admin_definition text := pg_get_functiondef(
    'public.bf_admin_community_weekly_goal_save(jsonb)'::regprocedure
  );
  public_definition text := pg_get_functiondef(
    'public.bf_community_weekly_goal_state()'::regprocedure
  );
  old_reward_allowlist text := $old$or coalesce(p_payload->>'reward_kind', '') not in ('card', 'variant')$old$;
  new_reward_allowlist text := $new$or coalesce(p_payload->>'reward_kind', '') not in ('card', 'variant', 'trophy')$new$;
  old_reward_error text := $old$Choose a weekly goal, target, and exclusive card or variant reward$old$;
  new_reward_error text := $new$Choose a weekly goal, target, and reward$new$;
  old_active_error text := $old$Choose an active exclusive card or variant from the catalog$old$;
  new_active_error text := $new$Choose an active reward from the catalog$new$;
  old_variant_branch text := $old$  else
    select public.bf_variant_info(v.id) into reward_snapshot_value
    from public.bf_card_variants v
    where v.id = reward_key_value
      and v.active and v.exclusive
      and v.ranked_prize = false
      and v.raid_event_id is null
      and v.room_raid_template_id is null;
    reward_name_value := case
      when coalesce(reward_snapshot_value->>'parent_name', '') = '' then reward_snapshot_value->>'label'
      else (reward_snapshot_value->>'parent_name') || ' · ' || (reward_snapshot_value->>'label')
    end;
  end if;$old$;
  new_variant_branch text := $new$  elsif reward_kind_value = 'variant' then
    select public.bf_variant_info(v.id) into reward_snapshot_value
    from public.bf_card_variants v
    where v.id = reward_key_value
      and v.active and v.exclusive
      and v.ranked_prize = false
      and v.raid_event_id is null
      and v.room_raid_template_id is null;
    reward_name_value := case
      when coalesce(reward_snapshot_value->>'parent_name', '') = '' then reward_snapshot_value->>'label'
      else (reward_snapshot_value->>'parent_name') || ' · ' || (reward_snapshot_value->>'label')
    end;
  else
    select to_jsonb(t) into reward_snapshot_value
    from public.bf_trophy_catalog t
    where t.id = reward_key_value and t.active;
    reward_name_value := reward_snapshot_value->>'name';
  end if;$new$;
  old_public_variant_branch text := $old$  else
    preview_stats := coalesce($old$;
  new_public_variant_branch text := $new$  elsif goal.reward_kind = 'variant' then
    preview_stats := coalesce($new$;
  old_public_branch_end text := $old$      'crop_y', 50
    );
  end if;

  return jsonb_build_object($old$;
  new_public_branch_end text := $new$      'crop_y', 50
    );
  else
    reward_preview := jsonb_build_object(
      'kind', 'trophy',
      'id', goal.reward_snapshot->>'id',
      'name', goal.reward_name,
      'category', 'Trophy',
      'image_path', goal.reward_snapshot->>'image_path'
    );
  end if;

  return jsonb_build_object($new$;
begin
  if position(old_reward_allowlist in admin_definition) = 0
    or position(old_reward_error in admin_definition) = 0
    or position(old_active_error in admin_definition) = 0
    or position(old_variant_branch in admin_definition) = 0 then
    raise exception 'Unexpected weekly-goal save function; inspect before adding trophy rewards';
  end if;
  admin_definition := replace(admin_definition, old_reward_allowlist, new_reward_allowlist);
  admin_definition := replace(admin_definition, old_reward_error, new_reward_error);
  admin_definition := replace(admin_definition, old_active_error, new_active_error);
  admin_definition := replace(admin_definition, old_variant_branch, new_variant_branch);
  execute admin_definition;

  if position(old_public_variant_branch in public_definition) = 0
    or position(old_public_branch_end in public_definition) = 0 then
    raise exception 'Unexpected weekly-goal preview function; inspect before adding trophy rewards';
  end if;
  public_definition := replace(public_definition, old_public_variant_branch, new_public_variant_branch);
  public_definition := replace(public_definition, old_public_branch_end, new_public_branch_end);
  execute public_definition;
end
$community_goal_trophy_reward$;

notify pgrst, 'reload schema';
commit;
