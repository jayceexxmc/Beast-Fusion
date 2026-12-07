\set ON_ERROR_STOP on
do $test$
declare
  v_start text;
  v_settle text;
  v_action text;
  v_setup text;
  v_advance_position integer;
  v_shop_refresh_position integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  v_start:=pg_get_functiondef('public.bf_roguelite_start(uuid)'::regprocedure);
  if strpos(v_start,'values(uid,''active'',1,0,0,1,1)')=0 then
    raise exception 'New Roguelite runs must start with one Bonus Life.';
  end if;

  v_settle:=pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure);
  if strpos(v_settle,'b.level=10 and b.boss and not b.optional_boss')=0
    or strpos(v_settle,'''awaiting_life''')=0 then
    raise exception 'A loss to the mandatory Floor 10 Boss must preserve the skip choice.';
  end if;

  v_action:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  if strpos(v_action,'Only a lost first Floor 10 Boss can be skipped.')=0
    or strpos(v_action,'level=11,status=''active''')=0
    or strpos(v_action,'lost_boss.status=''lost''')=0 then
    raise exception 'Skipping a lost Floor 10 Boss must continue the run at Floor 11.';
  end if;
  v_advance_position:=strpos(v_action,'level=11,status=''active''');
  v_shop_refresh_position:=strpos(v_action,'shop=public.bf_roguelite_refresh_shop(id),updated_at=clock_timestamp()');
  if v_shop_refresh_position<=v_advance_position then
    raise exception 'Floor 11 shop refresh must happen after the level advances.';
  end if;

  v_setup:=pg_get_functiondef('public.bf_roguelite_battle_setup(uuid,uuid)'::regprocedure);
  if strpos(v_setup,'''avoid_lane_factors''')=0
    or strpos(v_setup,'prior.roguelite_battle_id=b.id')=0 then
    raise exception 'A Floor 10 Boss retry must receive the previous match lane factors.';
  end if;
end
$test$;
