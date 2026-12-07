\set ON_ERROR_STOP on
begin;

-- Isolate the real RPCs from game data and foreign keys. This fixture can run
-- on the disposable database or transactionally against the connected schema.
create schema complex_turn_lock_test;
create table complex_turn_lock_test.bf_complex_matches
  (like public.bf_complex_matches including defaults including constraints);
do $copy$
declare v_signature text; v_definition text;
begin
  foreach v_signature in array array[
    'public.bf_complex_match_echolocation_second_player(jsonb)',
    'public.bf_complex_match_save_draft(uuid,uuid,jsonb)',
    'public.bf_complex_match_submit(uuid,uuid,integer,jsonb)'
  ] loop
    v_definition := pg_get_functiondef(v_signature::regprocedure);
    v_definition := replace(v_definition,'public.','complex_turn_lock_test.');
    v_definition := replace(v_definition,'SET search_path TO ''public''','SET search_path TO ''complex_turn_lock_test''');
    execute v_definition;
  end loop;
end;
$copy$;

do $test$
declare
  v_host uuid := '70600000-0000-0000-0000-000000000001';
  v_guest uuid := '00000000-0000-4000-8000-000000000001';
  v_match uuid;
  v_state jsonb;
  v_result jsonb;
  v_row complex_turn_lock_test.bf_complex_matches;
  v_blocked boolean;
  v_owner uuid;
  v_bot boolean;
  v_deadline timestamptz;
  v_index integer := 0;
begin
  -- Both Echolocation owners, both timed-human and untimed-bot matches, and
  -- null/expired bot deadlines. This includes the final-turn Compass conflict.
  foreach v_owner in array array[v_guest,v_host] loop
    foreach v_bot in array array[true,false] loop
      for v_index in 1..2 loop
        v_deadline := case when not v_bot then clock_timestamp()+interval '60 seconds'
          when v_index=1 then null else clock_timestamp()-interval '1 day' end;
        v_state := jsonb_build_object('turn',6,'turnLimit',6,'firstRevealPlayerId',v_host,
          'lanes','[{"id":"left","factor":"free_eden"}]'::jsonb,
          'roguelite',jsonb_build_object('playerUserId',v_host,'playerRelics','[{"id":"battlefield_compass"}]'::jsonb),
          'board',jsonb_build_array(jsonb_build_object('ownerId',v_owner,'lane','left',
            'abilityId','echolocation','echolocationAvailableTurn',6,'revealed',true,
            'abilityActive',true,'destroyed',false,'staged',false)));
        insert into complex_turn_lock_test.bf_complex_matches(
          room_code,host_user_id,guest_user_id,host_deck_id,status,state,version,
          guest_is_bot,host_plan,guest_plan,turn_deadline_at
        ) values(
          gen_random_uuid()::text,v_host,v_guest,gen_random_uuid(),'planning',v_state,7,
          v_bot,null,'[]'::jsonb,v_deadline
        ) returning id into v_match;
        assert complex_turn_lock_test.bf_complex_match_save_draft(v_host,v_match,'[]'::jsonb);
        v_result := complex_turn_lock_test.bf_complex_match_submit(v_host,v_match,7,'[]'::jsonb);
        select * into v_row from complex_turn_lock_test.bf_complex_matches where id=v_match;
        assert v_row.status='resolving' and v_row.host_plan='[]'::jsonb and v_row.guest_plan='[]'::jsonb;
        assert v_row.version=8 and v_row.turn_deadline_at is null;
      end loop;
    end loop;
  end loop;

  -- The scout must still wait while the other player has NOT locked.
  update complex_turn_lock_test.bf_complex_matches set status='planning',version=7,
    host_plan=null,guest_plan=null,guest_is_bot=true,turn_deadline_at=null,
    state=jsonb_set(v_state,'{board,0,ownerId}',to_jsonb(v_host::text))
  where id=v_match;
  v_blocked:=false;
  begin
    perform complex_turn_lock_test.bf_complex_match_save_draft(v_host,v_match,'[]'::jsonb);
  exception when raise_exception then v_blocked:=sqlerrm like 'Wait for your opponent%';
  end;
  assert v_blocked,'Echolocation must not allow scouting before the opponent locks.';
  v_blocked:=false;
  begin
    perform complex_turn_lock_test.bf_complex_match_submit(v_host,v_match,7,'[]'::jsonb);
  exception when raise_exception then v_blocked:=sqlerrm like 'Wait for your opponent%';
  end;
  assert v_blocked,'Submit must retain Echolocation waiting.';

  -- Locked plans still cannot be edited; human deadlines and versions remain enforced.
  update complex_turn_lock_test.bf_complex_matches set host_plan='[]',guest_plan=null
    where id=v_match;
  v_blocked:=false;
  begin
    perform complex_turn_lock_test.bf_complex_match_save_draft(v_host,v_match,'[]');
  exception when raise_exception then v_blocked:=sqlerrm='Your plan is already locked.';
  end;
  assert v_blocked,'Locked plans must remain immutable.';
  update complex_turn_lock_test.bf_complex_matches set host_plan=null,guest_plan='[]',
    guest_is_bot=false,turn_deadline_at=clock_timestamp()-interval '1 minute'
    where id=v_match;
  v_blocked:=false;
  begin
    perform complex_turn_lock_test.bf_complex_match_submit(v_host,v_match,7,'[]');
  exception when raise_exception then v_blocked:=sqlerrm like 'The turn timer has expired%';
  end;
  assert v_blocked,'Human matches must still enforce the turn timer.';
  v_blocked:=false;
  begin
    perform complex_turn_lock_test.bf_complex_match_submit(v_host,v_match,6,'[]');
  exception when raise_exception then v_blocked:=sqlerrm like 'The match changed%';
  end;
  assert v_blocked,'Stale versions must still be rejected.';
  raise notice 'PASS final-turn recovery for both scout owners, untimed bots, timed humans, and locked-plan protections.';
end;
$test$;
rollback;
