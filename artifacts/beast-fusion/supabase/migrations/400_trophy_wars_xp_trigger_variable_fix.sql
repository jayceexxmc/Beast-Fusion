begin;

do $migration$
declare
  definition text:=pg_get_functiondef('public.bf_trophy_wars_award_piece_xp()'::regprocedure);
begin
  if position('  trophy_id uuid;' in definition)>0 then
    definition:=replace(definition,'  trophy_id uuid;','  piece_trophy_id uuid;');
    definition:=replace(definition,'    trophy_id:=nullif(piece->>''trophy_id'','''')::uuid;','    piece_trophy_id:=nullif(piece->>''trophy_id'','''')::uuid;');
    definition:=replace(definition,'    if trophy_id is null then continue; end if;','    if piece_trophy_id is null then continue; end if;');
    definition:=replace(definition,'      values(owner_id,trophy_id,0,earned)','      values(owner_id,piece_trophy_id,0,earned)');
    if position('  trophy_id uuid;' in definition)>0
      or position('values(owner_id,trophy_id,0,earned)' in definition)>0 then
      raise exception 'Could not disambiguate the Trophy Wars XP trigger trophy id';
    end if;
    execute definition;
  end if;
end
$migration$;

commit;
