begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_start(uuid)'::regprocedure);
  if strpos(v_definition,'values(uid,''active'',1,0,0,1,1)')=0 then
    v_old:=$old$values(uid,'active',1,0,0,0,1) returning * into new_run;$old$;
    v_new:=$new$values(uid,'active',1,0,0,1,1) returning * into new_run;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Roguelite start function changed; refusing to set an unexpected starting Bonus Life value.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;

  v_definition:=pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure);
  if strpos(v_definition,'b.level=10 and b.boss and not b.optional_boss')=0 then
    v_old:=$old$next_status:=case when r.bonus_lives>0 then 'awaiting_life' else 'complete' end;$old$;
    v_new:=$new$next_status:=case
      when r.bonus_lives>0 or (b.level=10 and b.boss and not b.optional_boss) then 'awaiting_life'
      else 'complete'
    end;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Roguelite settlement changed; refusing to preserve the Floor 10 Boss skip choice.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$summary:=case when auto_retry
      then 'Defeat · Phoenix Feather consumed one Bonus Life and is retrying this battle.'
      when next_status='awaiting_life' then 'Defeat · use a Bonus Life to retry this same battle, or forfeit the run.'
      else 'Defeat · the run has ended.' end;$old$;
    v_new:=$new$summary:=case
      when b.level=10 and b.boss and not b.optional_boss and auto_retry
        then 'Defeat · Phoenix Feather consumed a Bonus Life and is retrying the Floor 10 Boss automatically.'
      when b.level=10 and b.boss and not b.optional_boss and r.bonus_lives>0
        then 'Defeat · retry the Floor 10 Boss with a Bonus Life, or skip it to continue at Floor 11.'
      when b.level=10 and b.boss and not b.optional_boss
        then 'Defeat · skip the Floor 10 Boss to continue at Floor 11.'
      when auto_retry
        then 'Defeat · Phoenix Feather consumed one Bonus Life and is retrying this battle.'
      when next_status='awaiting_life'
        then 'Defeat · use a Bonus Life to retry this same battle, or forfeit the run.'
      else 'Defeat · the run has ended.'
    end;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Roguelite loss summary changed; refusing to add the Floor 10 Boss options.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;

  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  if strpos(v_definition,'Only a lost first Floor 10 Boss can be skipped.')=0 then
    v_old:=$old$if r.status='awaiting_life' and p_action<>'forfeit_run'
    and not (p_action='choose_event' and r.event->>'id'='quiet_return_relic') then$old$;
    v_new:=$new$if r.status='awaiting_life' and p_action<>'forfeit_run'
    and not (p_action='choose_event' and r.event->>'id'='quiet_return_relic')
    and not (p_action='skip_boss' and r.level=10
      and coalesce((r.pending_battle->>'boss')::boolean,false)
      and not coalesce((r.pending_battle->>'optional')::boolean,false)) then$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Roguelite action guard changed; refusing to allow only the intended Boss skip.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$elsif p_action='skip_boss' then
    if coalesce((r.pending_battle->>'boss')::boolean,false) is not true
      or coalesce((r.pending_battle->>'optional')::boolean,false) is not true then
      raise exception 'Only optional Boss encounters can be skipped.';
    end if;
    update public.bf_complex_roguelite_battles set status='skipped'
      where id=(r.pending_battle->>'id')::uuid and run_id=r.id and status='prepared';
    update public.bf_complex_roguelite_runs set pending_battle=null,
      event=null,updated_at=clock_timestamp() where id=r.id;$old$;
    v_new:=$new$elsif p_action='skip_boss' then
    if coalesce((r.pending_battle->>'boss')::boolean,false) is true
      and coalesce((r.pending_battle->>'optional')::boolean,false) is true then
      update public.bf_complex_roguelite_battles set status='skipped'
        where id=(r.pending_battle->>'id')::uuid and run_id=r.id and status='prepared';
      update public.bf_complex_roguelite_runs set pending_battle=null,
        event=null,updated_at=clock_timestamp() where id=r.id;
    elsif r.status='awaiting_life' and r.level=10
      and coalesce((r.pending_battle->>'boss')::boolean,false) is true
      and coalesce((r.pending_battle->>'optional')::boolean,false) is false then
      if not exists(
        select 1 from public.bf_complex_roguelite_battles lost_boss
        where lost_boss.id=(r.pending_battle->>'id')::uuid
          and lost_boss.run_id=r.id and lost_boss.level=10
          and lost_boss.boss and not lost_boss.optional_boss
          and lost_boss.status='lost'
      ) then
        raise exception 'Only a lost first Floor 10 Boss can be skipped.';
      end if;
      update public.bf_complex_roguelite_battles set status='skipped'
        where id=(r.pending_battle->>'id')::uuid and run_id=r.id and status='lost';
      update public.bf_complex_roguelite_runs set
        level=11,status='active',pending_battle=null,event=null,
        last_result=jsonb_set(coalesce(last_result,'{}'::jsonb),'{summary}',
          to_jsonb(coalesce(last_result->>'summary','Defeat.')
            ||' The Floor 10 Boss was skipped; continue at Floor 11.'),true),
        updated_at=clock_timestamp()
      where id=r.id;
      update public.bf_complex_roguelite_runs set
        shop=public.bf_roguelite_refresh_shop(id),updated_at=clock_timestamp()
      where id=r.id;
    else
      raise exception 'Only an optional Boss or a lost Floor 10 Boss can be skipped.';
    end if;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Roguelite Boss skip action changed; refusing to patch an unexpected branch.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;

  v_definition:=pg_get_functiondef('public.bf_roguelite_battle_setup(uuid,uuid)'::regprocedure);
  if strpos(v_definition,'''avoid_lane_factors''')=0 then
    v_old:=$old$'restricted_card_ids',case when not b.boss then$old$;
    v_new:=$new$'avoid_lane_factors',case
      when b.level=10 and b.boss and not b.optional_boss and b.retry_count>0 then coalesce(
        (select jsonb_agg(lane.value->>'factor' order by lane.ordinality)
         from (
           select prior.state->'lanes' as lanes
           from public.bf_complex_matches prior
           where prior.roguelite_battle_id=b.id and prior.id<>p_match
             and prior.state ? 'lanes'
           order by prior.created_at desc
           limit 1
         ) previous_match
         cross join lateral jsonb_array_elements(coalesce(previous_match.lanes,'[]'::jsonb))
           with ordinality lane(value,ordinality)
        ),'[]'::jsonb)
      else '[]'::jsonb end,
    'restricted_card_ids',case when not b.boss then$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Roguelite battle setup changed; refusing to add prior lane factors to the retry context.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$patch$;

commit;
