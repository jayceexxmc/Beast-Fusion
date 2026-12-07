begin;

do $test$
declare
  advance_body text;
  manual_body text;
  notice_body text;
  presence_body text;
begin
  if to_regclass('public.bf_solo_raid_page_presence') is null then
    raise exception 'Solo Raid page presence table is missing';
  end if;
  advance_body:=pg_get_functiondef('public.bf_solo_raid_advance(uuid)'::regprocedure);
  manual_body:=pg_get_functiondef('public.bf_solo_raid_manual_tap(jsonb)'::regprocedure);
  notice_body:=pg_get_functiondef('public.bf_solo_raid_send_victory_notice(uuid,uuid,integer)'::regprocedure);
  presence_body:=pg_get_functiondef('public.bf_solo_raid_presence_set(boolean,uuid,uuid)'::regprocedure);
  if position('bf_solo_raid_send_victory_notice(d.user_id,d.id,d.enemy_count)' in advance_body)=0 then
    raise exception 'Hourly Solo Raid defeat does not use the presence-aware notice helper';
  end if;
  if position('bf_solo_raid_send_victory_notice(uid,den.id,den.enemy_count)' in manual_body)=0 then
    raise exception 'Manual Solo Raid defeat does not use the presence-aware notice helper';
  end if;
  if position('last_seen_at>clock_timestamp()-interval ''90 seconds''' in notice_body)=0 then
    raise exception 'Victory notices are not suppressed for recently present players';
  end if;
  if position('bf_solo_raid_dens' in presence_body)=0 or position('status=''active''' in presence_body)=0 then
    raise exception 'Presence updates are not restricted to the owner’s active den';
  end if;
end
$test$;

rollback;
