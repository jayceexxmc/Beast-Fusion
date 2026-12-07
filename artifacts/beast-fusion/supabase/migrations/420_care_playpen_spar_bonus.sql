begin;

do $migration$
declare
  definition text;
  old_roll text := 'roll:=public.bf_random_int(6)+1;delta:=case when roll>=4 then public.bf_care_level_reward(50,p.level) else -10 end;';
  new_roll text := $new_roll$
if p_payload ? 'playpen_spar_extra_taps' then
   if coalesce(p_payload->>'playpen_spar_extra_taps','') !~ '^(0|[1-9][0-9]*)$' then
    raise exception 'Invalid Playpen spar bonus';
   end if;
   n:=(p_payload->>'playpen_spar_extra_taps')::integer;
   if n not between 0 and 16 then raise exception 'Playpen spar bonus is out of range';end if;
   if not exists(
    select 1 from public.bf_care_playpen_sessions
    where user_id=uid and card_id=p.card_id and session_id is not null
     and last_heartbeat_at>clock_timestamp()-interval '30 seconds'
   ) then raise exception 'Keep your Playpen session active to claim this spar result';end if;
   roll:=6;
   delta:=public.bf_care_level_reward(50,p.level);
   delta:=delta+floor(delta::numeric*n/100)::bigint;
  else
   roll:=public.bf_random_int(6)+1;
   delta:=case when roll>=4 then public.bf_care_level_reward(50,p.level) else -10 end;
  end if;
$new_roll$;
  old_event text := 'event:=jsonb_build_object(''kind'',''battle'',''roll'',roll,''message'',case when roll>=4 then ''Victory! Your companion gained card XP.'' else ''A tough battle. Your companion lost some card XP.'' end);';
  new_event text := $new_event$
event:=jsonb_build_object(
    'kind','battle',
    'roll',roll,
    'message',case when roll>=4 then
      'Victory! Your companion gained card XP.'||
      case when p_payload ? 'playpen_spar_extra_taps' and n>0
        then format(' Extra target taps added a %s%% Pet XP bonus.',n) else '' end
      else 'A tough battle. Your companion lost some card XP.' end,
    'extra_taps',case when p_payload ? 'playpen_spar_extra_taps' then n else 0 end,
    'bonus_percent',case when p_payload ? 'playpen_spar_extra_taps' then n else 0 end);
$new_event$;
begin
  definition:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);

  if position('playpen_spar_extra_taps' in definition)=0 then
    if position(old_roll in definition)=0 or position(old_event in definition)=0 then
      raise exception 'Inspect the current Care Den battle action before applying Playpen spar rewards';
    end if;
    definition:=replace(definition,old_roll,new_roll);
    definition:=replace(definition,old_event,new_event);
    execute definition;
  elsif position('last_heartbeat_at>clock_timestamp()-interval ''30 seconds''' in definition)=0
     or position('delta:=delta+floor(delta::numeric*n/100)::bigint;' in definition)=0
     or position('''bonus_percent''' in definition)=0 then
    raise exception 'Playpen spar reward implementation differs from the expected version';
  end if;
end
$migration$;

notify pgrst,'reload schema';
commit;
