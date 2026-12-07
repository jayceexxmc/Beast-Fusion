begin;

alter table public.bf_room_raid_ticks
  add column if not exists critical_hits integer not null default 0;
alter table public.bf_solo_raid_ticks
  add column if not exists critical_hits integer not null default 0;

do $patch$
declare
  body text;
  old_text text;
  new_text text;
  occurrences integer;
begin
  body:=pg_get_functiondef('public.bf_room_raid_advance()'::regprocedure);
  if position('critical_roll:=random()' in body)=0 then
    old_text:='critical_chance double precision;base_damage bigint;';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Room Raid critical declarations: % matches',occurrences; end if;
    new_text:='critical_chance double precision;critical_roll double precision;critical_hits integer;base_damage bigint;';
    body:=replace(body,old_text,new_text);

    old_text:='base_damage:=0;';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Room Raid damage initialization: % matches',occurrences; end if;
    body:=replace(body,old_text,'base_damage:=0;critical_hits:=0;');

    old_text:='base_damage:=base_damage';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Room Raid per-tap damage expression: % matches',occurrences; end if;
    new_text:=$new$critical_roll:=random();
     if critical_roll<critical_chance then critical_hits:=critical_hits+1;end if;
     base_damage:=base_damage$new$;
    body:=replace(body,old_text,new_text);

    old_text:='random()<critical_chance then 2 else 1 end';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Room Raid critical multiplier: % matches',occurrences; end if;
    body:=replace(body,old_text,'critical_roll<critical_chance then 2 else 1 end');

    old_text:='insert into public.bf_room_raid_ticks values(';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Room Raid tick insert: % matches',occurrences; end if;
    new_text:='insert into public.bf_room_raid_ticks(room_id,user_id,tick_at,pet,manual_taps,auto_taps,damage,critical_hits) values(';
    body:=replace(body,old_text,new_text);
    old_text:='values(r.id,m.user_id,tick,m.historical_pet,manual,automatic,amount);';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Room Raid tick values: % matches',occurrences; end if;
    body:=replace(body,old_text,'values(r.id,m.user_id,tick,m.historical_pet,manual,automatic,amount,critical_hits);');
    if position('critical_hits)' in body)=0 then raise exception 'Room Raid critical count is not recorded'; end if;
    execute body;
  end if;

  body:=pg_get_functiondef('public.bf_room_raid_state(uuid)'::regprocedure);
  if position('latest_critical' in body)=0 then
    old_text:=$old$select x into mine from jsonb_array_elements(members)x where x->>'user_id'=uid::text;$old$;
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Room Raid state member selection: % matches',occurrences; end if;
    new_text:=$new$select x into mine from jsonb_array_elements(members)x where x->>'user_id'=uid::text;
  if mine is not null then
   mine:=mine||jsonb_build_object('latest_critical',(select jsonb_build_object(
    'id',t.tick_at::text,'tick_at',t.tick_at,'damage',t.damage,'critical_hits',t.critical_hits)
    from public.bf_room_raid_ticks t where t.room_id=r.id and t.user_id=uid and t.critical_hits>0
    order by t.tick_at desc limit 1));
  end if;$new$;
    body:=replace(body,old_text,new_text);
    execute body;
  end if;

  body:=pg_get_functiondef('public.bf_solo_raid_manual_tap(jsonb)'::regprocedure);
  if position('critical_roll:=random()' in body)=0 then
    old_text:='tap_count integer;tap_index integer;luck_points bigint;critical_chance double precision;';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Solo Raid manual tap declarations: % matches',occurrences; end if;
    new_text:='tap_count integer;tap_index integer;luck_points bigint;critical_chance double precision;critical_roll double precision;critical_hits integer:=0;';
    body:=replace(body,old_text,new_text);

    old_text:='raw_damage:=raw_damage+';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Solo Raid per-tap damage expression: % matches',occurrences; end if;
    new_text:=$new$critical_roll:=random();
   if critical_roll<critical_chance then critical_hits:=critical_hits+1;end if;
   raw_damage:=raw_damage+$new$;
    body:=replace(body,old_text,new_text);

    old_text:='random()<critical_chance then 2 else 1 end';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Solo Raid critical multiplier: % matches',occurrences; end if;
    body:=replace(body,old_text,'critical_roll<critical_chance then 2 else 1 end');

    old_text:=$old$'damage',0,'damage_per_tap',0,'total_damage',den.total_damage$old$;
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Solo Raid defeated response: % matches',occurrences; end if;
    body:=replace(body,old_text,$new$'damage',0,'critical_hits',0,'damage_per_tap',0,'total_damage',den.total_damage$new$);
    old_text:=$old$'damage',damage_applied,'damage_per_tap',per_tap_damage,'total_damage',den.total_damage$old$;
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Solo Raid tap response: % matches',occurrences; end if;
    body:=replace(body,old_text,$new$'damage',damage_applied,'critical_hits',critical_hits,'damage_per_tap',per_tap_damage,'total_damage',den.total_damage$new$);
    if position('critical_hits' in body)=0 then raise exception 'Solo Raid critical count is not returned'; end if;
    execute body;
  end if;

  body:=pg_get_functiondef('public.bf_solo_raid_advance(uuid)'::regprocedure);
  if position('critical_roll:=random()' in body)=0 then
    old_text:='critical_chance double precision;raw_damage numeric;';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Solo Raid hourly declarations: % matches',occurrences; end if;
    body:=replace(body,old_text,'critical_chance double precision;critical_roll double precision;critical_hits integer;raw_damage numeric;');

    old_text:='raw_damage:=0;';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Solo Raid hourly damage initialization: % matches',occurrences; end if;
    body:=replace(body,old_text,'critical_hits:=0;raw_damage:=0;');

    old_text:='raw_damage:=raw_damage+';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Solo Raid hourly per-tap damage expression: % matches',occurrences; end if;
    new_text:=$new$critical_roll:=random();
      if critical_roll<critical_chance then critical_hits:=critical_hits+1;end if;
      raw_damage:=raw_damage+$new$;
    body:=replace(body,old_text,new_text);

    old_text:='random()<critical_chance then 2 else 1 end';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Solo Raid hourly critical multiplier: % matches',occurrences; end if;
    body:=replace(body,old_text,'critical_roll<critical_chance then 2 else 1 end');

    old_text:='insert into public.bf_solo_raid_ticks(den_id,card_id,tick_at,pet,automatic_taps,damage)';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Solo Raid hourly tick insert: % matches',occurrences; end if;
    body:=replace(body,old_text,'insert into public.bf_solo_raid_ticks(den_id,card_id,tick_at,pet,automatic_taps,damage,critical_hits)');
    old_text:='values(d.id,member.card_id,tick,pet_value,taps,actual_damage)';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Solo Raid hourly tick values: % matches',occurrences; end if;
    body:=replace(body,old_text,'values(d.id,member.card_id,tick,pet_value,taps,actual_damage,critical_hits)');
    execute body;
  end if;

  body:=pg_get_functiondef('public.bf_solo_raid_state()'::regprocedure);
  if position('latest_critical' in body)=0 then
    old_text:=$old$return jsonb_build_object('active_den',active_value,'pets',pet_list,'history',history_value,$old$;
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Solo Raid state response: % matches',occurrences; end if;
    new_text:=$new$return jsonb_build_object('active_den',active_value,'latest_critical',
   (select jsonb_build_object('id',q.den_id::text||':'||q.tick_at::text,'tick_at',q.tick_at,
    'damage',q.damage,'critical_hits',q.critical_hits)
    from (select t.den_id,t.tick_at,sum(t.damage)::bigint damage,sum(t.critical_hits)::integer critical_hits
     from public.bf_solo_raid_ticks t join public.bf_solo_raid_dens d on d.id=t.den_id
     where d.user_id=uid and t.critical_hits>0 and t.damage>0
     group by t.den_id,t.tick_at order by t.tick_at desc limit 1)q),
   'pets',pet_list,'history',history_value,$new$;
    body:=replace(body,old_text,new_text);
    execute body;
  end if;
end
$patch$;

notify pgrst,'reload schema';
commit;
