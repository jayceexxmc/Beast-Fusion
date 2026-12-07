begin;

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  -- Add the per-turn Point Leader multiplier to solo match finalization.
  v_definition := pg_get_functiondef('public.finish_match(uuid)'::regprocedure);
  v_old := '  v_score_multiplier integer := 1;';
  v_new := v_old || E'\n  v_turn_leads integer := 0;\n  v_dominator_multiplier integer := 1;\n  v_point_leader_multiplier integer := 1;';
  if strpos(v_definition, v_old) = 0 then raise exception 'finish_match declaration changed; refusing migration'; end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := '  if v_match.xp_awarded>0 or v_match.outcome is not null then';
  v_new := $finish_lead_count$
  v_scores:=v_match.scores;
  select count(*)::integer into v_turn_leads
    from jsonb_array_elements(coalesce(v_match.turn_log,'[]'::jsonb)) as log_row(entry)
    where jsonb_typeof(log_row.entry->'points')='array'
      and (log_row.entry->'points'->>0) is not null
      and not exists (
        select 1 from jsonb_array_elements(log_row.entry->'points') with ordinality as other(point,ordinality)
        where other.ordinality>1
          and (other.point#>>'{}')::integer >= (log_row.entry->'points'->>0)::integer
      );
  v_dominator_multiplier:=case when coalesce(v_scores[1],0)>=30 then 2 else 1 end;
  v_point_leader_multiplier:=case when v_turn_leads>=4 then 2 else 1 end;
  v_score_multiplier:=v_dominator_multiplier*v_point_leader_multiplier;

  if v_match.xp_awarded>0 or v_match.outcome is not null then
$finish_lead_count$;
  if strpos(v_definition, v_old) = 0 then raise exception 'finish_match retry block changed; refusing migration'; end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := $finish_retry_json$'score_bonus_multiplier',case when coalesce(v_match.scores[1],0)>=30 then 2 else 1 end);$finish_retry_json$;
  v_new := $finish_retry_replacement$'score_bonus_multiplier',v_score_multiplier,
      'dominator_multiplier',v_dominator_multiplier,
      'point_leader_multiplier',v_point_leader_multiplier,
      'point_leader_turns',v_turn_leads);$finish_retry_replacement$;
  if strpos(v_definition, v_old) = 0 then raise exception 'finish_match retry receipt changed; refusing migration'; end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := E'  if coalesce(v_scores[1],0)>=30 then\n    v_xp:=v_xp*2;\n    v_score_multiplier:=2;\n  end if;';
  v_new := '  v_xp:=v_xp*v_score_multiplier;';
  if strpos(v_definition, v_old) = 0 then raise exception 'finish_match XP multiplier changed; refusing migration'; end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := $finish_json$'score_bonus_multiplier',v_score_multiplier);$finish_json$;
  v_new := E'     ''score_bonus_multiplier'',v_score_multiplier,\n     ''match_bonus_multiplier'',v_score_multiplier,\n     ''dominator_multiplier'',v_dominator_multiplier,\n     ''point_leader_multiplier'',v_point_leader_multiplier,\n     ''point_leader_turns'',v_turn_leads);';
  if strpos(v_definition, v_old) = 0 then raise exception 'finish_match success receipt changed; refusing migration'; end if;
  v_definition := replace(v_definition, v_old, v_new);
  execute v_definition;

  -- Online rewards use the authoritative per-turn reveal records for each seat.
  v_definition := pg_get_functiondef('public.bf_reward(uuid)'::regprocedure);
  v_old := '  added integer;';
  v_new := v_old || E'\n  v_turn_leads integer := 0;\n  v_dominator_multiplier integer := 1;\n  v_point_leader_multiplier integer := 1;\n  v_multiplier integer := 1;';
  if strpos(v_definition, v_old) = 0 then raise exception 'bf_reward declaration changed; refusing migration'; end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := '    if coalesce(m.scores[s.seat+1],0)>=30 then v_xp:=v_xp*2; end if;';
  v_new := $online_reward$
    select count(*)::integer into v_turn_leads
      from public.bf_turns t
      where t.match_id=m.id
        and jsonb_typeof(t.reveal->'points')='array'
        and (t.reveal->'points'->>s.seat) is not null
        and not exists (
          select 1 from jsonb_array_elements(t.reveal->'points') with ordinality as other(point,ordinality)
          where other.ordinality<>s.seat+1
            and (other.point#>>'{}')::integer >= (t.reveal->'points'->>s.seat)::integer
        );
    v_dominator_multiplier:=case when coalesce(m.scores[s.seat+1],0)>=30 then 2 else 1 end;
    v_point_leader_multiplier:=case when v_turn_leads>=4 then 2 else 1 end;
    v_multiplier:=v_dominator_multiplier*v_point_leader_multiplier;
    v_xp:=v_xp*v_multiplier;
$online_reward$;
  if strpos(v_definition, v_old) = 0 then raise exception 'bf_reward XP multiplier changed; refusing migration'; end if;
  v_definition := replace(v_definition, v_old, v_new);
  execute v_definition;

  -- Match-coin receipts apply the same independent multipliers to solo and online games.
  v_definition := pg_get_functiondef('public.bf_match_coin_reward()'::regprocedure);
  v_old := '  score_multiplier integer:=1;';
  v_new := v_old || E'\n  turn_leads integer:=0;\n  seat_index integer;\n  dominator_multiplier integer:=1;\n  point_leader_multiplier integer:=1;';
  if strpos(v_definition, v_old) = 0 then raise exception 'bf_match_coin_reward declaration changed; refusing migration'; end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := '    score:=coalesce(new.scores[1],0);';
  v_new := $solo_coin_turns$
    score:=coalesce(new.scores[1],0);
    select count(*)::integer into turn_leads
      from jsonb_array_elements(coalesce(new.turn_log,'[]'::jsonb)) as log_row(entry)
      where jsonb_typeof(log_row.entry->'points')='array'
        and (log_row.entry->'points'->>0) is not null
        and not exists (
          select 1 from jsonb_array_elements(log_row.entry->'points') with ordinality as other(point,ordinality)
          where other.ordinality>1
            and (other.point#>>'{}')::integer >= (log_row.entry->'points'->>0)::integer
        );
$solo_coin_turns$;
  if strpos(v_definition, v_old) = 0 then raise exception 'solo coin receipt score block changed; refusing migration'; end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := $online_coin_query$
    select r.mode,r.id,m.scores[seat.seat+1]
      into mode,room,score
      from public.bf_matches m
      join public.bf_rooms r on r.id=m.room_id
      join public.bf_seats seat on seat.room_id=r.id and seat.user_id=uid and not seat.is_bot
      where m.id=mid;
$online_coin_query$;
  v_new := $online_coin_query_replacement$
    select r.mode,r.id,m.scores[seat.seat+1],seat.seat
      into mode,room,score,seat_index
      from public.bf_matches m
      join public.bf_rooms r on r.id=m.room_id
      join public.bf_seats seat on seat.room_id=r.id and seat.user_id=uid and not seat.is_bot
      where m.id=mid;
    select count(*)::integer into turn_leads
      from public.bf_turns t
      where t.match_id=mid
        and jsonb_typeof(t.reveal->'points')='array'
        and (t.reveal->'points'->>seat_index) is not null
        and not exists (
          select 1 from jsonb_array_elements(t.reveal->'points') with ordinality as other(point,ordinality)
          where other.ordinality<>seat_index+1
            and (other.point#>>'{}')::integer >= (t.reveal->'points'->>seat_index)::integer
        );
$online_coin_query_replacement$;
  if strpos(v_definition, v_old) = 0 then raise exception 'online coin receipt query changed; refusing migration'; end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := 'score_multiplier:=case when coalesce(score,0)>=30 then 2 else 1 end;';
  v_new := E'   dominator_multiplier:=case when coalesce(score,0)>=30 then 2 else 1 end;\n   point_leader_multiplier:=case when turn_leads>=4 then 2 else 1 end;\n   score_multiplier:=dominator_multiplier*point_leader_multiplier;';
  if strpos(v_definition, v_old) = 0 then raise exception 'coin reward multiplier changed; refusing migration'; end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := $coin_json$'match_score',score,'score_bonus_multiplier',score_multiplier$coin_json$;
  v_new := E'       ''match_score'',score,''score_bonus_multiplier'',score_multiplier,\n       ''match_bonus_multiplier'',score_multiplier,''dominator_multiplier'',dominator_multiplier,\n       ''point_leader_multiplier'',point_leader_multiplier,''point_leader_turns'',turn_leads';
  if strpos(v_definition, v_old) = 0 then raise exception 'coin reward receipt changed; refusing migration'; end if;
  v_definition := replace(v_definition, v_old, v_new);
  execute v_definition;
end
$migration$;

select pg_notify('pgrst','reload schema');
commit;
