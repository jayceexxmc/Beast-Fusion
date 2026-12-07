begin;

do $migration$
declare
  rule_rows integer;
  updated_rows integer;
  previous_body text;
  corrected_body text;
  announcement_id uuid;
begin
  select count(*) into rule_rows from public.bf_economy_rules where hourly=100;
  if rule_rows<>1 then
    raise exception 'Expected exactly one economy rules row with the 100-coin hourly stipend; found %',rule_rows;
  end if;

  update public.bf_economy_rules set daily=1000;
  get diagnostics updated_rows=row_count;
  if updated_rows<>1 then
    raise exception 'Expected to update exactly one economy rules row; updated %',updated_rows;
  end if;

  select id,body into strict announcement_id,previous_body
  from public.bf_announcements where update_number=5 for update;
  if position('Regular hourly stipend is 100 coins and the daily stipend is 1,000 coins.' in previous_body)>0 then
    corrected_body:=previous_body;
  else
    if position('Regular hourly and daily claims now award 100 coins each.' in previous_body)=0 then
      raise exception 'Could not locate the current stipend wording in Update Log 5';
    end if;
    corrected_body:=replace(previous_body,
      'Regular hourly and daily claims now award 100 coins each.',
      'Regular hourly stipend is 100 coins and the daily stipend is 1,000 coins.');
  end if;
  update public.bf_announcements
  set body=corrected_body,updated_at=clock_timestamp()
  where id=announcement_id and body is distinct from corrected_body;
end
$migration$;

notify pgrst, 'reload schema';
commit;
