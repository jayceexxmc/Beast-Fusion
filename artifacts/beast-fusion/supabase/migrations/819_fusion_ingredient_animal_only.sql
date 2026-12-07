begin;

do $migration$
declare
  v_definition text;
  v_original text;
  v_anchor text;
  v_replacement text;
begin
  v_definition := pg_get_functiondef(
    'public.bf_fusion_create(text,text,text,integer,uuid[],text,boolean)'::regprocedure
  );
  v_original := v_definition;
  v_anchor := 'category in(''Animal'',''Fusion'')';
  if position(v_anchor in v_definition) = 0 then
    raise exception 'Could not find the ingredient category check in bf_fusion_create';
  end if;
  v_definition := replace(v_definition, v_anchor, 'category=''Animal''');
  v_definition := replace(
    v_definition,
    'Every ingredient must be an Animal or Fusion you own',
    'Every ingredient must be an Animal you own'
  );
  if v_definition = v_original
    or position('category=''Animal''' in v_definition) = 0
    or position('Every ingredient must be an Animal you own' in v_definition) = 0 then
    raise exception 'The Animal-only ingredient guard was not applied to bf_fusion_create';
  end if;
  execute v_definition;

  v_definition := pg_get_functiondef(
    'public.bf_fusion_create_once_complex(uuid,text,text,text,integer,uuid[],text,boolean,text,boolean,text)'::regprocedure
  );
  v_original := v_definition;
  v_anchor := '  select * into options_row';
  if position(v_anchor in v_definition) = 0 then
    raise exception 'Could not find the pre-charge validation point in bf_fusion_create_once_complex';
  end if;

  v_replacement :=
    '  if p_parent_cards is null'
    || ' or cardinality(p_parent_cards) not between 2 and 3'
    || ' or cardinality(p_parent_cards) <> ('
    || 'select count(distinct selected.id) from unnest(p_parent_cards) selected(id))'
    || ' or (select count(*) from public.cards c'
    || ' where c.id=any(p_parent_cards) and c.owner_id=uid and c.category=''Animal'''
    || ' and c.copies-(select count(*)::integer from public.bf_card_grades grade_copy'
    || ' where grade_copy.card_id=c.id and grade_copy.owner_id=uid)>=2)'
    || ' <> cardinality(p_parent_cards) then'
    || chr(10)
    || '    raise exception ''Each saved Fusion ingredient must be an owned Animal with at least two ungraded copies'';'
    || chr(10)
    || '  end if;'
    || chr(10)
    || v_anchor;
  v_definition := replace(v_definition, v_anchor, v_replacement);
  if v_definition = v_original
    or position('Each saved Fusion ingredient must be an owned Animal' in v_definition) = 0 then
    raise exception 'The Animal-only retry guard was not applied to bf_fusion_create_once_complex';
  end if;
  execute v_definition;
end
$migration$;

commit;
