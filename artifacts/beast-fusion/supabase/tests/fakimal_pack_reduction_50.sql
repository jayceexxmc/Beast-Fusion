-- Run after migration 772 inside a rolled-back transaction. The runner creates
-- fakimal_odds_before before staging the migration, to verify real backfill.
do $test$
begin
  if exists(
    select 1 from fakimal_odds_before b
    join public.bf_fakimal_pack_odds o using(user_id)
    where o.denominator<>greatest(1,7777-(7777-b.denominator)*5)
  ) then raise exception 'Backfill did not multiply current earned progress by five'; end if;
  if exists(
    select 1 from fakimal_odds_before b
    left join public.bf_fakimal_odds_events e on e.user_id=b.user_id
      and e.event_key='rebalance:pack-step-50:772'
    where b.denominator<7777 and e.reduction is distinct from 4*(7777-b.denominator)
  ) then raise exception 'Backfill adjustment was not recorded correctly'; end if;
  if strpos(pg_get_functiondef('public.bf_buy_fakimal_pack(uuid,text)'::regprocedure),
    'case when p_currency=''rp'' then 100 else 50 end')=0 then
    raise exception 'Fakimal purchases must use 50, while RP claims keep 100';
  end if;
  if strpos(pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure),
    $needle$bf_fakimal_reduce_odds(uid,'rogue:'||p_request::text,50)$needle$)=0 then
    raise exception 'Rogue Run paid pack reduction must be 50';
  end if;
end
$test$;

create temporary table fakimal_pack_trigger_fixture (
  user_id uuid, request_id uuid, quantity integer
);
create trigger test_fakimal_pack_trigger after insert on fakimal_pack_trigger_fixture
for each row execute function public.bf_fakimal_track_pack_purchase();

do $test$
declare
  v_user uuid:=(select user_id from public.bf_fakimal_pack_odds limit 1);
  v_request uuid:=gen_random_uuid();
  v_event text:='test:step50:'||gen_random_uuid()::text;
  v_value integer;
begin
  if v_user is null then raise exception 'Need one existing account for rolled-back tests'; end if;
  -- Model a reset: historical earnings must not be reapplied to a new cycle.
  update public.bf_fakimal_pack_odds set denominator=7777 where user_id=v_user;
  insert into fakimal_pack_trigger_fixture values(v_user,v_request,3);
  select denominator into v_value from public.bf_fakimal_pack_odds where user_id=v_user;
  if v_value<>7627 then raise exception 'Three paid packs must reduce odds by 150'; end if;
  -- Duplicate receipt replay must not grant another reduction.
  insert into fakimal_pack_trigger_fixture values(v_user,v_request,3);
  select denominator into v_value from public.bf_fakimal_pack_odds where user_id=v_user;
  if v_value<>7627 then raise exception 'Duplicate receipt reduced odds twice'; end if;
  update public.bf_fakimal_pack_odds set denominator=25 where user_id=v_user;
  perform public.bf_fakimal_reduce_odds(v_user,v_event,50);
  select denominator into v_value from public.bf_fakimal_pack_odds where user_id=v_user;
  if v_value<>1 then raise exception 'Odds must stop at 1 in 1'; end if;
  raise notice 'Passed backfill, paid pack batch, replay, reset and minimum odds checks';
end
$test$;
