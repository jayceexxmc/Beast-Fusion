-- Run after loading the isolated trophy fixture, current function definitions,
-- migrations 258 (daily spotlight), 262-267, and 280 into bf_trophy_test.
begin;
do $$ begin
  if current_database()<>'bf_trophy_test' then raise exception 'Run only in disposable bf_trophy_test'; end if;
end $$;

insert into auth.users values('10000000-0000-0000-0000-000000000001'),('10000000-0000-0000-0000-000000000002');
insert into public.profiles select id from auth.users;
insert into public.bf_wallets select id,100000000,clock_timestamp() from auth.users;
insert into public.bf_trophy_catalog(id,name,image_path) select
  ('20000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,'Test Trophy '||n,'catalog/test-'||n||'.png'
  from generate_series(1,5) n;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
select setseed(.314);

do $tests$
declare
  uid uuid:=auth.uid();
  other uuid:='10000000-0000-0000-0000-000000000002';
  prize uuid:='20000000-0000-0000-0000-000000000001';
  listing uuid:='30000000-0000-0000-0000-000000000001';
  request uuid:=gen_random_uuid();
  receipt jsonb;
  replay jsonb;
  state jsonb;
  featured uuid;
  counts integer[];
  rare_count integer;
  monochrome_count integer;
  standard_count integer;
  before_balance bigint;
  inv_count integer;
  total integer;
  i integer;
  j integer;
  selected jsonb;
begin
  if (select hourly<>100 or daily<>1000 from public.bf_economy_rules) then raise exception 'Stipends must be 100 hourly and 1,000 daily'; end if;
  state:=public.bf_trophy_state();
  if (state->>'spotlight_enabled')::boolean is not true then raise exception 'Spotlight must default on'; end if;
  perform public.bf_trophy_set_spotlight_enabled(false);
  if (public.bf_trophy_state()->>'spotlight_enabled')::boolean is not false then raise exception 'Off preference not persisted'; end if;
  perform set_config('request.jwt.claim.sub',other::text,true);
  if (public.bf_trophy_state()->>'spotlight_enabled')::boolean is not true then raise exception 'Preference leaked across users'; end if;
  perform set_config('request.jwt.claim.sub',uid::text,true);
  select balance into before_balance from public.bf_wallets where user_id=uid;
  receipt:=public.bf_trophy_buy(request);
  replay:=public.bf_trophy_buy(request);
  if replay->>'already_applied'<>'true' or (replay-'already_applied')<>(receipt-'already_applied') then raise exception 'Retry changed outcome'; end if;
  if (select balance from public.bf_wallets where user_id=uid)<>before_balance-10000 then raise exception 'Retry charged more than once'; end if;

  -- Seeded broad-tolerance checks of both lottery modes and the independent rare draw.
  for j in 1..2 loop
    perform public.bf_trophy_set_spotlight_enabled(j=2);
    counts:=array[0,0,0,0,0]; rare_count:=0; monochrome_count:=0; standard_count:=0;
    featured:=(public.bf_trophy_state()#>>'{spotlight,trophy,id}')::uuid;
    for i in 1..3000 loop
      receipt:=public.bf_trophy_buy(gen_random_uuid());
      total:=right(receipt#>>'{trophy,id}',1)::integer;
      counts[total]:=counts[total]+1;
      if (receipt->>'invaluable')::boolean then rare_count:=rare_count+1; end if;
      if (receipt->>'monochrome')::boolean then monochrome_count:=monochrome_count+1; end if;
      if not (receipt->>'invaluable')::boolean and not (receipt->>'monochrome')::boolean then standard_count:=standard_count+1; end if;
    end loop;
    if rare_count<90 or rare_count>210 then raise exception 'Invaluable draw outside 3-7 percent range: %',rare_count; end if;
    if monochrome_count<240 or monochrome_count>360 then raise exception 'Monochrome draw outside 8-12 percent range: %',monochrome_count; end if;
    if standard_count<2490 or standard_count>2610 then raise exception 'Standard draw outside 83-87 percent range: %',standard_count; end if;
    if standard_count+rare_count+monochrome_count<>3000 then raise exception 'A roll awarded zero or multiple forms'; end if;
    if j=1 then
      if exists(select 1 from unnest(counts) c where c<450 or c>750) then raise exception 'Off mode is not uniform: %',counts; end if;
    else
      total:=right(featured::text,1)::integer;
      if counts[total]<840 or counts[total]>1140 then raise exception 'Spotlight not near 33 percent: %',counts; end if;
    end if;
    raise notice 'Mode % counts %, Standard % / 3000, Invaluable % / 3000, Monochrome % / 3000',j,counts,standard_count,rare_count,monochrome_count;
  end loop;
  if exists(select 1 from public.bf_player_trophies p where p.user_id=uid and
    p.invaluable_quantity<>(select count(*) from public.bf_trophy_purchases r where r.user_id=uid and r.trophy_id=p.trophy_id and (r.result->>'invaluable')::boolean)) then
    raise exception 'Saved rare-copy counts disagree with receipts';
  end if;
  if exists(select 1 from public.bf_player_trophies p where p.user_id=uid and
    p.monochrome_quantity<>(select count(*) from public.bf_trophy_purchases r where r.user_id=uid and r.trophy_id=p.trophy_id and (r.result->>'monochrome')::boolean)) then
    raise exception 'Saved Monochrome counts disagree with receipts';
  end if;
  if exists(select 1 from public.bf_trophy_purchases r where r.user_id=uid and
    (r.result->>'duplicate')::boolean is distinct from exists(
      select 1 from public.bf_trophy_purchases earlier where earlier.user_id=r.user_id
      and earlier.trophy_id=r.trophy_id and earlier.ctid<r.ctid
       and (earlier.result->>'invaluable')::boolean=(r.result->>'invaluable')::boolean
       and (earlier.result->>'monochrome')::boolean=(r.result->>'monochrome')::boolean)) then
    raise exception 'New/duplicate state is not form-specific';
  end if;

  -- Explicit counts make transfer/refund assertions independent of random draws.
  update public.bf_player_trophies set quantity=4,invaluable_quantity=1,monochrome_quantity=1 where user_id=uid and trophy_id=prize;
  insert into public.bf_trade_listings values(listing,other);
  selected:=public.bf_trade_hold_bundle(uid,jsonb_build_object('trophies',jsonb_build_array(
    jsonb_build_object('id',prize,'quantity',1,'invaluable_quantity',0,'monochrome_quantity',1))),listing);
  if selected#>>'{trophies,0,monochrome_quantity}'<>'1' then raise exception 'Escrow omitted Monochrome metadata'; end if;
  if (select monochrome_quantity from public.bf_player_trophies where user_id=uid and trophy_id=prize)<>0 then raise exception 'Monochrome copy not removed from sender'; end if;
  perform public.bf_trade_settle(listing,null,false);
  if (select monochrome_quantity from public.bf_player_trophies where user_id=uid and trophy_id=prize)<>1 then raise exception 'Refund lost Monochrome copy'; end if;
  perform public.bf_trade_hold_bundle(uid,jsonb_build_object('trophies',jsonb_build_array(
    jsonb_build_object('id',prize,'quantity',4,'invaluable_quantity',1,'monochrome_quantity',1))),listing);
  if exists(select 1 from public.bf_player_trophies where user_id=uid and trophy_id=prize) then raise exception 'Trading all copies did not clear inventory'; end if;
  perform public.bf_trade_settle(listing,null,true);
  if not exists(select 1 from public.bf_player_trophies where user_id=other and trophy_id=prize and quantity=4 and invaluable_quantity=1 and monochrome_quantity=1) then raise exception 'Transfer lost a trophy form'; end if;
  -- Cannot silently substitute an Invaluable copy for an unavailable Standard one.
  begin
    perform public.bf_trade_hold_bundle(uid,jsonb_build_object('trophies',jsonb_build_array(
      jsonb_build_object('id',prize,'quantity',1,'invaluable_quantity',1))),listing);
    raise exception 'Invalid rare transfer was accepted';
  exception when others then
    if sqlerrm not like '%selected trophy form%' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub','',true);
  begin
    perform public.bf_trophy_set_spotlight_enabled(false);
    raise exception 'Anonymous preference write accepted';
  exception when others then
    if sqlerrm not like 'Sign in%' then raise; end if;
  end;
  if has_table_privilege('authenticated','public.bf_trophy_preferences','UPDATE') then raise exception 'Preference table must not allow direct writes'; end if;
  raise notice 'PASS: stipends, preferences, user isolation, spotlight and rarity odds, retries, all three forms, transfer, refund and authentication';
end
$tests$;
rollback;
