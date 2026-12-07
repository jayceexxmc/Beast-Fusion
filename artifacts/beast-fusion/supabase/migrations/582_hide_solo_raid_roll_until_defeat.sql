begin;

do $patch$
declare body text;old_text text;new_text text;occurrences integer;
begin
 body:=pg_get_functiondef('public.bf_solo_raid_state()'::regprocedure);
 old_text:='''coin_percent'',d.coin_percent,''created_at'',d.created_at,''last_tick_at'',d.last_tick_at';
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences=1 then
  new_text:='''coin_percent'',case when d.status=''defeated'' then d.coin_percent else null end,''created_at'',d.created_at,''last_tick_at'',d.last_tick_at';
  body:=replace(body,old_text,new_text);
 elsif occurrences<>0 then
  raise exception 'Unexpected active Solo Raid reward roll projection: % matches',occurrences;
 end if;

 old_text:='''coin_percent'',d.coin_percent,''created_at'',d.created_at,''completed_at'',d.completed_at';
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences=1 then
  new_text:='''coin_percent'',case when d.status=''defeated'' then d.coin_percent else null end,''created_at'',d.created_at,''completed_at'',d.completed_at';
  body:=replace(body,old_text,new_text);
 elsif occurrences<>0 then
  raise exception 'Unexpected Solo Raid history reward roll projection: % matches',occurrences;
 end if;

 if position('''coin_percent'',case when d.status=''defeated'' then d.coin_percent else null end' in body)=0 then
  raise exception 'Solo Raid state does not protect the reward roll until defeat';
 end if;
 execute body;
end
$patch$;

notify pgrst,'reload schema';
commit;
