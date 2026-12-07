begin;

create or replace function public.bf_care_playpen_training_bonus_percent(p_points bigint)
returns numeric
language sql
immutable
set search_path=public,pg_temp
as $function$
  select greatest(0::bigint,coalesce(p_points,0))::numeric * 0.1::numeric
$function$;

revoke all on function public.bf_care_playpen_training_bonus_percent(bigint)
  from public,anon,authenticated,service_role;

do $training_result$
declare
  body text;
  old_text text;
  new_text text;
  occurrences integer;
begin
  body:=pg_get_functiondef('public.bf_care_playpen_training(text,jsonb)'::regprocedure);
  old_text:='    ''card_id'',requested_card,'||chr(10)||'    ''level'',companion.level,';
  new_text:='    ''card_id'',requested_card,'||chr(10)
    ||'    ''training_gain_percent'',public.bf_care_playpen_training_bonus_percent(1),'||chr(10)
    ||'    ''level'',companion.level,';

  if position('training_gain_percent' in body)=0 then
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then
      raise exception 'Unexpected Playpen training result shape: % matches',occurrences;
    end if;
    body:=replace(body,old_text,new_text);
  elsif position('bf_care_playpen_training_bonus_percent(1)' in body)=0 then
    raise exception 'Playpen training result contains an unexpected gain rate';
  end if;
  execute body;
end
$training_result$;

do $decathlon_gain$
declare
  body text;
  old_text text;
  new_text text;
  occurrences integer;
begin
  body:=pg_get_functiondef('public.bf_care_decathlon(text,jsonb)'::regprocedure);

  old_text:='(stat_points+greatest(0,bot_row.luck_points))*0.0001';
  new_text:='public.bf_care_playpen_training_bonus_percent(stat_points+greatest(0,bot_row.luck_points))/100.0';
  if position(new_text in body)=0 then
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then
      raise exception 'Unexpected Decathlon rival training formula: % matches',occurrences;
    end if;
    body:=replace(body,old_text,new_text);
  end if;

  old_text:='(greatest(0,stat_points)+greatest(0,luck_value))*0.0001';
  new_text:='public.bf_care_playpen_training_bonus_percent(greatest(0,stat_points)+greatest(0,luck_value))/100.0';
  if position(new_text in body)=0 then
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then
      raise exception 'Unexpected Decathlon player training formula: % matches',occurrences;
    end if;
    body:=replace(body,old_text,new_text);
  end if;

  if (length(body)-length(replace(body,'bf_care_playpen_training_bonus_percent','')))
      /length('bf_care_playpen_training_bonus_percent')<>2 then
    raise exception 'Decathlon training gain was not updated for both rivals and players';
  end if;
  execute body;
end
$decathlon_gain$;

notify pgrst,'reload schema';
commit;
