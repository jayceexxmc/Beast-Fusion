begin;

-- Preserve existing wallet balances. New rows cannot begin below the floor,
-- new debits cannot cross it, and credits can still help older debts recover.
create or replace function public.bf_wallet_debit_floor_guard()
returns trigger
language plpgsql
set search_path = public
as $function$
begin
  if tg_op = 'INSERT' then
    if new.balance < -2000 then
      raise exception 'Wallet balance cannot be below -2,000 coins';
    end if;
  elsif new.balance < old.balance and new.balance < -2000 then
    raise exception 'Wallet balance cannot be below -2,000 coins';
  end if;
  return new;
end
$function$;

drop trigger if exists bf_wallet_debit_floor_guard on public.bf_wallets;
create trigger bf_wallet_debit_floor_guard
  before insert or update on public.bf_wallets
  for each row
  execute function public.bf_wallet_debit_floor_guard();

do $migration$
declare
  src text;
  old text;
  new text;
begin
  src := pg_get_functiondef('public.bf_gladiator_action(text,jsonb)'::regprocedure);
  old := $old$  if bal<wager then raise exception 'You need at least % coins for this wager',wager;end if;$old$;
  new := $new$  if bal-loss_amount < -2000 then raise exception 'This bet would take your balance below the -2,000 coin limit';end if;$new$;
  if position(old in src) = 0 then
    raise exception 'Could not find the Gladiator Pit wager affordability check';
  end if;
  src := replace(src, old, new);
  execute src;
end
$migration$;

notify pgrst, 'reload schema';
commit;
