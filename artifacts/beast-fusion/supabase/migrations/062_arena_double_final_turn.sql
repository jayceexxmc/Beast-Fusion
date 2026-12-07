begin;

-- Turn comes from the locked match, never from browser-controlled challenge data.
create or replace function public.bf_score_turn(p_cards jsonb,p_challenge jsonb,p_turn integer)
returns integer[] language plpgsql immutable set search_path=public,pg_temp as $$
begin
 if p_turn is null or p_turn not between 1 and 6 then raise exception 'Invalid scoring turn';end if;
 return (select array_agg(points*case when p_turn=6 then 2 else 1 end order by ord)
  from unnest(public.bf_score(p_cards,p_challenge)) with ordinality x(points,ord));
end $$;
revoke all on function public.bf_score_turn(jsonb,jsonb,integer) from public,anon,authenticated;

do $$
declare body text;old text;replacement text;
begin
 body:=pg_get_functiondef('public.play_match_turn(uuid,uuid,jsonb)'::regprocedure);
 if strpos(body,'bf_score_turn')=0 then
  old:='points:=public.bf_score(played,challenge);';
  if strpos(body,old)=0 then raise exception 'Unexpected solo turn scoring definition';end if;
  body:=replace(body,old,'points:=public.bf_score_turn(played,challenge,turn_no);');
  old:='result:=jsonb_build_object(''turn'',turn_no,';
  replacement:='result:=jsonb_build_object(''turn'',turn_no,''point_multiplier'',case when turn_no=6 then 2 else 1 end,';
  if strpos(body,old)=0 then raise exception 'Unexpected solo turn result definition';end if;
  execute replace(body,old,replacement);
 end if;
 body:=pg_get_functiondef('public.bf_resolve(uuid)'::regprocedure);
 if strpos(body,'bf_score_turn')=0 then
  old:='points:=public.bf_score(cards,r.schedule->(m.turn-1));';
  if strpos(body,old)=0 then raise exception 'Unexpected online turn scoring definition';end if;
  body:=replace(body,old,'points:=public.bf_score_turn(cards,r.schedule->(m.turn-1),m.turn);');
  old:='result:=jsonb_build_object(''turn'',m.turn,';
  replacement:='result:=jsonb_build_object(''turn'',m.turn,''point_multiplier'',case when m.turn=6 then 2 else 1 end,';
  if strpos(body,old)=0 then raise exception 'Unexpected online turn reveal definition';end if;
  execute replace(body,old,replacement);
 end if;
end $$;
notify pgrst,'reload schema';
commit;
