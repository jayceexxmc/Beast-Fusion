begin;
set local lock_timeout='5s';
create or replace function public.bf_care_xp_needed(p_level integer) returns integer
language sql immutable strict parallel safe as $$
  select 200+(greatest(p_level,1)-1)*20;
$$;
revoke all on function public.bf_care_xp_needed(integer) from public,anon,authenticated;
grant execute on function public.bf_care_xp_needed(integer) to authenticated;

-- Patch the current wrapper chain, preserving its rewards, hunger, injuries,
-- inventory checks, manual claims, and existing permissions.
do $migration$
declare
  signature text;definition text;patched text;level_ref text;xp_ref text;
  old_curve text:=$pattern$200\s*\+\s*\(\s*((?:[a-z_]+\.)?level)\s*-\s*1\s*\)\s*\*\s*50$pattern$;
begin
  foreach signature in array array[
    'public.bf_care_action_before_pet_slots(text,jsonb)',
    'public.bf_care_action_pre_activities(text,jsonb)',
    'public.bf_care_state_pre_activities()',
    'public.bf_care_state()',
    'public.bf_care_tick_before_pet_slots()',
    'public.bf_care_tick()',
    'public.bf_care_level_ready_notice_trigger()',
    'public.bf_room_raid_claim_reward(uuid,uuid)'
  ] loop
    definition:=pg_get_functiondef(signature::regprocedure);
    patched:=regexp_replace(definition,old_curve,$replacement$public.bf_care_xp_needed(\1)$replacement$,'g');
    if patched=definition and position('public.bf_care_xp_needed(' in definition)=0 then
      raise exception 'Expected Care Den XP curve missing from %; inspect the current function before migrating',signature;
    end if;
    -- Lowering the requirement must not discard XP already earned above it.
    -- Positive accrual still stops at the manual claim threshold; spar losses
    -- still subtract their usual amount rather than clamping all excess XP.
    foreach level_ref in array array['level','p.level','cp.level'] loop
      xp_ref:=case when position('.' in level_ref)>0 then split_part(level_ref,'.',1)||'.xp' else 'xp' end;
      patched:=replace(patched,
        'least(public.bf_care_xp_needed('||level_ref||'),'||xp_ref||'+',
        'least(greatest('||xp_ref||',public.bf_care_xp_needed('||level_ref||')),'||xp_ref||'+');
    end loop;
    if patched<>definition then execute patched;end if;
  end loop;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and (p.proname like 'bf_care_%' or p.proname='bf_room_raid_claim_reward')
      and p.prosrc~old_curve
  ) then raise exception 'An old Care Den XP curve remains; migration aborted';end if;
end $migration$;
notify pgrst,'reload schema';
commit;
