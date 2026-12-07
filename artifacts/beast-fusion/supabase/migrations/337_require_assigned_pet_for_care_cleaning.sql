begin;

do $patch$
declare
 body text:=pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
 old_anchor text:='if p_action=''clean'' then';
 guard_anchor text:='if p_action=''clean'' and a.card_id is not null and not exists(';
 guard_text text:=
  'if p_action=''clean'' and a.card_id is not null and not exists('
  ||chr(10)||'   select 1 from public.bf_care_pet_slots s'
  ||chr(10)||'   join public.cards owned on owned.id=s.card_id'
  ||chr(10)||'   where s.user_id=uid and s.card_id=a.card_id'
  ||chr(10)||'    and owned.owner_id=uid and owned.copies>0 and owned.category in(''Animal'',''Fusion'')'
  ||chr(10)||'  ) then raise exception ''Choose a pet assigned to one of your Care Den slots'';end if;'
  ||chr(10);
begin
 if position(guard_anchor in lower(body))>0 then
  null;
 elsif (length(body)-length(replace(lower(body),old_anchor,'')))/length(old_anchor)=1 then
  body:=replace(body,old_anchor,guard_text||old_anchor);
  execute body;
 else
  raise exception 'Unexpected Care Den clean action; expected exactly one clean branch';
 end if;
end
$patch$;

notify pgrst,'reload schema';
commit;
