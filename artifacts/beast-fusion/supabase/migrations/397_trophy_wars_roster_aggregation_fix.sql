begin;

do $migration$
declare
  definition text:=pg_get_functiondef('public.bf_trophy_wars_create(uuid,jsonb)'::regprocedure);
  old_query text:=$old$
  for req in
    select x->>'trophy_id' as trophy_id,
      case when bool_or(coalesce(x->>'bot_partner','false')='true') then null::uuid
        else coalesce(nullif(x->>'owner_user_id','')::uuid,uid) end as owner_user_id,
      bool_or(coalesce(x->>'bot_partner','false')='true') as bot_partner,
      count(*) filter(where x->>'form' in ('standard','gold')) as standard_needed,
      count(*) filter(where x->>'form'='invaluable') as invaluable_needed,
      count(*) filter(where x->>'form'='monochrome') as monochrome_needed,
      count(*) filter(where x->>'form'='gold') as gold_needed
    from jsonb_array_elements(p_roster) x
    group by x->>'trophy_id',
      case when coalesce(x->>'bot_partner','false')='true' then null::uuid
        else coalesce(nullif(x->>'owner_user_id','')::uuid,uid) end
  loop
$old$;
  new_query text:=$new$
  for req in
    select roster.item->>'trophy_id' as trophy_id,
      case when bool_or(coalesce(roster.item->>'bot_partner','false')='true') then null::uuid
        else coalesce(nullif(roster.item->>'owner_user_id','')::uuid,uid) end as owner_user_id,
      bool_or(coalesce(roster.item->>'bot_partner','false')='true') as bot_partner,
      count(*) filter(where roster.item->>'form' in ('standard','gold')) as standard_needed,
      count(*) filter(where roster.item->>'form'='invaluable') as invaluable_needed,
      count(*) filter(where roster.item->>'form'='monochrome') as monochrome_needed,
      count(*) filter(where roster.item->>'form'='gold') as gold_needed
    from jsonb_array_elements(p_roster) as roster(item)
    group by roster.item->>'trophy_id',
      case when coalesce(roster.item->>'bot_partner','false')='true' then null::uuid
        else coalesce(nullif(roster.item->>'owner_user_id','')::uuid,uid) end
  loop
$new$;
begin
  if position(new_query in definition)=0 then
    if position(old_query in definition)=0 then
      raise exception 'Could not find the Trophy Wars roster aggregation to update';
    end if;
    definition:=replace(definition,old_query,new_query);
    execute definition;
  end if;
end
$migration$;

notify pgrst,'reload schema';
commit;
