begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

alter table public.bf_fakimal_rogue_progress
  drop constraint if exists bf_fakimal_rogue_progress_rp_toward_pack_check;

-- Existing progress already represents the remainder toward a 1,000-RP pack.
-- Convert a remainder of at least 500 into one newly earned pack without
-- restoring any packs that were already claimed.
update public.bf_fakimal_rogue_progress
set packs_ready=packs_ready+(rp_toward_pack/500),
    rp_toward_pack=rp_toward_pack%500,
    updated_at=clock_timestamp()
where rp_toward_pack>=500;

alter table public.bf_fakimal_rogue_progress
  add constraint bf_fakimal_rogue_progress_rp_toward_pack_check
  check (rp_toward_pack between 0 and 499);

do $patch_rogue_rp_progress$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_fakimal_record_rogue_rp(uuid,text,integer)'::regprocedure);
  v_old:=$old$rp_toward_pack=(v_total%1000)::integer,
    packs_ready=packs_ready+(v_total/1000),$old$;
  v_new:=$new$rp_toward_pack=(v_total%500)::integer,
    packs_ready=packs_ready+(v_total/500),$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely lower the Rogue Run Fakimal pack threshold.'; end if;
  execute replace(v_definition,v_old,v_new);
end
$patch_rogue_rp_progress$;

do $patch_rogue_pack_claim$
declare
  v_definition text;
  v_old text:='Earn 1,000 Rogue Points across Rogue Runs to unlock a Fakimal pack.';
  v_new text:='Earn 500 Rogue Points across Rogue Runs to unlock a Fakimal pack.';
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_buy_fakimal_pack(uuid,text)'::regprocedure);
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely update the Rogue Run Fakimal pack claim requirement.'; end if;
  execute replace(v_definition,v_old,v_new);
end
$patch_rogue_pack_claim$;

notify pgrst,'reload schema';
commit;
