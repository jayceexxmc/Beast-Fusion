begin;

-- New tables use the 2x total-return rule. Rooms created under versions 1–3
-- keep the original 3x total return through final settlement.
alter table public.bf_mini_rooms
  drop constraint if exists bf_mini_rooms_reward_version_check;
alter table public.bf_mini_rooms
  add constraint bf_mini_rooms_reward_version_check
  check (reward_version in (1, 2, 3, 4));
alter table public.bf_mini_rooms
  alter column reward_version set default 4;

do $blackjack_payout$
declare
  definition text;
  old_expr text;
  new_expr text;
begin
  definition:=pg_get_functiondef(
    'public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure
  );
  old_expr:='THEN CASE outcome WHEN ''win'' THEN s.bet*3 WHEN ''draw'' THEN s.bet ELSE 0 END';
  new_expr:='THEN CASE outcome WHEN ''win'' THEN s.bet*CASE WHEN r.reward_version>=4 THEN 2 ELSE 3 END WHEN ''draw'' THEN s.bet ELSE 0 END';
  if position(old_expr in definition)>0 then
    execute replace(definition,old_expr,new_expr);
  elsif position('s.bet*CASE WHEN r.reward_version>=4 THEN 2 ELSE 3 END' in definition)=0 then
    raise exception 'Unexpected Blackjack payout expression; inspect bf_mini_commit before applying this migration';
  end if;
end
$blackjack_payout$;

notify pgrst,'reload schema';
commit;
