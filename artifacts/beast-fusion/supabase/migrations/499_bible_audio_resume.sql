begin;

create table if not exists public.bf_bible_audio_positions (
  user_id uuid not null references public.profiles(id) on delete cascade,
  book_id text not null check (length(book_id) between 1 and 40),
  chapter integer not null check (chapter between 1 and 200),
  verse integer not null check (verse between 1 and 500),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, book_id, chapter)
);

alter table public.bf_bible_audio_positions enable row level security;
revoke all on public.bf_bible_audio_positions from public, anon, authenticated;

create or replace function public.bf_bible_audio_position(
  p_user uuid,
  p_book text,
  p_chapter integer
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved public.bf_bible_audio_positions;
begin
  if p_user is null or p_book is null or length(p_book) not between 1 and 40
     or p_chapter is null or p_chapter not between 1 and 200 then
    raise exception 'Choose a valid Bible chapter';
  end if;

  select * into saved
  from public.bf_bible_audio_positions
  where user_id = p_user and book_id = p_book and chapter = p_chapter;

  return jsonb_build_object(
    'book_id', p_book,
    'chapter', p_chapter,
    'verse', saved.verse,
    'updated_at', saved.updated_at
  );
end;
$$;

create or replace function public.bf_bible_audio_position_save(
  p_user uuid,
  p_book text,
  p_chapter integer,
  p_verse integer
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_user is null or p_book is null or length(p_book) not between 1 and 40
     or p_chapter is null or p_chapter not between 1 and 200
     or (p_verse is not null and p_verse not between 1 and 500) then
    raise exception 'Choose a valid Bible audio position';
  end if;

  if p_verse is null then
    delete from public.bf_bible_audio_positions
    where user_id = p_user and book_id = p_book and chapter = p_chapter;
  else
    insert into public.bf_bible_audio_positions(user_id, book_id, chapter, verse)
    values (p_user, p_book, p_chapter, p_verse)
    on conflict (user_id, book_id, chapter)
    do update set verse = excluded.verse, updated_at = clock_timestamp();
  end if;

  return public.bf_bible_audio_position(p_user, p_book, p_chapter);
end;
$$;

revoke all on function public.bf_bible_audio_position(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.bf_bible_audio_position_save(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.bf_bible_audio_position(uuid, text, integer) to service_role;
grant execute on function public.bf_bible_audio_position_save(uuid, text, integer, integer) to service_role;

commit;
