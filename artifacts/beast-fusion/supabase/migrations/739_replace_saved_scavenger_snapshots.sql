begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

create or replace function pg_temp.bf_replace_scavenger_ability(p_value jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  result jsonb;
begin
  if jsonb_typeof(p_value) = 'object' then
    select coalesce(jsonb_object_agg(entry.key, pg_temp.bf_replace_scavenger_ability(entry.value)), '{}'::jsonb)
    into result
    from jsonb_each(p_value) as entry;
    return result;
  elsif jsonb_typeof(p_value) = 'array' then
    select coalesce(jsonb_agg(pg_temp.bf_replace_scavenger_ability(entry.value)), '[]'::jsonb)
    into result
    from jsonb_array_elements(p_value) as entry(value);
    return result;
  elsif p_value = '"scavenger"'::jsonb then
    return '"scavenge"'::jsonb;
  end if;
  return p_value;
end;
$$;

update public.bf_complex_matches
set state=pg_temp.bf_replace_scavenger_ability(state)
where state::text like '%"scavenger"%';

update public.bf_complex_roguelite_battles
set opponent_deck=pg_temp.bf_replace_scavenger_ability(opponent_deck)
where opponent_deck::text like '%"scavenger"%';

update public.bf_complex_roguelite_requests
set response=pg_temp.bf_replace_scavenger_ability(response)
where response::text like '%"scavenger"%';

do $$
begin
  if exists (select 1 from public.bf_complex_matches where state::text like '%"scavenger"%')
    or exists (select 1 from public.bf_complex_roguelite_battles where opponent_deck::text like '%"scavenger"%')
    or exists (select 1 from public.bf_complex_roguelite_requests where response::text like '%"scavenger"%') then
    raise exception 'Saved Scavenger ability snapshots remain after migration';
  end if;
end;
$$;

commit;
