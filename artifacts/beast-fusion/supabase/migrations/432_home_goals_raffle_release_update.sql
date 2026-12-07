begin;

do $release$
declare
  highest_number integer;
  sequence_value bigint;
  sequence_called boolean;
  assigned_number integer;
begin
  if exists (
    select 1 from public.bf_announcements where update_number = 7
  ) then
    return;
  end if;

  select max(update_number) into highest_number
  from public.bf_announcements
  where update_number is not null;

  if highest_number is distinct from 6 then
    raise exception 'Expected Update #6 to be the latest numbered site update; found %', highest_number;
  end if;

  select last_value, is_called into sequence_value, sequence_called
  from public.bf_announcement_update_number_seq;

  if not sequence_called or sequence_value < highest_number then
    perform setval('public.bf_announcement_update_number_seq', highest_number, true);
  end if;

  insert into public.bf_announcements
    (id, author_id, author_name, title, body, image_path, update_number)
  values
    (
      gen_random_uuid(),
      null,
      'Beast Fusion Team',
      'Choose what stays open on Home',
      $body$Update #7 adds independent expand and collapse controls for Weekly Community Goals and Weekly Raffle on the Home page.

HOME
• Collapse either panel to make the Home page shorter, then expand it whenever you need the full details.
• Each panel remembers your choice separately in this browser. The condensed raffle still shows your ticket count and time until entries close.

Thank you for helping us improve Beast Fusion.$body$,
      null,
      nextval('public.bf_announcement_update_number_seq')::integer
    )
  returning update_number into assigned_number;

  if assigned_number <> 7 then
    raise exception 'Expected to publish Update #7, but received Update #%', assigned_number;
  end if;
end
$release$;

notify pgrst, 'reload schema';
commit;
