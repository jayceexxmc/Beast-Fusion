begin;
set local statement_timeout='120s';
set local lock_timeout='5s';
set local bf.golden_roll_suppressed='on';

-- Isolate bonus timing within this rollback-only connection.
create or replace function public.bf_user_reward_bonus_active(p_uid uuid,p_at timestamptz)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce(current_setting('bf.test_youknow_bonus',true),'false')::boolean
$$;

do $test$
declare
  v_host uuid:=gen_random_uuid();
  v_guest uuid:=gen_random_uuid();
  v_room uuid;
  v_code text;
  v_mode text;
  v_humans integer;
  v_bonus boolean;
  v_shields integer;
  v_stake integer;
  v_case integer;
  v_version integer;
  v_state jsonb;
  v_result jsonb;
  v_expected integer;
  v_protected integer;
  v_event_sum bigint;
  v_wallet bigint;
  v_count integer:=0;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (v_host,v_host::text||'@youknow-loss.test',jsonb_build_object('username','LossQA'||left(v_host::text,8))),
    (v_guest,v_guest::text||'@youknow-loss.test',jsonb_build_object('username','WinQA'||left(v_guest::text,8)));
  insert into public.bf_wallets(user_id,balance) values(v_host,100),(v_guest,100)
    on conflict(user_id) do update set balance=excluded.balance;
  perform public.bf_coin_shield_record(v_host,'test-loss-shields:'||v_host::text,'paid_store',200,'{}');

  -- All stake choices without shields, plus partial/full protection at 30x.
  for v_case in 1..36 loop
    if v_case<=4 then
      v_stake:=(array[1,2,5,10])[v_case];
      v_mode:='solo'; v_humans:=1; v_bonus:=false; v_shields:=0;
    else
      v_stake:=30;
      v_mode:=case when ((v_case-5)/16)%2=0 then 'solo' else 'teams' end;
      v_humans:=1+((v_case-5)/8)%2;
      v_bonus:=((v_case-5)/4)%2=1;
      v_shields:=(v_case-5)%4;
    end if;
    perform set_config('bf.test_youknow_bonus',v_bonus::text,true);
    update public.bf_wallets set balance=100 where user_id in(v_host,v_guest);
    perform set_config('request.jwt.claim.sub',v_host::text,true);
    v_room:=public.bf_mini_lobby('create',jsonb_build_object(
      'game','youknow','capacity',4,'mode',v_mode,'coin_multiplier',v_stake));
    select code into v_code from public.bf_mini_rooms where id=v_room;
    if v_humans=2 then
      perform set_config('request.jwt.claim.sub',v_guest::text,true);
      perform public.bf_mini_lobby('join',jsonb_build_object('code',v_code,'coin_multiplier',1));
      perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',v_room));
    end if;
    perform set_config('request.jwt.claim.sub',v_host::text,true);
    perform public.bf_mini_lobby('fill_bots',jsonb_build_object('room_id',v_room));
    perform public.bf_mini_lobby('ready',jsonb_build_object(
      'room_id',v_room,'coin_shields_selected',v_shields,'use_coin_shield',v_shields>0));
    perform public.bf_mini_lobby('start',jsonb_build_object('room_id',v_room));
    assert (select coin_shields_used=v_shields from public.bf_mini_seats
      where room_id=v_room and user_id=v_host), 'Start must charge the selected shield count';
    select version into v_version from public.bf_mini_rooms where id=v_room;
    v_state:=jsonb_build_object('game','youknow','status','completed',
      'players','[
        {"seat":0,"hand":[{"value":"draw4"},{"value":"2"}]},
        {"seat":1,"hand":[]},
        {"seat":2,"hand":[{"value":"9"}]},
        {"seat":3,"hand":[{"value":"skip"},{"value":"5"}]}
      ]'::jsonb,
      'results','[
        {"seat":0,"outcome":"loss","coins":999999},
        {"seat":1,"outcome":"win","coins":999999},
        {"seat":2,"outcome":"win","coins":999999},
        {"seat":3,"outcome":"loss","coins":999999}
      ]'::jsonb);
    select coalesce(sum(amount),0) into v_event_sum from public.bf_coin_events where user_id=v_host;
    select balance into v_wallet from public.bf_wallets where user_id=v_host;
    assert public.bf_mini_commit(v_room,v_version,v_state,v_host,gen_random_uuid());
    assert not public.bf_mini_commit(v_room,v_version,v_state,v_host,gen_random_uuid()),
      'Stale settlement must never debit twice';
    select result into v_result from public.bf_mini_rooms r,
      jsonb_array_elements(r.state->'results') result
      where r.id=v_room and result->>'seat'='0';
    v_protected:=least(42*2*v_stake,v_shields*1000);
    v_expected:=-(42*2*v_stake)+v_protected;
    assert (v_result->>'base_scored_coins')::integer=-84, 'No win bonus belongs in a loss';
    assert (v_result->>'scored_coins')::integer=-84*v_stake, 'Stake must scale the whole hand loss';
    assert (v_result->>'coins')::integer=v_expected,
      'Wrong wallet loss in case '||v_case||': got '||(v_result->>'coins')||', expected '||v_expected;
    assert coalesce((v_result->>'coins_protected')::integer,0)=v_protected;
    if v_expected<>0 then
      assert (select amount=v_expected from public.bf_coin_events
        where user_id=v_host and event_key='mini-result:'||v_room::text),
        'Result and actual loss ledger must agree';
    else
      assert not exists(select 1 from public.bf_coin_events
        where user_id=v_host and event_key='mini-result:'||v_room::text),
        'Full protection must not create a debit';
    end if;
    assert (select balance=v_wallet+(
      select coalesce(sum(amount),0)-v_event_sum from public.bf_coin_events where user_id=v_host)
      from public.bf_wallets where user_id=v_host),
      'Wallet must reflect the full event ledger, including unrelated level-up awards';
    if v_shields=0 and v_stake=30 then
      assert (select balance<0 from public.bf_wallets where user_id=v_host),
        'Insufficient balance must not cap the loss';
    end if;
    v_count:=v_count+1;
  end loop;
  raise notice 'PASS: % cases covering every stake, partial/full shields, solo/teams, bots/humans, bonus timing, wallet debits and retry safety',v_count;
end
$test$;
rollback;
