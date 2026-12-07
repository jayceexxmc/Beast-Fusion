begin;

do $migration$
declare
  src text;
  old text;
  new text;
begin
  src := pg_get_functiondef('public.bf_gladiator_advance()'::regprocedure);

  old := $old$update public.bf_gladiator_bets set status='lost',settled_at=now_at,loss_accepted_at=now_at where id=bet_row.id;$old$;
  new := $new$update public.bf_gladiator_bets set status='lost',account_xp=100,settled_at=now_at,loss_accepted_at=now_at where id=bet_row.id;
    update public.profiles set total_xp=total_xp+100 where id=bet_row.user_id;$new$;
  if length(src)-length(replace(src,old,'')) <> length(old) then
    raise exception 'Could not uniquely find the Gladiator Pit loss settlement';
  end if;
  src := replace(src,old,new);

  old := $old$no acceptance is needed. Visit the Gladiator Pit to review the result.$old$;
  new := $new$no acceptance is needed. You received 100 account XP. Visit the Gladiator Pit to review the result.$new$;
  if length(src)-length(replace(src,old,'')) <> length(old) then
    raise exception 'Could not uniquely find the Gladiator Pit loss Inbox message';
  end if;
  src := replace(src,old,new);

  execute src;
end
$migration$;

notify pgrst, 'reload schema';
commit;
