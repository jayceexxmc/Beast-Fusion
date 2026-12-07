begin;

do $migration$
declare
  definition text:=pg_get_functiondef('public.bf_trophy_wars_coop_lobby_start(uuid)'::regprocedure);
begin
  if position('match_id=match_id' in definition)>0 then
    definition:=replace(definition,'  match_id uuid;','  created_match_id uuid;');
    definition:=replace(definition,'  match_id:=(create_result->>''id'')::uuid;','  created_match_id:=(create_result->>''id'')::uuid;');
    definition:=replace(definition,'where id=match_id for update;','where id=created_match_id for update;');
    definition:=replace(definition,'where id=match_id;','where id=created_match_id;');
    definition:=replace(definition,
      'status=''started'',match_id=match_id,updated_at=clock_timestamp()',
      'status=''started'',match_id=created_match_id,updated_at=clock_timestamp()');
    if position('match_id=match_id' in definition)>0 then
      raise exception 'Could not disambiguate the Trophy Wars co-op match id';
    end if;
    execute definition;
  end if;
end
$migration$;

notify pgrst,'reload schema';
commit;
