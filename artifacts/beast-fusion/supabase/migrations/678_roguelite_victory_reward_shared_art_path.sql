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
  v_definition:=pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure);
  v_old:=$old$'shared_image_path',sd.image_path,'image_path',coalesce(v_win_card_row.image_path,sd.image_path)$old$;
  v_new:=$new$'shared_image_path',sd.image_path,'image_path',
          case
            when v_win_card_row.image_path is null or v_win_card_row.image_path=sd.image_path
              then 'shared:'||sd.image_path
            else v_win_card_row.image_path
          end$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);

  if v_count=1 then
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  elsif strpos(v_definition,$needle$then 'shared:'||sd.image_path$needle$)=0
    or strpos(v_definition,'public.bf_roguelite_card_has_art(a.id)')=0 then
    raise exception 'Roguelite victory card artwork logic changed; refusing to patch an unexpected settlement function.';
  end if;
end
$patch$;

commit;
