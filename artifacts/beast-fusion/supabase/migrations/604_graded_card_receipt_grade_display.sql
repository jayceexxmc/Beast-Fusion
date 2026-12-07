begin;
set local lock_timeout = '5s';

-- A saved crate receipt can be rebuilt independently from the card-grant
-- transaction. Read back the canonical grade-bearing opening row so animated
-- reveal clients and later summary views show the same permanent score.
do $patch_receipt_grade$
declare
  definition text;
  anchor text;
begin
  definition := pg_get_functiondef(
    'public.bf_open_crate_inventory_item(uuid,text,boolean)'::regprocedure
  );
  if position('graded_card_pack_receipt_cards' in definition) > 0 then return; end if;
  if position('  result jsonb;' in definition) = 0 then
    raise exception 'Unexpected Graded Card opener declaration';
  end if;
  definition := replace(
    definition,
    '  result jsonb;',
    '  result jsonb;' || chr(10) ||
    '  result_cards jsonb;' || chr(10) ||
    '  opening_id uuid;'
  );
  anchor := '  perform set_config(''bf.graded_card_pack_grade'', previous_grade_setting, true);';
  if position(anchor in definition) = 0 then
    raise exception 'Unexpected Graded Card opener response point';
  end if;
  definition := replace(
    definition,
    anchor,
    '  if not existing_receipt and result->''opening''->>''id'' is not null then' || chr(10) ||
    '    opening_id := (result->''opening''->>''id'')::uuid;' || chr(10) ||
    '    select cards into result_cards from public.bf_crate_openings where id=opening_id and user_id=uid;' || chr(10) ||
    '    if found then' || chr(10) ||
    '      result := jsonb_set(result, ''{opening,cards}'', result_cards, true);' || chr(10) ||
    '      if jsonb_typeof(result->''openings'')=''array'' and jsonb_array_length(result->''openings'')>0 then' || chr(10) ||
    '        result := jsonb_set(result, ''{openings,0,cards}'', result_cards, true);' || chr(10) ||
    '      end if;' || chr(10) ||
    '    end if;' || chr(10) ||
    '  end if;' || chr(10) || anchor
  );
  execute definition;
end
$patch_receipt_grade$;

notify pgrst, 'reload schema';
commit;
