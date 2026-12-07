begin;

do $migration$
declare
  src text;
  old text;
  new text;
begin
  src := pg_get_functiondef('public.bf_gladiator_advance()'::regprocedure);

  old := 'account_xp=100,settled_at=now_at';
  new := 'account_xp=250,settled_at=now_at';
  if length(src)-length(replace(src,old,'')) <> length(old) then
    raise exception 'Could not uniquely find the Gladiator Pit win reward amount';
  end if;
  src := replace(src,old,new);

  old := $old$||' coins and 100 account XP.'$old$;
  new := $new$||' coins and 250 account XP.'$new$;
  if length(src)-length(replace(src,old,'')) <> length(old) then
    raise exception 'Could not uniquely find the Gladiator Pit Inbox reward wording';
  end if;
  src := replace(src,old,new);

  old := $old$'wager',bet_row.wager,'profit_at_risk',bet_row.profit_at_risk),$old$;
  new := $new$'wager',bet_row.wager,'profit_at_risk',bet_row.profit_at_risk,
        'fight_id',old.id,'fighter_a',old.fighter_a,'fighter_b',old.fighter_b,
        'winner_identity',winner),$new$;
  if length(src)-length(replace(src,old,'')) <> length(old) then
    raise exception 'Could not uniquely find the Gladiator Pit result details';
  end if;
  src := replace(src,old,new);
  execute src;

  src := pg_get_functiondef('public.bf_gladiator_action(text,jsonb)'::regprocedure);
  old := 'total_xp=total_xp+100 where id=uid';
  new := 'total_xp=total_xp+250 where id=uid';
  if length(src)-length(replace(src,old,'')) <> length(old) then
    raise exception 'Could not uniquely find the Gladiator Pit XP award';
  end if;
  src := replace(src,old,new);

  old := $old$'account_xp',100,'status','claimed'$old$;
  new := $new$'account_xp',250,'status','claimed'$new$;
  if length(src)-length(replace(src,old,'')) <> length(old) then
    raise exception 'Could not uniquely find the Gladiator Pit claim response XP';
  end if;
  src := replace(src,old,new);
  execute src;

  src := pg_get_functiondef('public.bf_inbox_list(integer)'::regprocedure);
  old := $old$'friend_sender_id',case when m.request_payload->>'kind'='friend_message' then m.sender_id else null end,$old$;
  new := $new$'gladiator_result',
     case when m.request_payload->>'kind'='gladiator_pit_result'
       and m.request_payload ? 'fighter_a'
       and m.request_payload ? 'fighter_b'
       and m.request_payload ? 'winner_identity'
       then jsonb_build_object(
         'fighter_a',m.request_payload->'fighter_a',
         'fighter_b',m.request_payload->'fighter_b',
         'winner_identity',m.request_payload->>'winner_identity')
       else null end,
     'friend_sender_id',case when m.request_payload->>'kind'='friend_message' then m.sender_id else null end,$new$;
  if length(src)-length(replace(src,old,'')) <> length(old) then
    raise exception 'Could not uniquely find the Inbox message fields';
  end if;
  src := replace(src,old,new);
  execute src;
end
$migration$;

-- Preserve historical 100-XP results while allowing the new 250-XP award.
alter table public.bf_gladiator_bets
  drop constraint if exists bf_gladiator_bets_account_xp_check,
  add constraint bf_gladiator_bets_account_xp_check
    check (account_xp in (0, 100, 250));

-- Increase pending, unclaimed wins to the new reward. Previously claimed wins
-- stay unchanged; migration 246 marked pre-claim-era wins as already collected.
update public.bf_gladiator_bets
set account_xp=250
where status='won' and reward_claimed_at is null and account_xp<>250;

update public.bf_inbox_messages m
set body=replace(m.body,' and 100 account XP.',' and 250 account XP.')
from public.bf_gladiator_bets b
where m.request_payload->>'kind'='gladiator_pit_result'
  and m.request_payload->>'bet_id'=b.id::text
  and b.status='won'
  and b.reward_claimed_at is null
  and m.body like '% and 100 account XP.%';

-- Preserve the animals for existing result messages so their visual result
-- remains available even after the fight has left the player's recent history.
update public.bf_inbox_messages m
set request_payload=m.request_payload||jsonb_build_object(
  'fight_id',g.id,
  'fighter_a',g.fighter_a,
  'fighter_b',g.fighter_b,
  'winner_identity',g.winner_identity
)
from public.bf_gladiator_bets b
join public.bf_gladiator_fights g on g.id=b.fight_id
where m.request_payload->>'kind'='gladiator_pit_result'
  and m.request_payload->>'bet_id'=b.id::text
  and g.status='settled'
  and (
    m.request_payload->'fighter_a' is distinct from g.fighter_a
    or m.request_payload->'fighter_b' is distinct from g.fighter_b
    or m.request_payload->>'winner_identity' is distinct from g.winner_identity
  );

notify pgrst, 'reload schema';
commit;
