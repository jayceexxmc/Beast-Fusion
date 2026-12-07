begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

insert into public.bf_complex_roguelite_relics(id,name,description,cursed)
values(
  'relic_blocker',
  'Relic Blocker',
  'At the start of battle, one random player relic is nullified for that battle.',
  true
)
on conflict(id) do update set
  name=excluded.name,
  description=excluded.description,
  cursed=excluded.cursed;

do $record_turn_patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef(
    'public.bf_roguelite_record_turn(uuid,integer,integer,integer,integer)'::regprocedure
  ) into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite turn-reward function was not found.';
  end if;
  if strpos(v_definition,'blockedPlayerRelic')=0 then
    for v_old,v_new in
      select old_text,new_text from (values
        (
          $old$where relic->>'id'='scavengers_coin'$old$,
          $new$where m.state#>>'{roguelite,blockedPlayerRelic,id}' is distinct from 'scavengers_coin'
            and relic->>'id'='scavengers_coin'$new$
        ),
        (
          $old$where relic->>'id'='lane_investor'$old$,
          $new$where m.state#>>'{roguelite,blockedPlayerRelic,id}' is distinct from 'lane_investor'
            and relic->>'id'='lane_investor'$new$
        )
      ) patches(old_text,new_text)
    loop
      v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
      if v_count<>1 then
        raise exception 'Could not safely make Roguelite turn rewards respect Relic Blocker.';
      end if;
      v_definition:=replace(v_definition,v_old,v_new);
    end loop;
    execute v_definition;
  end if;
end
$record_turn_patch$;

do $settlement_patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite settlement function was not found.';
  end if;
  if strpos(v_definition,'blocked_relic_id')=0 then
    v_old:='bonus_rp integer:=0;';
    v_new:='bonus_rp integer:=0; blocked_relic_id text;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely add the blocked relic to Roguelite settlement.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='rp_before:=r.rogue_points;';
    v_new:=$new$blocked_relic_id:=m.state#>>'{roguelite,blockedPlayerRelic,id}';
  rp_before:=r.rogue_points;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely read the blocked relic during Roguelite settlement.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    for v_old,v_new in
      select old_text,new_text from (values
        (
          $old$where relic->>'id'='victory_dividend'$old$,
          $new$where blocked_relic_id is distinct from 'victory_dividend'
            and relic->>'id'='victory_dividend'$new$
        ),
        (
          $old$where relic->>'id'='boss_bounty'$old$,
          $new$where blocked_relic_id is distinct from 'boss_bounty'
            and relic->>'id'='boss_bounty'$new$
        ),
        (
          $old$where relic->>'id'='interest'$old$,
          $new$where blocked_relic_id is distinct from 'interest'
            and relic->>'id'='interest'$new$
        ),
        (
          $old$where relic->>'id'='trophy_hunter'$old$,
          $new$where blocked_relic_id is distinct from 'trophy_hunter'
            and relic->>'id'='trophy_hunter'$new$
        ),
        (
          $old$where relic->>'id'='treasure_map'$old$,
          $new$where blocked_relic_id is distinct from 'treasure_map'
            and relic->>'id'='treasure_map'$new$
        ),
        (
          $old$where relic->>'id'='lucky_purse'$old$,
          $new$where blocked_relic_id is distinct from 'lucky_purse'
            and relic->>'id'='lucky_purse'$new$
        )
      ) patches(old_text,new_text)
    loop
      v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
      if v_count<>1 then
        raise exception 'Could not safely make Roguelite settlement respect a blocked relic.';
      end if;
      v_definition:=replace(v_definition,v_old,v_new);
    end loop;
    execute v_definition;
  end if;
end
$settlement_patch$;

do $event_patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite event function was not found.';
  end if;
  if strpos(v_definition,'blocked_relic_id')=0 then
    v_old:='category text; element_filter text; card_id uuid;';
    v_new:='category text; element_filter text; card_id uuid; blocked_relic_id text;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely add Relic Blocker state to Roguelite events.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$if not found then raise exception 'Roguelite event battle not found.'; end if;$old$;
    v_new:=$new$if not found then raise exception 'Roguelite event battle not found.'; end if;
  select game_match.state#>>'{roguelite,blockedPlayerRelic,id}' into blocked_relic_id
    from public.bf_complex_matches game_match
    where game_match.roguelite_battle_id=p_battle;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely load the blocked relic for Roguelite event rewards.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    for v_old,v_new in
      select old_text,new_text from (values
        (
          $old$where relic->>'id'='event_magnet'$old$,
          $new$where blocked_relic_id is distinct from 'event_magnet'
            and relic->>'id'='event_magnet'$new$
        ),
        (
          $old$where relic->>'id'='lucky_clover'$old$,
          $new$where blocked_relic_id is distinct from 'lucky_clover'
            and relic->>'id'='lucky_clover'$new$
        )
      ) patches(old_text,new_text)
    loop
      v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
      if v_count<>1 then
        raise exception 'Could not safely suppress the blocked relic event bonus.';
      end if;
      v_definition:=replace(v_definition,v_old,v_new);
    end loop;
    execute v_definition;
  end if;
end
$event_patch$;

do $verify$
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
    or strpos(v_settlement,'blocked_relic_id')=0
    or strpos(v_event,'blocked_relic_id')=0
    or strpos(v_settlement,'blocked_relic_id is distinct from ''victory_dividend''')=0
    or strpos(v_event,'blocked_relic_id is distinct from ''lucky_clover''')=0 then
    raise exception 'Relic Blocker catalog or match reward handling is incomplete.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
