begin;
set local lock_timeout='5s';

-- Old receipts describe actual historical one-chance rolls, not seven chances.
alter table public.bf_fakimal_pack_purchases
  add column if not exists numerator integer not null default 1
  check (numerator in (1,7));

update public.bf_fakimal_pack_odds
set denominator=7 where denominator<7;
alter table public.bf_fakimal_pack_odds
  drop constraint if exists bf_fakimal_pack_odds_denominator_check;
alter table public.bf_fakimal_pack_odds
  add constraint bf_fakimal_pack_odds_denominator_check check(denominator between 7 and 7777);

do $migration$
declare v_definition text;
begin
  select pg_get_functiondef('public.bf_fakimal_reduce_odds(uuid,text,integer)'::regprocedure) into v_definition;
  if position('greatest(7,denominator-p_reduction)' in v_definition)=0 then
    if position('greatest(1,denominator-p_reduction)' in v_definition)=0 then
      raise exception 'Unexpected Fakimal reduction function';
    end if;
    execute replace(v_definition,'greatest(1,denominator-p_reduction)','greatest(7,denominator-p_reduction)');
  end if;

  select pg_get_functiondef('public.bf_fakimal_shop_state()'::regprocedure) into v_definition;
  if position('''numerator'',7' in v_definition)=0 then
    if position('''denominator'',coalesce' in v_definition)=0 then
      raise exception 'Unexpected Fakimal shop state function';
    end if;
    execute replace(v_definition,'''denominator'',coalesce','''numerator'',7, ''denominator'',coalesce');
  end if;

  select pg_get_functiondef('public.bf_buy_fakimal_pack(uuid,text)'::regprocedure) into v_definition;
  if position('fakimal_odds_v7' in v_definition)=0 then
    if position('if public.bf_random_int(v_denominator)=0 then' in v_definition)=0
      or position('  -- Keep the existing run' in v_definition)=0
      or position('denominator,next_denominator,jackpot,card)' in v_definition)=0
      or position('v_denominator,v_next,v_jackpot,v_card_json)' in v_definition)=0 then
      raise exception 'Unexpected Fakimal purchase function';
    end if;
    v_definition:=replace(v_definition,
      'if public.bf_random_int(v_denominator)=0 then',
      'if public.bf_random_int(v_denominator)<7 then');
    v_definition:=replace(v_definition,
      'denominator,next_denominator,jackpot,card)',
      'denominator,next_denominator,jackpot,card,numerator)');
    v_definition:=replace(v_definition,
      'v_denominator,v_next,v_jackpot,v_card_json)',
      'v_denominator,v_next,v_jackpot,v_card_json,7)');
    -- Historical retries remain recoverable. New purchases must acknowledge
    -- the seven-chance offer; old open tabs cannot buy under a stale disclosure.
    v_definition:=replace(v_definition,'  -- Keep the existing run',
      $guard$  -- fakimal_odds_v7
  if current_setting('bf.fakimal_odds_numerator',true) is distinct from '7' then
    raise exception 'Fakimal odds have improved. Open the updated shop before buying; you have not been charged.';
  end if;

  -- Keep the existing run$guard$);
    execute v_definition;
  end if;
end
$migration$;

-- Required argument, rather than an ambiguous defaulted overload.
create or replace function public.bf_buy_fakimal_pack(
  p_request uuid,p_currency text,p_numerator integer
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_result jsonb; v_previous text:=current_setting('bf.fakimal_odds_numerator',true);
begin
  if p_numerator is distinct from 7 then
    raise exception 'Fakimal odds have improved. Open the updated shop before buying; you have not been charged.';
  end if;
  perform set_config('bf.fakimal_odds_numerator','7',true);
  v_result:=public.bf_buy_fakimal_pack(p_request,p_currency);
  perform set_config('bf.fakimal_odds_numerator',coalesce(v_previous,''),true);
  return v_result;
end
$$;
revoke all on function public.bf_buy_fakimal_pack(uuid,text,integer) from public,anon;
grant execute on function public.bf_buy_fakimal_pack(uuid,text,integer) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
