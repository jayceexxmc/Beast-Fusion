begin;
set local lock_timeout = '5s';

-- Care actions lock the profile before companion/activity rows. Do not lock
-- the activity queue while selecting work or the worker could deadlock with
-- a claim that holds the profile and invalidates its preload queue.
do $patch$
declare
  body text := pg_get_functiondef('public.bf_preload_recent_care_level_rewards(integer)'::regprocedure);
begin
  if position('for update of activity skip locked;' in body) > 0 then
    body := regexp_replace(body, E'\n[[:space:]]*for update of activity skip locked;', ';', 'g');
    if position('for update of activity skip locked;' in body) > 0 then
      raise exception 'Could not safely remove the preload queue row lock';
    end if;
    execute body;
  end if;
end
$patch$;

notify pgrst, 'reload schema';
commit;
