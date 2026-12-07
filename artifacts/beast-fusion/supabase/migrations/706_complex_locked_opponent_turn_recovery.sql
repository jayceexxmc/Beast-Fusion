begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

-- Keep the live RPC contracts, grants, and optimistic locking unchanged.
-- Echolocation makes its owner wait for an opponent, not reject an opponent
-- who already locked (for example Battlefield Compass on a bot's final turn).
do $migration$
declare
  v_signature text;
  v_original text;
  v_updated text;
  v_old text := $old$      if p_user is distinct from v_echolocation_second_player then
        raise exception 'Your opponent has already locked this turn.';
      end if;
      if v_match.turn_deadline_at is null
        or v_match.turn_deadline_at<=clock_timestamp() then
        raise exception 'The turn timer has expired. Refresh the match.';
      end if;$old$;
  v_new text := $new$      -- A locked opponent is not a reason to reject an unlocked player.
      -- The player's own locked-plan guard below remains authoritative.
      if not v_match.guest_is_bot and (
        v_match.turn_deadline_at is null
        or v_match.turn_deadline_at<=clock_timestamp()
      ) then
        raise exception 'The turn timer has expired. Refresh the match.';
      end if;$new$;
begin
  foreach v_signature in array array[
    'public.bf_complex_match_save_draft(uuid,uuid,jsonb)',
    'public.bf_complex_match_submit(uuid,uuid,integer,jsonb)'
  ] loop
    v_original := pg_get_functiondef(v_signature::regprocedure);
    if position(v_old in v_original)>0 then
      v_updated := replace(v_original,v_old,v_new);
      execute v_updated;
    elsif position(v_new in v_original)=0 then
      raise exception 'Unexpected turn-lock definition for %; inspect before applying.',v_signature;
    end if;
  end loop;
end;
$migration$;

commit;
