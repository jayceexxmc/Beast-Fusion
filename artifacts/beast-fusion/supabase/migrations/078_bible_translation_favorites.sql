begin;

alter table public.bf_bible_verse_favorites
  drop constraint if exists bf_bible_verse_favorites_translation_check;
alter table public.bf_bible_verse_favorites
  add constraint bf_bible_verse_favorites_translation_check
  check (translation in ('World English Bible (WEB)', 'New International Version (NIV)'));

alter table public.bf_bible_verse_favorites
  drop constraint if exists bf_bible_verse_favorites_pkey;
alter table public.bf_bible_verse_favorites
  add constraint bf_bible_verse_favorites_pkey
  primary key (user_id, translation, book_id, chapter, verse);

drop function if exists public.bf_bible_favorite_verse(uuid,text,text,integer,integer,text,boolean);
create function public.bf_bible_favorite_verse(
  p_user uuid,p_book_id text,p_book_name text,p_chapter integer,p_verse integer,
  p_text text,p_translation text,p_enabled boolean
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_user is null or not exists(select 1 from public.profiles where id=p_user) then
  raise exception 'Initialize your profile before saving a verse';
 end if;
 if p_book_id is null or p_book_id !~ '^[A-Z0-9]{3}$'
   or p_book_name is null or length(p_book_name) not between 1 and 40
   or p_chapter is null or p_chapter not between 1 and 150
   or p_verse is null or p_verse not between 1 and 200
   or p_text is null or length(p_text) not between 1 and 4000
   or p_translation is null
   or p_translation not in ('World English Bible (WEB)', 'New International Version (NIV)')
   or p_enabled is null then
  raise exception 'Choose a valid Bible verse to save or remove';
 end if;
 perform 1 from public.profiles where id=p_user for update;
 if p_enabled then
  insert into public.bf_bible_verse_favorites(user_id,book_id,book_name,chapter,verse,verse_text,translation)
   values(p_user,p_book_id,p_book_name,p_chapter,p_verse,p_text,p_translation)
   on conflict(user_id,translation,book_id,chapter,verse) do update
    set book_name=excluded.book_name,verse_text=excluded.verse_text,created_at=clock_timestamp();
 else
  delete from public.bf_bible_verse_favorites
   where user_id=p_user and translation=p_translation and book_id=p_book_id
     and chapter=p_chapter and verse=p_verse;
 end if;
 return jsonb_build_object('favorite_verses',(select coalesce(jsonb_agg(jsonb_build_object(
   'book_id',f.book_id,'book_name',f.book_name,'chapter',f.chapter,'verse',f.verse,
   'text',f.verse_text,'translation',f.translation,'created_at',f.created_at
  ) order by f.created_at desc,f.book_id,f.chapter,f.verse,f.translation),'[]')
  from public.bf_bible_verse_favorites f where f.user_id=p_user));
end $$;

revoke all on function public.bf_bible_favorite_verse(uuid,text,text,integer,integer,text,text,boolean) from public,anon,authenticated;
grant execute on function public.bf_bible_favorite_verse(uuid,text,text,integer,integer,text,text,boolean) to service_role;

notify pgrst,'reload schema';
commit;
