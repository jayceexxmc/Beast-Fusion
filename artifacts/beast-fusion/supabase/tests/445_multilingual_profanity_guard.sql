do $$
begin
  if not public.bf_contains_known_profanity('FUCK') then
    raise exception 'English profanity fallback failed';
  end if;
  if not public.bf_contains_known_profanity('sh1t') then
    raise exception 'Leetspeak profanity fallback failed';
  end if;
  if not public.bf_contains_known_profanity('mierda') then
    raise exception 'Spanish profanity fallback failed';
  end if;
  if not public.bf_contains_known_profanity('¡Qué mierda!') then
    raise exception 'Punctuation and accent normalization failed';
  end if;
  if not public.bf_contains_known_profanity('сука') then
    raise exception 'Cyrillic profanity fallback failed';
  end if;
  if public.bf_contains_known_profanity('class assignment') then
    raise exception 'Harmless compound was falsely blocked';
  end if;
  if public.bf_contains_known_profanity('cockatoo') then
    raise exception 'Harmless animal name was falsely blocked';
  end if;
end;
$$;

begin;
create temporary table profanity_guard_fixture (username text);
create trigger profanity_guard_fixture_trigger
  before insert or update on profanity_guard_fixture
  for each row execute function public.bf_profanity_column_guard('username');

do $$
begin
  begin
    insert into profanity_guard_fixture(username) values ('fuuuuck');
    raise exception 'Expected the profanity trigger to reject the row';
  exception
    when sqlstate '22023' then null;
  end;

  insert into profanity_guard_fixture(username) values ('Ranger Meadow');
end;
$$;
rollback;
