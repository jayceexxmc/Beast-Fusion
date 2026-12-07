begin;
-- Existing tables finish under their original rules. Only new rooms use scoring v2.
alter table public.bf_mini_rooms add column mode text not null default 'solo' check(mode in('solo','teams'));
alter table public.bf_mini_rooms add column reward_version integer not null default 1 check(reward_version in(1,2));
alter table public.bf_mini_rooms alter column reward_version set default 2;
alter table public.bf_mini_rooms add constraint bf_mini_team_roster check(mode<>'teams' or (game='youknow' and capacity=4));

create function public.bf_youknow_card_coins(p_card jsonb) returns integer
language plpgsql immutable set search_path=public,pg_temp as $$
begin
 if p_card->>'value' in('wild','draw4') then return 40;
 elsif p_card->>'value'='draw2' then return 20;
 elsif p_card->>'value' in('skip','reverse') then return 10;
 elsif p_card->>'value' ~ '^[0-9]$' then return (p_card->>'value')::integer;
 else raise exception 'Unknown YouKnow card value';end if;
end $$;

create function public.bf_youknow_results(p_state jsonb,p_mode text,p_capacity integer) returns jsonb
language plpgsql set search_path=public,pg_temp as $$
declare winner integer;results jsonb;first_profit integer;second_profit integer;pot integer;
begin
 if p_mode not in('solo','teams') or p_capacity not in(2,4) or (p_mode='teams' and p_capacity<>4)
  or jsonb_array_length(p_state->'players')<>p_capacity then raise exception 'Invalid YouKnow roster';end if;
 if (select count(distinct (p->>'seat')::integer) from jsonb_array_elements(p_state->'players') p
  where (p->>'seat')::integer between 0 and p_capacity-1)<>p_capacity then raise exception 'Invalid YouKnow seats';end if;
 if (select count(*) from jsonb_array_elements(p_state->'players') p where jsonb_array_length(p->'hand')=0)<>1 then
  raise exception 'YouKnow finishes with one empty hand';end if;
 select (p->>'seat')::integer into winner from jsonb_array_elements(p_state->'players') p where jsonb_array_length(p->'hand')=0;
 with hands as (
  select (p->>'seat')::integer seat,coalesce((select sum(public.bf_youknow_card_coins(c)) from jsonb_array_elements(p->'hand') c),0)::integer value
  from jsonb_array_elements(p_state->'players') p
 ), high as (select value,row_number() over(order by value desc,seat) n from hands where seat<>winner)
 select greatest(1,coalesce(max(value) filter(where n=2),0)),coalesce(max(value) filter(where n=1),0) into second_profit,first_profit from high;
 first_profit:=greatest(2,first_profit,second_profit+1);
 with hands as (
  select (p->>'seat')::integer seat,coalesce((select sum(public.bf_youknow_card_coins(c)) from jsonb_array_elements(p->'hand') c),0)::integer value
  from jsonb_array_elements(p_state->'players') p
 ) select coalesce(sum(value),0) into pot from hands where seat%2<>winner%2;
 with hands as (
  select (p->>'seat')::integer seat,coalesce((select sum(public.bf_youknow_card_coins(c)) from jsonb_array_elements(p->'hand') c),0)::integer value
  from jsonb_array_elements(p_state->'players') p
 ), ranked as (
  select *,row_number() over(order by (seat=winner) desc,
   (p_mode='teams' and seat%2=winner%2) desc,value,seat)::integer place from hands
 ), payouts as (
  select *,case when place>2 then -value when p_mode='teams' then greatest(1,case when place=1 then (pot+1)/2 else pot/2 end)
   when place=1 then first_profit else second_profit end coins from ranked
 )
 select jsonb_agg(jsonb_build_object('seat',seat,'place',place,'hand_value',value,'bet',0,
  'outcome',case when place<=2 then 'win' else 'loss' end,'coins',coins,'scored_coins',coins)||
  case when p_mode='teams' then jsonb_build_object('team',seat%2) else '{}'::jsonb end order by place) into results from payouts;
 return results;
end $$;
revoke all on function public.bf_youknow_card_coins(jsonb),public.bf_youknow_results(jsonb,text,integer) from public,anon,authenticated;

do $patch$
declare body text;anchor text;
begin
 body:=pg_get_functiondef('public.bf_mini_lobby(text,jsonb)'::regprocedure);
 anchor:=$a$if game='war' then cap:=2; end if;$a$;
 if position(anchor in body)=0 then raise exception 'Unexpected lobby rules';end if;
 body:=replace(body,anchor,anchor||$b$
    if coalesce(p_payload->>'mode','solo') not in('solo','teams') or
      (p_payload->>'mode'='teams' and (game<>'youknow' or cap<>4)) then raise exception '2v2 requires four YouKnow seats';end if;$b$);
 anchor:=$a$insert into public.bf_mini_seats(room_id,seat,user_id,username) values(rid,0,uid,uname);$a$;
 if position(anchor in body)=0 then raise exception 'Unexpected lobby create';end if;
 body:=replace(body,anchor,$b$update public.bf_mini_rooms set mode=coalesce(p_payload->>'mode','solo') where id=rid;
    $b$||anchor);
 execute body;
 body:=pg_get_functiondef('public.bf_mini_load(uuid,uuid,uuid)'::regprocedure);
 anchor:=$a$jsonb_agg(to_jsonb(s) order by seat)$a$;
 if position(anchor in body)=0 then raise exception 'Unexpected mini roster projection';end if;
 execute replace(body,anchor,$b$jsonb_agg(to_jsonb(s)||jsonb_build_object('level',
  (select p.level from public.profiles p where p.id=s.user_id),
  'team',case when r.mode='teams' then s.seat%2 else null end) order by seat)$b$);
 body:=pg_get_functiondef('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure);
 anchor:=$a$if jsonb_array_length(p_state->'results')<>r.capacity then raise exception 'Invalid results'; end if;$a$;
 if position(anchor in body)=0 then raise exception 'Unexpected result validation';end if;
 body:=replace(body,anchor,anchor||$b$
    if r.game='youknow' and r.reward_version=2 then
      p_state:=jsonb_set(p_state,'{results}',public.bf_youknow_results(p_state,r.mode,r.capacity));
      -- Real bots have no wallet; leaving forfeits gains, never an owed loss.
      p_state:=jsonb_set(p_state,'{results}',(select jsonb_agg(
       case when seat_row.is_bot or (seat_row.forfeited and (x->>'coins')::integer>0) then x||'{"coins":0}'::jsonb else x end order by ord)
       from jsonb_array_elements(p_state->'results') with ordinality d(x,ord)
       join public.bf_mini_seats seat_row on seat_row.room_id=p_room and seat_row.seat=(x->>'seat')::integer));
    end if;$b$);
 body:=replace(body,'and not is_bot and not forfeited and user_id is not null order by user_id',
  'and not is_bot and (not forfeited or (r.game=''youknow'' and r.reward_version=2)) and user_id is not null order by user_id');
 -- Profile-before-wallet order also includes forfeited players with debts.
 body:=replace(body,'where room_id=p_room and not is_bot and not forfeited)',
  'where room_id=p_room and not is_bot)');
 anchor:=$a$amount:=case when r.game='blackjack'$a$;
 if position(anchor in body)=0 then raise exception 'Unexpected coin settlement';end if;
 body:=replace(body,anchor,$b$if r.game='youknow' and r.reward_version=2 then
        insert into public.bf_wallets(user_id) values(s.user_id) on conflict do nothing;
        perform 1 from public.bf_wallets where user_id=s.user_id for update;
        amount:=greatest((result->>'coins')::integer,-(select balance from public.bf_wallets where user_id=s.user_id));
        insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
         values(s.user_id,'mini-result:'||p_room,'minigame',amount,
          jsonb_build_object('room_id',p_room,'game',r.game,'outcome',outcome,'place',result->'place',
           'hand_value',result->'hand_value','scored_coins',result->'scored_coins','mode',r.mode));
        update public.bf_wallets set balance=balance+amount,updated_at=clock_timestamp() where user_id=s.user_id;
        p_state:=jsonb_set(p_state,'{results}',(select jsonb_agg(case when (x->>'seat')::integer=s.seat then
          x||jsonb_build_object('coins',amount) else x end order by ord)
          from jsonb_array_elements(p_state->'results') with ordinality d(x,ord)));
      else
      $b$||anchor);
 anchor:=$a$jsonb_build_object('room_id',p_room,'game',r.game,'outcome',outcome,'bet',s.bet)); end if;$a$;
 if position(anchor in body)=0 then raise exception 'Unexpected legacy settlement';end if;
 body:=replace(body,anchor,anchor||' end if;');
 execute body;
end $patch$;
notify pgrst,'reload schema';
commit;
