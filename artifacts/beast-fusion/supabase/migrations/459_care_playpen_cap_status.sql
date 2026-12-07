begin;

do $patch$
declare
  function_source text;
  return_anchor constant text := $old$
  return jsonb_build_object(
    'session_active',true,
    'session_id',session_row.session_id,
$old$;
  return_replacement constant text := $new$
  select * into v_daily
  from public.bf_care_playpen_daily_caps
  where user_id=p_user
    and eastern_date=(p_stamp at time zone 'America/New_York')::date;

  return jsonb_build_object(
    'session_active',true,
    'session_id',session_row.session_id,
$new$;
  reward_anchor constant text := $old$
    'pet_xp',v_pet_xp_awarded,
$old$;
  reward_replacement constant text := $new$
    'pet_xp',v_pet_xp_awarded,
    'daily_caps_reached',jsonb_build_object(
      'coins',coalesce(v_daily.coins_awarded,0)>=10000,
      'account_xp',coalesce(v_daily.account_xp_awarded,0)>=10000,
      'pet_xp',coalesce(v_daily.pet_xp_awarded,0)>=10000
    ),
$new$;
begin
  if to_regclass('public.bf_care_playpen_daily_caps') is null then
    raise exception 'Care Den daily cap table is missing';
  end if;
  select pg_get_functiondef(
    'public.bf_care_playpen_settle(uuid,uuid,timestamptz)'::regprocedure
  ) into function_source;
  if function_source is null
     or position(return_anchor in function_source)=0
     or position(reward_anchor in function_source)=0 then
    raise exception 'Playpen settlement changed; inspect its return payload before applying cap status';
  end if;
  if position('daily_caps_reached' in function_source)>0 then
    raise exception 'Playpen settlement already reports daily cap status';
  end if;
  if length(function_source)-length(replace(function_source,return_anchor,''))<>length(return_anchor)
     or length(function_source)-length(replace(function_source,reward_anchor,''))<>length(reward_anchor) then
    raise exception 'Expected one final Playpen settlement return and one cap reward field';
  end if;

  function_source:=replace(function_source,return_anchor,return_replacement);
  function_source:=replace(function_source,reward_anchor,reward_replacement);
  execute function_source;
end
$patch$;

notify pgrst,'reload schema';
commit;
