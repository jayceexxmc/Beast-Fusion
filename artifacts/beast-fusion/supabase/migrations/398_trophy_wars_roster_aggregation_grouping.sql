begin;

do $migration$
declare
  definition text:=pg_get_functiondef('public.bf_trophy_wars_create(uuid,jsonb)'::regprocedure);
  old_query text:=$old$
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
$old$;
  new_query text:=$new$
  for req in
    select roster_item.trophy_id,
      case when roster_item.bot_partner then null::uuid else roster_item.owner_user_id end as owner_user_id,
      bool_or(roster_item.bot_partner) as bot_partner,
      count(*) filter(where roster_item.form in ('standard','gold')) as standard_needed,
      count(*) filter(where roster_item.form='invaluable') as invaluable_needed,
      count(*) filter(where roster_item.form='monochrome') as monochrome_needed,
      count(*) filter(where roster_item.form='gold') as gold_needed
    from (
      select input.item->>'trophy_id' as trophy_id,
        coalesce(input.item->>'bot_partner','false')='true' as bot_partner,
        coalesce(nullif(input.item->>'owner_user_id','')::uuid,uid) as owner_user_id,
        input.item->>'form' as form
      from jsonb_array_elements(p_roster) as input(item)
    ) as roster_item
    group by roster_item.trophy_id,
      case when roster_item.bot_partner then null::uuid else roster_item.owner_user_id end
  loop
$new$;
begin
  if position(new_query in definition)=0 then
    if position(old_query in definition)=0 then
      raise exception 'Could not find the current Trophy Wars roster grouping to update';
    end if;
    definition:=replace(definition,old_query,new_query);
    execute definition;
  end if;
end
$migration$;

notify pgrst,'reload schema';
commit;
