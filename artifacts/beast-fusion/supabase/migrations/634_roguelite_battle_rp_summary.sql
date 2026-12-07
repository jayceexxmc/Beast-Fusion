create or replace function public.bf_roguelite_battle_rp_summary(p_user uuid,p_match uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  m public.bf_complex_matches;
  turn_rows jsonb:='[]'::jsonb;
  cards_played integer:=0;
  lanes_won integer:=0;
  turn_rp integer:=0;
  margin_rp integer:=0;
  relic_rp integer:=0;
  event_rp integer:=0;
begin
  select * into m
  from public.bf_complex_matches
  where id=p_match and host_user_id=p_user and roguelite_run_id is not null;
  if not found then raise exception 'This is not your Roguelite match.'; end if;
  if m.status<>'complete' or m.roguelite_battle_id is null
    or not exists(select 1 from public.bf_complex_roguelite_battles b
      where b.id=m.roguelite_battle_id and b.run_id=m.roguelite_run_id and b.settled_at is not null) then
    raise exception 'Roguelite battle rewards are not settled yet.';
  end if;

  with per_turn as (
    select tr.turn,tr.cards_played,tr.lanes_won,
      coalesce(e.amount,tr.cards_played+tr.lanes_won) as rp
    from public.bf_complex_roguelite_turn_rewards tr
    left join public.bf_complex_roguelite_rp_events e
      on e.run_id=tr.run_id and e.event_key='turn:'||p_match::text||':'||tr.turn::text
    where tr.match_id=p_match and tr.run_id=m.roguelite_run_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'turn',t.turn,
      'cards_played',t.cards_played,
      'lanes_won',t.lanes_won,
      'rp',t.rp,
      'bonus_rp',greatest(0,t.rp-t.cards_played-t.lanes_won)
    ) order by t.turn),'[]'::jsonb),
    coalesce(sum(t.cards_played),0)::integer,
    coalesce(sum(t.lanes_won),0)::integer,
    coalesce(sum(t.rp),0)::integer
  into turn_rows,cards_played,lanes_won,turn_rp
  from per_turn t;

  select coalesce(sum(amount),0)::integer into margin_rp
  from public.bf_complex_roguelite_rp_events
  where run_id=m.roguelite_run_id and event_key='margin:'||p_match::text;

  select coalesce(sum(amount),0)::integer into relic_rp
  from public.bf_complex_roguelite_rp_events
  where run_id=m.roguelite_run_id and event_key='relic-win:'||p_match::text;

  select coalesce(sum(amount),0)::integer into event_rp
  from public.bf_complex_roguelite_rp_events
  where run_id=m.roguelite_run_id
    and event_key in (
      'event:'||m.roguelite_battle_id::text,
      'event-fallback:'||m.roguelite_battle_id::text,
      'event-magnet:'||m.roguelite_battle_id::text,
      'lucky-clover:'||m.roguelite_battle_id::text
    );

  return jsonb_build_object(
    'match_id',p_match,
    'turns',turn_rows,
    'cards_played',cards_played,
    'lanes_won',lanes_won,
    'turn_rp',turn_rp,
    'turn_bonus_rp',greatest(0,turn_rp-cards_played-lanes_won),
    'margin_rp',margin_rp,
    'relic_rp',relic_rp,
    'event_rp',event_rp,
    'total_rp',turn_rp+margin_rp+relic_rp+event_rp
  );
end $$;

revoke all on function public.bf_roguelite_battle_rp_summary(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_roguelite_battle_rp_summary(uuid,uuid) to service_role;
