begin;

do $test$
declare body text;guard_count integer;
begin
 body:=pg_get_functiondef('public.bf_solo_raid_state()'::regprocedure);
 guard_count:=(length(body)-length(replace(body,'''coin_percent'',case when d.status=''defeated'' then d.coin_percent else null end','')))
  /length('''coin_percent'',case when d.status=''defeated'' then d.coin_percent else null end');
 if guard_count<>2 then
  raise exception 'Solo Raid state must hide the coin percentage for active and abandoned dens; found % protected projections',guard_count;
 end if;
end
$test$;

rollback;
