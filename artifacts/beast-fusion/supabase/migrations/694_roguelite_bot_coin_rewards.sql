begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $roguelite_bot_coin_rewards$
declare
  v_definition text;
  v_old constant text := $old$coin_reward:=case when b.boss then 1300 else 200 end;$old$;
  v_new constant text := $new$coin_reward:=case when b.boss then 1500 else 250 end;$new$;
  v_old_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_definition;

  v_old_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_old_count = 1 then
    v_definition := replace(v_definition, v_old, v_new);
  elsif v_old_count <> 0 or position(v_new in v_definition) = 0 then
    raise exception 'Could not safely update Roguelite bot coin rewards.';
  end if;

  if position(v_new in v_definition) = 0
    or position(v_old in v_definition) > 0
    or position('coin_reward:=coin_reward+100' in v_definition) = 0
    or position('coin_reward:=coin_reward+250' in v_definition) = 0
    or position('summary:=''Victory · +''||coin_reward::text||'' coins.''' in v_definition) = 0 then
    raise exception 'Roguelite reward values or summary no longer match the expected settlement path.';
  end if;

  execute v_definition;
end;
$roguelite_bot_coin_rewards$;

notify pgrst, 'reload schema';
commit;
