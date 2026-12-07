begin;

-- The game engine resolves the 60-turn limit by remaining hand value rather
-- than by an empty hand. Keep the database's authoritative payouts aligned.
create or replace function public.bf_youknow_results(p_state jsonb,p_mode text,p_capacity integer) returns jsonb
language plpgsql set search_path=public,pg_temp as $$
declare winner integer;results jsonb;first_profit integer;second_profit integer;pot integer;empty_hands integer;
begin
 if p_mode not in('solo','teams') or p_capacity not in(2,4) or (p_mode='teams' and p_capacity<>4)
  or jsonb_array_length(p_state->'players')<>p_capacity then raise exception 'Invalid YouKnow roster';end if;
 if (select count(distinct (p->>'seat')::integer) from jsonb_array_elements(p_state->'players') p
  where (p->>'seat')::integer between 0 and p_capacity-1)<>p_capacity then raise exception 'Invalid YouKnow seats';end if;

 select count(*) into empty_hands from jsonb_array_elements(p_state->'players') p
 where jsonb_array_length(p->'hand')=0;
 if empty_hands=1 then
  select (p->>'seat')::integer into winner from jsonb_array_elements(p_state->'players') p
  where jsonb_array_length(p->'hand')=0;
 elsif empty_hands=0 and p_state->>'end_reason'='turn_limit' then
  if p_mode='teams' then
   with hands as (
    select (p->>'seat')::integer seat,
     coalesce((select sum(public.bf_youknow_card_coins(c)) from jsonb_array_elements(p->'hand') c),0)::integer value
    from jsonb_array_elements(p_state->'players') p
   ), totals as (
    select seat,value,sum(value) over(partition by seat%2) team_value from hands
   )
   select seat into winner from totals order by team_value,seat%2,value,seat limit 1;
  else
   with hands as (
    select (p->>'seat')::integer seat,
     coalesce((select sum(public.bf_youknow_card_coins(c)) from jsonb_array_elements(p->'hand') c),0)::integer value
    from jsonb_array_elements(p_state->'players') p
   )
   select seat into winner from hands order by value,seat limit 1;
  end if;
 else
  raise exception 'YouKnow results need one empty hand or a turn-limit finish';
 end if;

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

notify pgrst,'reload schema';
commit;
