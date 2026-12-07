\set ON_ERROR_STOP on
begin;
do $test$
declare
  settle_definition text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into settle_definition;

  if position('if b.boss then bonus_rp:=bonus_rp+50; end if;' in settle_definition)=0
    or position('coin_reward:=case when b.boss then 1300 else 200 end;' in settle_definition)=0
    or position('perform public.bf_roguelite_award_points(r.id,bonus_rp' in settle_definition)=0 then
    raise exception 'Boss victories must award +50 RP and +300 coins through the existing one-time settlement path.';
  end if;
end
$test$;
rollback;
