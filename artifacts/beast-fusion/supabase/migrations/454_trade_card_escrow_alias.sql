begin;

do $patch$
declare body text;old text;new text;
begin
 body:=pg_get_functiondef('public.bf_trade_hold_bundle(uuid,jsonb,uuid,uuid,boolean)'::regprocedure);
 old:=$a$from public.bf_card_grades grade_copy where grade_copy.card_id=c.id and grade_copy.owner_id=uid$a$;
 new:=$b$from public.bf_card_grades trade_grade_count where trade_grade_count.card_id=c.id and trade_grade_count.owner_id=uid$b$;
 if position(old in body)=0 then
  if position('from public.bf_card_grades trade_grade_count where trade_grade_count.card_id=c.id' in body)>0 then
   raise notice 'Card-escrow grade-count alias is already corrected';
  else
   raise exception 'Unexpected card-escrow grade-count query';
  end if;
 else
  body:=replace(body,old,new);
  execute body;
 end if;
end
$patch$;

commit;
