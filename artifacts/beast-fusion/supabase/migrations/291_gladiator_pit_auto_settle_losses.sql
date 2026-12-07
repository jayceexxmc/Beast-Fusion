begin;

-- Backfill any existing settled losses so they no longer wait for a player
-- acknowledgement in the Pit.
update public.bf_gladiator_bets
set loss_accepted_at = coalesce(settled_at, clock_timestamp())
where status = 'lost' and loss_accepted_at is null;

update public.bf_inbox_messages m
set title = 'Gladiator Pit loss — automatically settled',
    body = 'Your fighter lost. '
      || (b.wager + b.profit_at_risk)::text
      || ' coins were deducted for the wager and potential profit. Your balance may be negative. '
      || 'The loss was automatically applied when the fight settled; no acceptance is needed. '
      || 'Visit the Gladiator Pit to review the result.'
from public.bf_gladiator_bets b
where m.request_payload->>'kind' = 'gladiator_pit_result'
  and m.request_payload->>'result' = 'lost'
  and m.request_payload->>'bet_id' = b.id::text
  and b.status = 'lost';

do $migration$
declare
  src text;
  old text;
  new text;
begin
  src := pg_get_functiondef('public.bf_gladiator_advance()'::regprocedure);
  old := $old$set status='lost',settled_at=now_at where id=bet_row.id;$old$;
  new := $new$set status='lost',settled_at=now_at,loss_accepted_at=now_at where id=bet_row.id;$new$;
  if length(src) - length(replace(src, old, '')) <> length(old) then
    raise exception 'Could not uniquely find the Gladiator Pit loss settlement';
  end if;
  src := replace(src, old, new);

  old := '''Gladiator Pit loss — acknowledge result''';
  new := '''Gladiator Pit loss — automatically settled''';
  if position(old in src) = 0 then
    raise exception 'Could not find the Gladiator Pit loss Inbox title';
  end if;
  src := replace(src, old, new);

  old := 'Your balance may be negative.';
  new := 'Your balance may be negative. The loss was automatically applied when the fight settled; no acceptance is needed.';
  if length(src) - length(replace(src, old, '')) <> length(old) then
    raise exception 'Could not uniquely find the Gladiator Pit loss Inbox body';
  end if;
  src := replace(src, old, new);
  old := 'acknowledge the result';
  new := 'review the result';
  if position(old in src) = 0 then
    raise exception 'Could not find the Gladiator Pit loss Inbox acknowledgement wording';
  end if;
  src := replace(src, old, new);
  execute src;

  src := pg_get_functiondef('public.bf_gladiator_action(text,jsonb)'::regprocedure);
  old := $old$if b.loss_accepted_at is not null then raise exception 'This Gladiator Pit loss was already accepted';end if;$old$;
  new := 'null;';
  if position(old in src) = 0 then
    raise exception 'Could not find the legacy Gladiator Pit loss acknowledgement branch';
  end if;
  src := replace(src, old, new);

  old := 'set loss_accepted_at=clock_timestamp() where id=b.id;';
  new := 'set loss_accepted_at=coalesce(loss_accepted_at,clock_timestamp()) where id=b.id;';
  if position(old in src) = 0 then
    raise exception 'Could not find the legacy Gladiator Pit acknowledgement timestamp';
  end if;
  src := replace(src, old, new);
  execute src;
end
$migration$;

notify pgrst, 'reload schema';
commit;
