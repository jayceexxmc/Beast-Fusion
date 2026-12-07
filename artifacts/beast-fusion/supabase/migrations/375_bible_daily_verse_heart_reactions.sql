begin;
set local lock_timeout = '5s';

create table public.bf_bible_verse_reactions (
  verse_date date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (verse_date, user_id)
);

alter table public.bf_bible_verse_reactions enable row level security;
create policy bf_bible_verse_reactions_own
  on public.bf_bible_verse_reactions for select to authenticated
  using (user_id = auth.uid());
revoke all on public.bf_bible_verse_reactions from public, anon, authenticated;

create function public.bf_bible_verse_reaction_state(p_day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  today date := (current_timestamp at time zone 'America/New_York')::date;
begin
  if uid is null then
    raise exception 'Sign in to react to the daily verse';
  end if;
  if p_day is distinct from today then
    raise exception 'Reactions are available for today’s verse only';
  end if;

  return jsonb_build_object(
    'day', p_day,
    'count', (select count(*) from public.bf_bible_verse_reactions where verse_date = p_day),
    'mine', exists (
      select 1 from public.bf_bible_verse_reactions
      where verse_date = p_day and user_id = uid
    )
  );
end;
$$;

create function public.bf_bible_verse_react(p_day date, p_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  today date := (current_timestamp at time zone 'America/New_York')::date;
begin
  if uid is null then
    raise exception 'Sign in to react to the daily verse';
  end if;
  if p_active is null then
    raise exception 'Choose whether to add or remove your heart';
  end if;
  if p_day is distinct from today then
    raise exception 'Reactions are available for today’s verse only';
  end if;

  if p_active then
    insert into public.bf_bible_verse_reactions(verse_date, user_id)
    values (p_day, uid)
    on conflict (verse_date, user_id) do nothing;
  else
    delete from public.bf_bible_verse_reactions
    where verse_date = p_day and user_id = uid;
  end if;

  return public.bf_bible_verse_reaction_state(p_day);
end;
$$;

revoke all on function public.bf_bible_verse_reaction_state(date),
  public.bf_bible_verse_react(date, boolean) from public, anon, authenticated;
grant execute on function public.bf_bible_verse_reaction_state(date),
  public.bf_bible_verse_react(date, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
