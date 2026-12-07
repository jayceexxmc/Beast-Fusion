begin;
set local lock_timeout = '5s';

create or replace function public.bf_community_weekly_goal_state()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  week_value date := date_trunc('week', clock_timestamp() at time zone 'America/New_York')::date;
  goal public.bf_community_weekly_goal_runs;
  reward_preview jsonb;
  preview_stats jsonb;
  parent_art text;
begin
  if uid is null then raise exception 'Sign in to view the community goal'; end if;
  perform public.bf_community_weekly_goal_ensure(week_value);
  perform public.bf_community_weekly_goal_complete(week_value);
  select * into goal from public.bf_community_weekly_goal_runs where week_start = week_value;
  if not found or not goal.active then return null; end if;

  if goal.reward_kind = 'card' then
    select s.image_path into parent_art
    from public.bf_shared_defaults s
    where s.identity = 'animal:' || goal.reward_key::text;

    reward_preview := jsonb_build_object(
      'id', goal.reward_snapshot->>'id',
      'name', goal.reward_snapshot->>'name',
      'element', goal.reward_snapshot->>'element',
      'secondary_element', goal.reward_snapshot->'secondary_element',
      'tertiary_element', goal.reward_snapshot->'tertiary_element',
      'power', coalesce(nullif(goal.reward_snapshot->>'power', '')::integer, 0),
      'rarity', coalesce(goal.reward_snapshot->>'rarity', 'common'),
      'category', 'Animal',
      'species', goal.reward_snapshot->>'species',
      'scientific_name', goal.reward_snapshot->>'scientific_name',
      'art_seed', nullif(goal.reward_snapshot->>'art_seed', '')::integer,
      'image_path', null,
      'shared_image_path', parent_art,
      'crop_x', 50,
      'crop_y', 50
    );
  else
    preview_stats := coalesce(
      nullif(goal.reward_snapshot->'effective_stats', 'null'::jsonb),
      nullif(goal.reward_snapshot->'standalone_stats', 'null'::jsonb),
      '{}'::jsonb
    );
    select s.image_path into parent_art
    from public.bf_shared_defaults s
    where s.identity = goal.reward_snapshot->>'parent_identity';

    reward_preview := jsonb_build_object(
      'id', goal.reward_snapshot->>'id',
      'name', coalesce(
        nullif(goal.reward_snapshot->>'parent_name', '') || ' · ' || nullif(goal.reward_snapshot->>'label', ''),
        goal.reward_snapshot->>'label'
      ),
      'element', coalesce(preview_stats->>'element', 'Earth'),
      'secondary_element', preview_stats->'secondary_element',
      'tertiary_element', preview_stats->'tertiary_element',
      'power', coalesce(nullif(preview_stats->>'power', '')::integer, 0),
      'rarity', coalesce(preview_stats->>'rarity', 'common'),
      'category', case
        when coalesce(goal.reward_snapshot->>'parent_identity', '') like 'fusion:%' then 'Fusion'
        else coalesce(preview_stats->>'category', 'Animal')
      end,
      'species', coalesce(goal.reward_snapshot->>'parent_name', goal.reward_snapshot->>'label'),
      'image_path', null,
      'shared_image_path', coalesce(nullif(goal.reward_snapshot->>'image_path', ''), parent_art),
      'variant_id', goal.reward_snapshot->>'id',
      'standalone_variant_id', goal.reward_snapshot->>'id',
      'variant_label', goal.reward_snapshot->>'label',
      'crop_x', 50,
      'crop_y', 50
    );
  end if;

  return jsonb_build_object(
    'week_start', goal.week_start,
    'week_end', goal.week_start + 7,
    'title', goal.title,
    'description', goal.description,
    'metric', goal.metric,
    'target', goal.target,
    'progress', goal.progress,
    'completed', goal.completed_at is not null,
    'reward_kind', goal.reward_kind,
    'reward_name', goal.reward_name,
    'reward_preview', reward_preview,
    'recipient_count', goal.recipient_count,
    'reward_received', exists (
      select 1 from public.bf_inbox_recipients r
      where r.user_id = uid and r.message_id = goal.inbox_message_id
    ),
    'reward_claimed', exists (
      select 1 from public.bf_inbox_recipients r
      where r.user_id = uid and r.message_id = goal.inbox_message_id and r.claimed_at is not null
    )
  );
end;
$$;

revoke all on function public.bf_community_weekly_goal_state() from public, anon;
grant execute on function public.bf_community_weekly_goal_state() to authenticated;
notify pgrst, 'reload schema';
commit;
