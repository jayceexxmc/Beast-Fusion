begin;
do $fix$
declare body text;old text;replacement text;original text;
begin
 body:=pg_get_functiondef('public.bf_care_slot_action(text,jsonb)'::regprocedure);
  original:=body;
 old:=$old$select event into legacy_event from public.bf_care_receipts where user_id=uid and request_id=req;$old$;
 replacement:=$new$select receipts.event into legacy_event from public.bf_care_receipts as receipts
   where receipts.user_id=uid and receipts.request_id=req;$new$;
  if position(old in body)>0 then
    body:=replace(body,old,replacement);
  elsif position(replacement in body)=0 then
    raise exception 'Unexpected Care Den slot-action definition';
  end if;
  if body<>original then execute body;end if;
end $fix$;
notify pgrst,'reload schema';
commit;
