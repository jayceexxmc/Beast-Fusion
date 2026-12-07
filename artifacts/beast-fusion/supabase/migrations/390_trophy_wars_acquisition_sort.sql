begin;

create or replace function public.bf_trophy_wars_state()
returns jsonb language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  match_row public.bf_trophy_wars_matches;
  current_week date:=date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;
begin
  if uid is null then raise exception 'Sign in to play Trophy Wars'; end if;
  select * into match_row from public.bf_trophy_wars_matches
    where user_id=uid or co_op_user_id=uid order by created_at desc limit 1;
  return jsonb_build_object(
    'current_user_id',uid,
    'gems',coalesce((select balance from public.bf_trophy_wars_gems where user_id=uid),0),
    'owned_trophies',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',c.id,'name',c.name,'image_path',c.image_path,'active',c.active,
      'created_at',c.created_at,'acquired_at',p.acquired_at,'quantity',p.quantity,
      'invaluable_quantity',p.invaluable_quantity,'monochrome_quantity',p.monochrome_quantity)
      order by c.name,c.id),'[]'::jsonb)
      from public.bf_player_trophies p join public.bf_trophy_catalog c on c.id=p.trophy_id
      where p.user_id=uid and p.quantity>0),
    'trophy_progress',(select coalesce(jsonb_agg(jsonb_build_object(
      'trophy_id',trophy_id,'wins',wins,'gold_unlocked_at',gold_unlocked_at) order by trophy_id),'[]'::jsonb)
      from public.bf_trophy_wars_trophy_progress where user_id=uid),
    'teams',(select coalesce(jsonb_agg(jsonb_build_object('slot',slot,'name',name,'roster',roster,'updated_at',updated_at)
      order by slot),'[]'::jsonb) from public.bf_trophy_wars_teams where user_id=uid),
    'match',case when match_row.id is null then null else jsonb_build_object(
      'id',match_row.id,'status',match_row.status,'state',match_row.state,
      'co_op_status',match_row.co_op_status,'co_op_user_id',match_row.co_op_user_id,
      'co_op_invited_user_id',match_row.co_op_invited_user_id,
      'co_op_left_user_id',match_row.co_op_left_user_id,
      'payout',case when match_row.payout ? 'players'
        then match_row.payout->'players'->uid::text else match_row.payout end,
      'forfeited',match_row.forfeited,'created_at',match_row.created_at,'completed_at',match_row.completed_at) end,
    'week_start',current_week,
    'leaderboard',(select coalesce(jsonb_agg(jsonb_build_object(
      'position',ranked.position,'user_id',ranked.user_id,'username',ranked.username,
      'wins',ranked.wins,'knockouts',ranked.knockouts,'base_hits',ranked.base_hits,'score',ranked.score)
      order by ranked.position),'[]'::jsonb)
      from (
        select row_number() over(order by s.score desc,s.wins desc,s.updated_at asc,p.username asc) as position,
          s.user_id,p.username,s.wins,s.knockouts,s.base_hits,s.score
        from public.bf_trophy_wars_weekly_scores s
        join public.profiles p on p.id=s.user_id
        where s.week_start=current_week
        order by s.score desc,s.wins desc,s.updated_at asc,p.username asc
        limit 100
      ) ranked)
  );
end
$$;

revoke all on function public.bf_trophy_wars_state() from public,anon;
grant execute on function public.bf_trophy_wars_state() to authenticated;

notify pgrst,'reload schema';
commit;
