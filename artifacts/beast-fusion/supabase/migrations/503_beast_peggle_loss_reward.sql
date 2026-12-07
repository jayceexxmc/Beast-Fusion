begin;

-- Keep completed rewards visible when a player reloads after a loss.
do $state$
declare
  definition text;
  needle text;
  replacement text;
begin
  definition:=pg_get_functiondef('public.bf_peggle_state(uuid)'::regprocedure);
  needle:=$needle$'preview_ready',l.preview_ready,'status',l.status$needle$;
  if strpos(definition,needle)=0 then
    raise exception 'Unexpected Beast Peggle state definition; loss reward migration was not applied';
  end if;
  replacement:=$replacement$'preview_ready',l.preview_ready,'receipt',l.receipt,'status',l.status$replacement$;
  execute replace(definition,needle,replacement);
end
$state$;

-- One 50-coin / 50-XP receipt per lost level, after at least three of the
-- board's twelve required orange objective pegs have been cleared.
do $shot$
declare
  definition text;
  needle text;
  replacement text;
begin
  definition:=pg_get_functiondef(
    'public.bf_peggle_apply_shot(uuid,uuid,text,integer,double precision,jsonb)'::regprocedure
  );
  needle:=$needle$  elsif l.status='lost' then
    update public.bf_peggle_runs set status='closed',ended_at=clock_timestamp()
      where id=l.run_id returning * into r;$needle$;
  if strpos(definition,needle)=0 then
    raise exception 'Unexpected Beast Peggle loss handler; loss rewards were not applied';
  end if;
  replacement:=$replacement$  elsif l.status='lost' then
    if l.orange_remaining<=9 then
      coin_reward:=50;
      xp_reward:=50;
      select level,total_xp+xp_reward into before_level,new_total
        from public.profiles where id=p_user for update;
      if not found then raise exception 'Player profile is unavailable'; end if;
      after_level:=public.level_for_xp(new_total);
      update public.profiles set total_xp=new_total,level=after_level where id=p_user;
      perform public.bf_credit_coins(
        p_user,'beast-peggle-loss:'||l.id::text,'minigame',coin_reward,
        jsonb_build_object('game','beastpeggle','level',l.level_number,
          'account_xp',xp_reward,'objective_pegs_cleared',12-l.orange_remaining)
      );
      update public.bf_peggle_levels
        set receipt=jsonb_build_object('coins',coin_reward,'account_xp',xp_reward,
          'streak_bonus',0,'streak',0)
        where id=l.id returning * into l;
    end if;
    update public.bf_peggle_runs set status='closed',ended_at=clock_timestamp()
      where id=l.run_id returning * into r;$replacement$;
  execute replace(definition,needle,replacement);
end
$shot$;

notify pgrst,'reload schema';
commit;
