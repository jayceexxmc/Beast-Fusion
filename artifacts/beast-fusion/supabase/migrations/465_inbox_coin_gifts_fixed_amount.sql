begin;
set local lock_timeout='5s';

-- Inbox quantities are promises, not gameplay reward bases. Keep existing
-- receipts and balances untouched; this applies to future claims only.
do $patch$
declare
  definition text := pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
  anchor text := $old$jsonb_build_object('message_id',m.id)||
      case when exists(
        select 1 from public.bf_birthday_reward_deliveries d where d.message_id=m.id
      ) then jsonb_build_object('fixed_coin_reward',true) else '{}'::jsonb end$old$;
  replacement text := $new$jsonb_build_object('message_id',m.id,'fixed_coin_reward',true)$new$;
begin
  if position(replacement in definition)=0 then
    if position(anchor in definition)=0 then
      raise exception 'Inbox coin gift branch changed; review before applying';
    end if;
    execute replace(definition,anchor,replacement);
  end if;
end;
$patch$;

notify pgrst,'reload schema';
commit;
