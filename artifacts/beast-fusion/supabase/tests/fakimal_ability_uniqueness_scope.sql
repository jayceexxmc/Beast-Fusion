begin;

do $test$
declare
  v_index_definition text;
  v_function_definition text;
begin
  select indexdef into v_index_definition
  from pg_indexes
  where schemaname = 'public'
    and tablename = 'bf_fakimal_catalog'
    and indexname = 'bf_fakimal_catalog_unique_complex_ability';

  if v_index_definition is null
    or position('WHERE (rarity = ''one_of_one''::text)' in v_index_definition) = 0 then
    raise exception 'Fakimal ability uniqueness must apply only to 1/1 catalog entries';
  end if;

  v_function_definition := pg_get_functiondef('public.bf_admin_fakimal_catalog(text,jsonb)'::regprocedure);
  if position('f.rarity = ''one_of_one''' in v_function_definition) = 0
    or position('v_rarity = ''one_of_one'' and exists' in v_function_definition) = 0 then
    raise exception 'The Fakimal catalog RPC must allow repeated abilities outside 1/1 entries';
  end if;
end
$test$;

rollback;
