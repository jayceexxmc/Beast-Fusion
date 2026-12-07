begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $migration$
declare
  v_definition text;
  v_rp_anchor text:='bonus_rp:=0;'||chr(10);
  v_rp_addition text:='bonus_rp:=0;'||chr(10)||'    if b.boss then bonus_rp:=bonus_rp+50; end if;'||chr(10);
  v_old_coin text:='coin_reward:=case when b.boss then 1000 else 200 end;';
  v_new_coin text:='coin_reward:=case when b.boss then 1300 else 200 end;';
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The live Roguelite settlement function was not found.';
  end if;

  if strpos(v_definition,'if b.boss then bonus_rp:=bonus_rp+50; end if;')=0 then
    if strpos(v_definition,v_rp_anchor)=0 then
      raise exception 'The expected Roguelite win-bonus block was not found; refusing to patch a changed function.';
    end if;
    v_definition:=replace(v_definition,v_rp_anchor,v_rp_addition);
  end if;

  if strpos(v_definition,v_new_coin)=0 then
    if strpos(v_definition,v_old_coin)=0 then
      raise exception 'The expected Roguelite boss coin reward was not found; refusing to patch a changed function.';
    end if;
    v_definition:=replace(v_definition,v_old_coin,v_new_coin);
  end if;

  if strpos(v_definition,'perform public.bf_roguelite_award_points(r.id,bonus_rp')=0 then
    raise exception 'The Roguelite win-bonus award path changed; refusing to install a reward that would not settle.';
  end if;

  execute v_definition;
end
$migration$;

commit;
