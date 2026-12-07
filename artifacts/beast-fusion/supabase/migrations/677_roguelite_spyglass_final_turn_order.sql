begin;

create or replace function public.bf_complex_match_bot_submit(
  p_match uuid,
  p_version integer,
  p_plan jsonb
)
returns boolean
language plpgsql
security definer
set search_path=public,pg_temp
as $$
begin
  if jsonb_typeof(p_plan) is distinct from 'array' then
    raise exception 'The bot turn plan is invalid.';
  end if;
  if jsonb_array_length(p_plan)>16 then
    raise exception 'The bot turn plan is invalid.';
  end if;

  update public.bf_complex_matches
  set guest_plan=p_plan,
      status=case when host_plan is null then 'planning' else 'resolving' end,
      turn_deadline_at=case when host_plan is null then turn_deadline_at else null end,
      version=version+1,
      updated_at=clock_timestamp()
  where id=p_match
    and guest_is_bot
    and status='planning'
    and version=p_version
    and guest_plan is null
    and (
      host_plan is not null
      or (
        state->>'turn'=state->>'turnLimit'
        and coalesce(state#>'{roguelite,playerRelics}','[]'::jsonb)
          @> '[{"id":"battlefield_compass"}]'::jsonb
      )
    );
  return found;
end;
$$;

commit;
