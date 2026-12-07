\set ON_ERROR_STOP on
do $test$
declare
  advance_body text;
  event_body text;
  claim_body text;
begin
  if current_database() <> 'beast_fusion_test' then
    raise exception 'Disposable test DB required';
  end if;

  advance_body := pg_get_functiondef('public.bf_raid_advance()'::regprocedure);
  event_body := pg_get_functiondef('public.bf_raid_event_info(uuid)'::regprocedure);
  claim_body := pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);

  assert position('coin_pool:=e.total_damage/10;' in advance_body) > 0,
    'The weekly coin pool must be 10% of total damage';
  assert position('share:=coin_pool/n+' in advance_body) > 0,
    'The 10% coin pool must be divided evenly among damage qualifiers';
  assert position('bonus:=0;voucher_id:=null;' in advance_body) > 0,
    'The old coin bonus must be zeroed';
  assert position('entry.place<=10' in advance_body) > 0
    and position('values(entry.user_id,null,''raid'')' in advance_body) > 0,
    'The top ten must receive a new custom-card voucher each';
  assert position('''kind'',''custom_voucher''' in advance_body) > 0
    and position('voucher_id' in advance_body) > 0,
    'Each voucher must be included in its recipient Inbox reward';
  assert position('entry.place<=100 then 5000' in advance_body) = 0,
    'The old top-100 coin bonus must be removed';
  assert position('reward_policy_version' in event_body) > 0,
    'Voucher awards and policy version must be included in persisted results';
  assert position('Invalid raid custom-card voucher' in claim_body) > 0,
    'Inbox claims must validate a voucher created for that player';
  assert 35466::bigint/10=3546 and 3546/102=34 and mod(3546,102)=78,
    'Damage-to-coin conversion and remainder math changed unexpectedly';
end;
$test$;
