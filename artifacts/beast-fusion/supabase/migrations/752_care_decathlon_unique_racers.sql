begin;
set local lock_timeout='5s';

do $patch$
declare
  body text;
  anchor text;
  replacement text;
begin
  body:=pg_get_functiondef('public.bf_care_decathlon(text,jsonb)'::regprocedure);

  anchor:=$anchor$
        from public.bf_care_pet_slots slot
        join public.cards c on c.id=slot.card_id and c.owner_id=slot.user_id
        left join public.bf_care_pet_training t on t.user_id=slot.user_id and t.card_id=slot.card_id
        where c.copies>0 and c.category in('Animal','Fusion')
        order by case when slot.card_id=requested_card then 1 when slot.user_id=uid then 2 else 0 end,random()
        limit 1;
$anchor$;
  replacement:=$replacement$
        from public.bf_care_pet_slots slot
        join public.cards c on c.id=slot.card_id and c.owner_id=slot.user_id
        left join public.bf_care_pet_training t on t.user_id=slot.user_id and t.card_id=slot.card_id
        where c.copies>0 and c.category in('Animal','Fusion')
          and not exists(
            select 1
            from public.bf_care_decathlon_racers used
            where used.event_id=event_row.id and used.source_card_id=slot.card_id
          )
        order by case when slot.card_id=requested_card then 1 when slot.user_id=uid then 2 else 0 end,random()
        limit 1;
$replacement$;
  if position('used.source_card_id=slot.card_id' in body)=0 then
    if position(anchor in body)=0
      or length(body)-length(replace(body,anchor,''))<>length(anchor) then
      raise exception 'Could not uniquely locate Decathlon competitor selection';
    end if;
    body:=replace(body,anchor,replacement);
  end if;

  anchor:=$anchor$
      select r.* into racer_row
      from public.bf_care_decathlon_racers r
      where r.event_id=event_row.id and r.is_bot
      order by r.lane_number
      limit 1
      for update;
      if not found then
$anchor$;
  replacement:=$replacement$
      select r.* into racer_row
      from public.bf_care_decathlon_racers r
      where r.event_id=event_row.id and r.is_bot
      order by case when r.source_card_id=requested_card then 0 else 1 end,r.lane_number
      limit 1
      for update;
      if not found then
$replacement$;
  if position(anchor in body)>0 then
    if length(body)-length(replace(body,anchor,''))<>length(anchor) then
      raise exception 'Could not uniquely locate Decathlon lane replacement';
    end if;
    body:=replace(body,anchor,replacement);
  end if;

  anchor:=$anchor$
      select r.* into racer_row
      from public.bf_care_decathlon_racers r
      where r.event_id=event_row.id and r.is_bot
      order by r.lane_number
      limit 1
      for update;
    end if;

    if not found then raise exception 'Could not reserve a Decathlon lane';end if;
$anchor$;
  replacement:=$replacement$
      select r.* into racer_row
      from public.bf_care_decathlon_racers r
      where r.event_id=event_row.id and r.is_bot
      order by case when r.source_card_id=requested_card then 0 else 1 end,r.lane_number
      limit 1
      for update;
    end if;

    if not found then raise exception 'Could not reserve a Decathlon lane';end if;
$replacement$;
  if position(anchor in body)>0 then
    if length(body)-length(replace(body,anchor,''))<>length(anchor) then
      raise exception 'Could not uniquely locate the newly-created Decathlon lane';
    end if;
    body:=replace(body,anchor,replacement);
  end if;

  if length(body)-length(replace(body,'order by case when r.source_card_id=requested_card then 0 else 1 end,r.lane_number',''))<>
     2*length('order by case when r.source_card_id=requested_card then 0 else 1 end,r.lane_number') then
    raise exception 'Decathlon lane selection must prefer the requested pet in both join paths';
  end if;

  anchor:=$anchor$coalesce(bot_snapshot->>'name','Pet')||' · AI '||lane_value::text$anchor$;
  replacement:=$replacement$coalesce(nullif(trim(bot_snapshot->>'name'),''),'Pet')$replacement$;
  if position(anchor in body)>0 then
    if length(body)-length(replace(body,anchor,''))<>length(anchor) then
      raise exception 'Could not uniquely locate generated Decathlon racer name';
    end if;
    body:=replace(body,anchor,replacement);
  end if;
  if position(replacement in body)=0 then
    raise exception 'Generated Decathlon racer name must not add an AI number';
  end if;

  anchor:=$anchor$else scored.owner_pet_nickname || case when scored.is_bot then ' · AI ' || scored.lane_number::text else '' end$anchor$;
  replacement:=$replacement$else scored.owner_pet_nickname$replacement$;
  if position(anchor in body)>0 then
    if length(body)-length(replace(body,anchor,''))<>length(anchor) then
      raise exception 'Could not uniquely locate Decathlon nickname formatting';
    end if;
    body:=replace(body,anchor,replacement);
  end if;
  if position('scored.owner_pet_nickname || case when scored.is_bot' in body)>0 then
    raise exception 'Visible Decathlon names must not add an AI number';
  end if;

  execute body||';';
end
$patch$;

-- Remove the old generated suffix from existing bot names without changing player names.
update public.bf_care_decathlon_racers
set runner_name=regexp_replace(runner_name,' · AI [0-9]+$','')
where is_bot and runner_name ~ ' · AI [0-9]+$';

notify pgrst,'reload schema';
commit;
