begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.bf_complex_roguelite_runs
set phoenix_retry_pending=false,
    updated_at=clock_timestamp()
where phoenix_retry_pending;

notify pgrst,'reload schema';
commit;
