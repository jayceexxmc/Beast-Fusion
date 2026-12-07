begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $migration$
declare
  definition text;
  old_clause text;
  new_clause text;
  occurrences integer;
begin
  definition := pg_get_functiondef('public.bf_daily_spinner_claim(uuid)'::regprocedure);
  if position('spinner_card_was_owned' in definition) = 0 then
    definition := replace(
      definition,
      ' card_json jsonb;',
      ' card_json jsonb;' || chr(10) || ' spinner_card_was_owned boolean:=false;'
    );
    if position('spinner_card_was_owned' in definition) = 0 then
      raise exception 'Could not declare the Daily Spinner ownership snapshot';
    end if;

    old_clause := 'select * into owned from public.cards c';
    new_clause := $new$select exists(
      select 1 from public.cards existing_copy
      where existing_copy.owner_id=uid
        and existing_copy.source_catalog_id=animal.id
        and existing_copy.rarity=selected_rarity
        and existing_copy.copies>0
    ) into spinner_card_was_owned;
    $new$ || old_clause;
    occurrences := (length(definition) - length(replace(definition, old_clause, ''))) / length(old_clause);
    if occurrences <> 1 then
      raise exception 'Unexpected Daily Spinner ownership lookup: expected one card lookup, found %', occurrences;
    end if;
    definition := replace(definition, old_clause, new_clause);

    old_clause := $old$reward:=jsonb_build_object('kind','card','category',category,'rarity',selected_rarity,'card',card_json);$old$;
    new_clause := $new$reward:=jsonb_build_object(
      'kind','card',
      'category',category,
      'rarity',selected_rarity,
      'card',card_json,
      'is_new',not spinner_card_was_owned);$new$;
    occurrences := (length(definition) - length(replace(definition, old_clause, ''))) / length(old_clause);
    if occurrences <> 1 then
      raise exception 'Unexpected Daily Spinner card-reward definition: expected one card-reward clause, found %', occurrences;
    end if;
    execute replace(definition, old_clause, new_clause);
  end if;

  definition := pg_get_functiondef('public.bf_paid_spinner_award_card(uuid,text)'::regprocedure);
  if position('spinner_card_was_owned' in definition) = 0 then
    definition := replace(
      definition,
      'card_json jsonb;',
      'card_json jsonb; spinner_card_was_owned boolean:=false;'
    );
    if position('spinner_card_was_owned' in definition) = 0 then
      raise exception 'Could not declare the paid Daily Spinner ownership snapshot';
    end if;

    old_clause := 'select * into owned from public.cards c';
    new_clause := $new$select exists(
     select 1 from public.cards existing_copy
     where existing_copy.owner_id=p_user
       and existing_copy.source_catalog_id=animal.id
       and existing_copy.rarity=selected_rarity
       and existing_copy.copies>0
    ) into spinner_card_was_owned;
    $new$ || old_clause;
    occurrences := (length(definition) - length(replace(definition, old_clause, ''))) / length(old_clause);
    if occurrences <> 1 then
      raise exception 'Unexpected paid Daily Spinner ownership lookup: expected one card lookup, found %', occurrences;
    end if;
    definition := replace(definition, old_clause, new_clause);

    old_clause := $old$return jsonb_build_object('kind','card','category',p_category,'rarity',selected_rarity,'card',card_json);$old$;
    new_clause := $new$return jsonb_build_object(
      'kind','card',
      'category',p_category,
      'rarity',selected_rarity,
      'card',card_json,
      'is_new',not spinner_card_was_owned);$new$;
    occurrences := (length(definition) - length(replace(definition, old_clause, ''))) / length(old_clause);
    if occurrences <> 1 then
      raise exception 'Unexpected paid Daily Spinner card-reward definition: expected one card-reward clause, found %', occurrences;
    end if;
    execute replace(definition, old_clause, new_clause);
  end if;
end
$migration$;

notify pgrst, 'reload schema';
commit;
