do $$
declare
  v_name text;
  v_description text;
  v_cursed boolean;
  v_turn text;
  v_settlement text;
  v_event text;
begin
  select name,description,cursed into v_name,v_description,v_cursed
  from public.bf_complex_roguelite_relics where id='relic_blocker';
  select pg_get_functiondef(
    'public.bf_roguelite_record_turn(uuid,integer,integer,integer,integer)'::regprocedure
  ) into v_turn;
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_settlement;
  select pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure)
    into v_event;

  if v_name is distinct from 'Relic Blocker'
    or v_description is distinct from 'At the start of battle, one random player relic is nullified for that battle.'
    or v_cursed is distinct from true
    or strpos(v_turn,'blockedPlayerRelic')=0
    or strpos(v_turn,'is distinct from ''scavengers_coin''')=0
    or strpos(v_turn,'is distinct from ''lane_investor''')=0
    or strpos(v_settlement,'blocked_relic_id is distinct from ''victory_dividend''')=0
    or strpos(v_settlement,'blocked_relic_id is distinct from ''boss_bounty''')=0
    or strpos(v_settlement,'blocked_relic_id is distinct from ''interest''')=0
    or strpos(v_settlement,'blocked_relic_id is distinct from ''trophy_hunter''')=0
    or strpos(v_settlement,'blocked_relic_id is distinct from ''treasure_map''')=0
    or strpos(v_settlement,'blocked_relic_id is distinct from ''lucky_purse''')=0
    or strpos(v_event,'blocked_relic_id is distinct from ''event_magnet''')=0
    or strpos(v_event,'blocked_relic_id is distinct from ''lucky_clover''')=0 then
    raise exception 'Relic Blocker is missing from its catalog or a match reward path.';
  end if;
end
$$;
