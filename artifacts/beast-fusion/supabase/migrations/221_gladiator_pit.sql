begin;

create table public.bf_gladiator_fights(
 id uuid primary key default gen_random_uuid(),
 hour_start timestamptz not null unique,
 fighter_a jsonb not null,
 fighter_b jsonb not null,
 profit_a_milli integer not null check(profit_a_milli between 50 and 6000),
 profit_b_milli integer not null check(profit_b_milli between 50 and 6000),
 status text not null default 'open' check(status in('open','settled')),
 winner_identity text,
 settled_at timestamptz,
 created_at timestamptz not null default clock_timestamp(),
 check((status='open' and winner_identity is null and settled_at is null)
   or (status='settled' and winner_identity is not null and settled_at is not null))
);
create index bf_gladiator_fights_recent on public.bf_gladiator_fights(hour_start desc);

create table public.bf_gladiator_bets(
 id uuid primary key default gen_random_uuid(),
 fight_id uuid not null references public.bf_gladiator_fights(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 fighter_identity text not null,
 wager integer not null check(wager between 1 and 3000),
 profit_multiplier_milli integer not null check(profit_multiplier_milli between 50 and 6000),
 status text not null default 'open' check(status in('open','won','lost','cancelled')),
 profit integer not null default 0 check(profit>=0),
 account_xp integer not null default 0 check(account_xp in(0,100)),
 created_at timestamptz not null default clock_timestamp(),
 settled_at timestamptz
);
create unique index bf_gladiator_one_live_bet_per_fight on public.bf_gladiator_bets(fight_id,user_id)
 where status in('open','won','lost');
create index bf_gladiator_bets_user_history on public.bf_gladiator_bets(user_id,created_at desc);

create table public.bf_gladiator_requests(
 user_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null,
 action text not null,
 payload jsonb not null,
 result jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 primary key(user_id,request_id)
);

alter table public.bf_gladiator_fights enable row level security;
alter table public.bf_gladiator_bets enable row level security;
alter table public.bf_gladiator_requests enable row level security;
revoke all on public.bf_gladiator_fights,public.bf_gladiator_bets,public.bf_gladiator_requests from public,anon,authenticated;
grant all on public.bf_gladiator_fights,public.bf_gladiator_bets,public.bf_gladiator_requests to service_role;

create function public.bf_gladiator_chance_a(p_profit_a integer,p_profit_b integer)
returns integer language sql immutable strict parallel safe as $$
 select floor((1000+p_profit_b)::numeric*10000/(2000+p_profit_a+p_profit_b))::integer
$$;

create function public.bf_gladiator_advance() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare now_at timestamptz:=clock_timestamp();hour_at timestamptz;old public.bf_gladiator_fights;
        animal_a jsonb;animal_b jsonb;animal_count integer;profit_a integer;profit_b integer;
        chance_a integer;draw integer;winner text;bet_row public.bf_gladiator_bets;
        profit_amount integer;settled_count integer:=0;
begin
 hour_at:=to_timestamp(floor(extract(epoch from now_at)/3600)*3600);

 for old in select * from public.bf_gladiator_fights
   where status='open' and hour_start+interval '1 hour'<=now_at
   order by hour_start for update skip locked limit 24
 loop
  chance_a:=public.bf_gladiator_chance_a(old.profit_a_milli,old.profit_b_milli);
  draw:=public.bf_random_int(10000)+1;
  winner:=case when draw<=chance_a then old.fighter_a->>'identity' else old.fighter_b->>'identity' end;
  update public.bf_gladiator_fights set status='settled',winner_identity=winner,settled_at=now_at where id=old.id;

  for bet_row in select * from public.bf_gladiator_bets
    where fight_id=old.id and status='open' order by created_at,id for update
  loop
   if bet_row.fighter_identity=winner then
    profit_amount:=floor(bet_row.wager*bet_row.profit_multiplier_milli::numeric/1000)::integer;
    perform public.bf_credit_coins(bet_row.user_id,'gladiator-win:'||bet_row.id,'minigame',
      bet_row.wager+profit_amount,jsonb_build_object('fight_id',old.id,'bet_id',bet_row.id,
       'wager',bet_row.wager,'profit',profit_amount,'winner',winner,'reward','gladiator_pit'));
    update public.profiles set total_xp=total_xp+100 where id=bet_row.user_id;
    update public.bf_gladiator_bets set status='won',profit=profit_amount,account_xp=100,settled_at=now_at where id=bet_row.id;
   else
    update public.bf_gladiator_bets set status='lost',settled_at=now_at where id=bet_row.id;
   end if;
  end loop;
  settled_count:=settled_count+1;
 end loop;

 if not exists(select 1 from public.bf_gladiator_fights where hour_start=hour_at) then
  select jsonb_build_object('identity','animal:'||a.id,'name',coalesce(sd.name,a.name),
      'image_path',sd.image_path,'element',coalesce(sd.element,a.element),'rarity',a.rarity,'power',a.power)
    into animal_a
  from public.bf_active_animal_catalog a
  join public.bf_shared_defaults sd on sd.identity='animal:'||a.id and not sd.retired
  where nullif(btrim(sd.image_path),'') is not null
  order by random() limit 1;
  select jsonb_build_object('identity','animal:'||a.id,'name',coalesce(sd.name,a.name),
      'image_path',sd.image_path,'element',coalesce(sd.element,a.element),'rarity',a.rarity,'power',a.power)
    into animal_b
  from public.bf_active_animal_catalog a
  join public.bf_shared_defaults sd on sd.identity='animal:'||a.id and not sd.retired
  where nullif(btrim(sd.image_path),'') is not null and 'animal:'||a.id<>animal_a->>'identity'
  order by random() limit 1;
  if animal_a is null or animal_b is null then raise exception 'Two public-art animals are required for the Gladiator Pit';end if;
  profit_a:=public.bf_random_int(5951)+50;
  profit_b:=public.bf_random_int(5951)+50;
  insert into public.bf_gladiator_fights(hour_start,fighter_a,fighter_b,profit_a_milli,profit_b_milli)
   values(hour_at,animal_a,animal_b,profit_a,profit_b) on conflict(hour_start) do nothing;
 end if;
 delete from public.bf_gladiator_requests where created_at<now_at-interval '90 days';
 return jsonb_build_object('ticks',settled_count,'hour_start',hour_at);
end $$;

create function public.bf_gladiator_state() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();f public.bf_gladiator_fights;bal bigint:=0;current_value jsonb;
        bet_value jsonb;history_value jsonb;chance_a integer;
begin
 if uid is null then raise exception 'Sign in required';end if;
 perform public.bf_gladiator_advance();
 select coalesce(balance,0) into bal from public.bf_wallets where user_id=uid;
 select * into f from public.bf_gladiator_fights
  where hour_start<=clock_timestamp() and hour_start+interval '1 hour'>clock_timestamp()
  order by hour_start desc limit 1;
 if f.id is not null then
  chance_a:=public.bf_gladiator_chance_a(f.profit_a_milli,f.profit_b_milli);
  current_value:=jsonb_build_object('id',f.id,'hour_start',f.hour_start,'hour_end',f.hour_start+interval '1 hour',
   'status',f.status,'winner_identity',f.winner_identity,'settled_at',f.settled_at,
   'fighters',jsonb_build_array(
    f.fighter_a||jsonb_build_object('profit_multiplier_milli',f.profit_a_milli,'win_chance_bps',chance_a),
    f.fighter_b||jsonb_build_object('profit_multiplier_milli',f.profit_b_milli,'win_chance_bps',10000-chance_a)));
  select jsonb_build_object('id',b.id,'fight_id',b.fight_id,'fighter_identity',b.fighter_identity,'wager',b.wager,
    'profit_multiplier_milli',b.profit_multiplier_milli,'status',b.status,'profit',b.profit,
    'account_xp',b.account_xp,'created_at',b.created_at,'settled_at',b.settled_at)
   into bet_value from public.bf_gladiator_bets b where b.fight_id=f.id and b.user_id=uid;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',b.id,'fight_id',b.fight_id,'fighter_identity',b.fighter_identity,'wager',b.wager,
   'profit_multiplier_milli',b.profit_multiplier_milli,'status',b.status,'profit',b.profit,
   'account_xp',b.account_xp,'created_at',b.created_at,'settled_at',b.settled_at,
   'hour_start',g.hour_start,'fighter_a',g.fighter_a,'fighter_b',g.fighter_b,
   'winner_identity',g.winner_identity)
   order by g.hour_start desc),'[]'::jsonb) into history_value
 from (select * from public.bf_gladiator_bets where user_id=uid order by created_at desc limit 20)b
 join public.bf_gladiator_fights g on g.id=b.fight_id;
 return jsonb_build_object('balance',coalesce(bal,0),'fight',current_value,'bet',bet_value,
   'history',history_value,'server_time',clock_timestamp());
end $$;

create function public.bf_gladiator_action(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();req_id uuid;old_request public.bf_gladiator_requests;
        f public.bf_gladiator_fights;b public.bf_gladiator_bets;identity text;wager integer;
        bal bigint;profit_milli integer;result_value jsonb;wallet_event text;target_bet_id uuid;
        now_at timestamptz:=clock_timestamp();
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_action not in('bet','cancel') then raise exception 'Unknown Gladiator Pit action';end if;
 req_id:=nullif(p_payload->>'request_id','')::uuid;
 if req_id is null then raise exception 'Request id is required';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,812));
 select * into old_request from public.bf_gladiator_requests r where r.user_id=uid and r.request_id=req_id;
 if old_request.request_id is not null then
  if old_request.action<>p_action or old_request.payload<>p_payload then raise exception 'Request id was already used for a different action';end if;
  return old_request.result;
 end if;
 perform public.bf_gladiator_advance();

 if p_action='bet' then
  wager:=(p_payload->>'wager')::integer;identity:=p_payload->>'fighter_identity';
  if wager is null or wager not between 1 and 3000 then raise exception 'Bet between 1 and 3,000 coins';end if;
  select * into f from public.bf_gladiator_fights
   where hour_start<=clock_timestamp() and hour_start+interval '1 hour'>clock_timestamp()
   order by hour_start desc limit 1 for update;
  if f.id is null or f.status<>'open' then raise exception 'The next animal fight is not accepting bets';end if;
  if identity is null or identity not in(f.fighter_a->>'identity',f.fighter_b->>'identity') then raise exception 'Choose one of the two animals in this fight';end if;
  if exists(select 1 from public.bf_gladiator_bets where fight_id=f.id and user_id=uid and status<>'cancelled') then raise exception 'You already placed a bet on this hourly fight';end if;
  if identity=f.fighter_a->>'identity' then profit_milli:=f.profit_a_milli;else profit_milli:=f.profit_b_milli;end if;
  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  select balance into bal from public.bf_wallets where user_id=uid for update;
  if bal<wager then raise exception 'Not enough coins for that bet';end if;
  insert into public.bf_gladiator_bets(fight_id,user_id,fighter_identity,wager,profit_multiplier_milli)
   values(f.id,uid,identity,wager,profit_milli) returning * into b;
  wallet_event:='gladiator-bet:'||b.id;
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
   values(uid,wallet_event,'minigame',-wager,jsonb_build_object('fight_id',f.id,'bet_id',b.id,
    'wager',wager,'fighter_identity',identity,'reward','gladiator_pit'));
  update public.bf_wallets set balance=balance-wager,updated_at=clock_timestamp() where user_id=uid;
  result_value:=jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',wager,'status','open');
 else
  target_bet_id:=nullif(p_payload->>'bet_id','')::uuid;
  select * into b from public.bf_gladiator_bets where id=target_bet_id and user_id=uid for update;
  if b.id is null or b.status<>'open' then raise exception 'This bet can no longer be cancelled';end if;
  select * into f from public.bf_gladiator_fights where id=b.fight_id for update;
  if f.status<>'open' or f.hour_start+interval '1 hour'<=clock_timestamp() then raise exception 'Betting is closed for this fight';end if;
  update public.bf_gladiator_bets set status='cancelled',settled_at=clock_timestamp() where id=b.id;
  perform public.bf_credit_coins(uid,'gladiator-refund:'||b.id,'minigame',b.wager,
    jsonb_build_object('fight_id',f.id,'bet_id',b.id,'reward','gladiator_bet_refund'));
  result_value:=jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',b.wager,'status','cancelled');
 end if;
 insert into public.bf_gladiator_requests(user_id,request_id,action,payload,result)
  values(uid,req_id,p_action,p_payload,result_value);
 return result_value;
end $$;

revoke all on function public.bf_gladiator_chance_a(integer,integer) from public,anon,authenticated;
revoke all on function public.bf_gladiator_advance() from public,anon,authenticated;
revoke all on function public.bf_gladiator_state() from public,anon;
revoke all on function public.bf_gladiator_action(text,jsonb) from public,anon;
grant execute on function public.bf_gladiator_advance() to service_role;
grant execute on function public.bf_gladiator_state() to authenticated;
grant execute on function public.bf_gladiator_action(text,jsonb) to authenticated;

commit;
