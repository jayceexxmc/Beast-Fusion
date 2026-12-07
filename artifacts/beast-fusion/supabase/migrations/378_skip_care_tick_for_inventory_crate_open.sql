begin;
set local lock_timeout = '5s';

-- Inventory crate openings already hold the per-user economy lock and only
-- need to award crate rewards. Do not re-enter Care Den's wallet/pet locks or
-- run care progression for every crate in a batch.
do $migration$
declare
  definition text;
  old_clause text := $old$
  -- Keep existing wallet->care lock ordering: card-care's coin helper also locks wallets first.
  perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id=uid for update;
  perform public.bf_care_tick();
$old$;
  new_clause text := $new$
  if coalesce(current_setting('bf.inventory_crate_open',true),'')<>uid::text then
    -- Keep existing wallet->care lock ordering: card-care's coin helper also locks wallets first.
    perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
    insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
    perform 1 from public.bf_wallets where user_id=uid for update;
    perform public.bf_care_tick();
  end if;
$new$;
  occurrences integer;
begin
  definition := pg_get_functiondef('public.bf_economy_action_pre_variants(text,jsonb)'::regprocedure);
  occurrences := (length(definition) - length(replace(definition, old_clause, ''))) / length(old_clause);
  if occurrences <> 1 then
    raise exception 'Could not safely identify the current economy action lock/tick block (matches: %)', occurrences;
  end if;

  definition := replace(definition, old_clause, new_clause);
  execute definition || ';';
end
$migration$;

notify pgrst, 'reload schema';
commit;
