\set ON_ERROR_STOP on
do $test$
declare
  v_definition text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  v_definition:=pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure);
  if strpos(v_definition,$needle$then 'shared:'||sd.image_path$needle$)=0 then
    raise exception 'Roguelite victory card rewards must use the shared catalog-art path.';
  end if;
  if strpos(v_definition,'public.bf_roguelite_card_has_art(a.id)')=0 then
    raise exception 'Roguelite victory card rewards must continue filtering out cards without published art.';
  end if;
end
$test$;
