begin;
alter table public.bf_mini_rooms drop constraint bf_mini_rooms_reward_version_check;
alter table public.bf_mini_rooms add constraint bf_mini_rooms_reward_version_check check(reward_version in(1,2,3));
alter table public.bf_mini_rooms alter column reward_version set default 3;
create function public.bf_youknow_results_v3(p_state jsonb,p_mode text,p_capacity integer) returns jsonb
language sql set search_path=public,pg_temp as $$
 with old_results as (
  select x,ord from jsonb_array_elements(public.bf_youknow_results(p_state,p_mode,p_capacity)) with ordinality a(x,ord)
 ), payouts as (
  select x,ord,
   case when x->>'outcome'='win' then case when p_mode='teams' then 40 else 20 end else 0 end bonus,
   case when p_mode='teams' and x->>'outcome'='win' then
    (select sum((loser.x->>'hand_value')::integer)::integer from old_results loser where loser.x->>'outcome'='loss')
    else (x->>'coins')::integer end hand_payout from old_results
 )
 select jsonb_agg(x||jsonb_build_object('base_win_coins',bonus,'hand_value_coins',hand_payout,
  'coins',bonus+hand_payout,'scored_coins',bonus+hand_payout) order by ord) from payouts;
$$;
revoke all on function public.bf_youknow_results_v3(jsonb,text,integer) from public,anon,authenticated;
do $patch$
declare body text;
begin
 body:=pg_get_functiondef('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure);
 if position('public.bf_youknow_results(p_state,r.mode,r.capacity)' in body)=0 then raise exception 'Unexpected YouKnow settlement';end if;
 body:=replace(body,'r.reward_version=2','r.reward_version>=2');
 body:=replace(body,'public.bf_youknow_results(p_state,r.mode,r.capacity)',
  'case when r.reward_version>=3 then public.bf_youknow_results_v3(p_state,r.mode,r.capacity)
   else public.bf_youknow_results(p_state,r.mode,r.capacity) end');
 execute body;
end $patch$;
notify pgrst,'reload schema';
commit;
