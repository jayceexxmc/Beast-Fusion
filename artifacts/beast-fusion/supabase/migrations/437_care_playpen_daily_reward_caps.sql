begin;

create table if not exists public.bf_care_playpen_daily_caps (
  user_id uuid primary key references auth.users(id) on delete cascade,
  eastern_date date not null,
  coins_awarded integer not null default 0 check (coins_awarded between 0 and 10000),
  account_xp_awarded integer not null default 0 check (account_xp_awarded between 0 and 10000),
  pet_xp_awarded integer not null default 0 check (pet_xp_awarded between 0 and 10000),
  updated_at timestamptz not null default clock_timestamp()
);

revoke all on public.bf_care_playpen_daily_caps from public,anon,authenticated;

do $patch$
declare
  function_source text;
  declaration_anchor constant text := $old$
  new_level integer;
$old$;
  declaration_replacement constant text := $new$
  new_level integer;
  v_daily public.bf_care_playpen_daily_caps;
  v_game_date date;
  v_coins_awarded integer:=0;
  v_account_xp_awarded integer:=0;
  v_pet_xp_awarded integer:=0;
$new$;
  reward_anchor constant text := $old$
  if elapsed_seconds>0 then
    perform set_config('bf.reward_match_id','',true);
    perform set_config('bf.reward_room_id','',true);
    update public.profiles
    set total_xp=total_xp+elapsed_seconds,
        level=public.level_for_xp((total_xp+elapsed_seconds)::integer)
    where id=p_user
    returning level into new_level;
    update public.bf_companions
    set xp=xp+elapsed_seconds
    where user_id=p_user and card_id=session_row.card_id;
    total_seconds:=session_row.total_active_seconds+elapsed_seconds;
    insert into public.bf_wallets(user_id) values(p_user) on conflict do nothing;
    update public.bf_wallets
    set balance=balance+elapsed_seconds,updated_at=clock_timestamp()
    where user_id=p_user;
  else
    total_seconds:=session_row.total_active_seconds;
  end if;
$old$;
  reward_replacement constant text := $new$
  if elapsed_seconds>0 then
    v_game_date:=(p_stamp at time zone 'America/New_York')::date;
    insert into public.bf_care_playpen_daily_caps(user_id,eastern_date)
    values(p_user,v_game_date)
    on conflict(user_id) do nothing;
    select * into v_daily
    from public.bf_care_playpen_daily_caps
    where user_id=p_user
    for update;
    if v_daily.eastern_date is distinct from v_game_date then
      update public.bf_care_playpen_daily_caps
      set eastern_date=v_game_date,
          coins_awarded=0,
          account_xp_awarded=0,
          pet_xp_awarded=0,
          updated_at=clock_timestamp()
      where user_id=p_user
      returning * into v_daily;
    end if;

    v_coins_awarded:=least(elapsed_seconds,greatest(0,10000-v_daily.coins_awarded));
    v_account_xp_awarded:=least(elapsed_seconds,greatest(0,10000-v_daily.account_xp_awarded));
    v_pet_xp_awarded:=least(elapsed_seconds,greatest(0,10000-v_daily.pet_xp_awarded));
    update public.bf_care_playpen_daily_caps
    set coins_awarded=coins_awarded+v_coins_awarded,
        account_xp_awarded=account_xp_awarded+v_account_xp_awarded,
        pet_xp_awarded=pet_xp_awarded+v_pet_xp_awarded,
        updated_at=clock_timestamp()
    where user_id=p_user;

    perform set_config('bf.reward_match_id','',true);
    perform set_config('bf.reward_room_id','',true);
    if v_account_xp_awarded>0 then
      update public.profiles
      set total_xp=total_xp+v_account_xp_awarded,
          level=public.level_for_xp((total_xp+v_account_xp_awarded)::integer)
      where id=p_user
      returning level into new_level;
    end if;
    if v_pet_xp_awarded>0 then
      update public.bf_companions
      set xp=xp+v_pet_xp_awarded
      where user_id=p_user and card_id=session_row.card_id;
    end if;
    total_seconds:=session_row.total_active_seconds+elapsed_seconds;
    insert into public.bf_wallets(user_id) values(p_user) on conflict do nothing;
    if v_coins_awarded>0 then
      update public.bf_wallets
      set balance=balance+v_coins_awarded,updated_at=clock_timestamp()
      where user_id=p_user;
    end if;
  else
    total_seconds:=session_row.total_active_seconds;
  end if;
$new$;
  return_anchor constant text := $old$
    'seconds_awarded',elapsed_seconds,
    'coins',elapsed_seconds,
    'account_xp',elapsed_seconds,
    'pet_xp',elapsed_seconds,
$old$;
  return_replacement constant text := $new$
    'seconds_awarded',greatest(v_coins_awarded,v_account_xp_awarded,v_pet_xp_awarded),
    'coins',v_coins_awarded,
    'account_xp',v_account_xp_awarded,
    'pet_xp',v_pet_xp_awarded,
$new$;
begin
  select pg_get_functiondef(
    'public.bf_care_playpen_settle(uuid,uuid,timestamptz)'::regprocedure
  ) into function_source;

  if function_source is null then
    raise exception 'The current Playpen settlement function was not found';
  end if;

  if position(declaration_anchor in function_source)=0
     or position(reward_anchor in function_source)=0
     or position(return_anchor in function_source)=0 then
    raise exception 'Playpen settlement has changed; inspect its current definition before applying daily caps';
  end if;

  if length(function_source)-length(replace(function_source,declaration_anchor,''))<>length(declaration_anchor)
     or length(function_source)-length(replace(function_source,reward_anchor,''))<>length(reward_anchor)
     or length(function_source)-length(replace(function_source,return_anchor,''))<>length(return_anchor) then
    raise exception 'Expected exactly one Playpen settlement anchor for each daily-cap change';
  end if;

  function_source:=replace(function_source,declaration_anchor,declaration_replacement);
  function_source:=replace(function_source,reward_anchor,reward_replacement);
  function_source:=replace(function_source,return_anchor,return_replacement);
  execute function_source;
end
$patch$;

commit;
