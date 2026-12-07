begin;

-- Older servers still call the original RPC. Keep it safe with three active mode puzzles.
create or replace function public.bf_beastdoku_start(
  p_user uuid,
  p_request uuid,
  p_difficulty text,
  p_givens integer[],
  p_solution integer[],
  p_replace uuid default null
) returns jsonb
language sql security definer set search_path=public,pg_temp as $$
  select public.bf_beastdoku_start_for_difficulty(
    p_user,p_request,p_difficulty,p_givens,p_solution,p_replace
  )
$$;

comment on function public.bf_beastdoku_start(uuid,uuid,text,integer[],integer[],uuid) is
  'Legacy entry point; delegates to the per-difficulty safe Beastdoku start routine.';
notify pgrst,'reload schema';
commit;
