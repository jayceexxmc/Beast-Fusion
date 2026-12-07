begin;

alter table public.bf_profile_favorites
  drop constraint if exists bf_profile_favorites_slot_check;
alter table public.bf_profile_favorites
  add constraint bf_profile_favorites_slot_check check (slot between 1 and 20);

create table public.bf_bible_verse_favorites (
  user_id uuid not null references public.profiles(id) on delete cascade,
  book_id text not null check (book_id ~ '^[A-Z0-9]{3}$'),
  book_name text not null check (length(book_name) between 1 and 40),
  chapter integer not null check (chapter between 1 and 150),
  verse integer not null check (verse between 1 and 200),
  verse_text text not null check (length(verse_text) between 1 and 4000),
  translation text not null default 'World English Bible (WEB)'
    check (translation = 'World English Bible (WEB)'),
  created_at timestamptz not null default now(),
  primary key (user_id, book_id, chapter, verse)
);
alter table public.bf_bible_verse_favorites enable row level security;
revoke all on public.bf_bible_verse_favorites from public, anon, authenticated;
grant all on public.bf_bible_verse_favorites to service_role;

create or replace function public.bf_profile_notes_state() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();fusion_count bigint;mythical_count bigint;variant_count bigint;
begin
 if uid is null then raise exception 'Sign in to view your field notes';end if;
 select count(*) filter(where kind='fusion'),count(*) filter(where kind='mythical')
 into fusion_count,mythical_count from public.bf_discoveries where founder_id=uid;
 select count(*) into variant_count from public.bf_card_variants where founder_id=uid;
 return jsonb_build_object(
  'favorite_ids',(select coalesce(jsonb_agg(f.card_id order by f.slot),'[]') from public.bf_profile_favorites f
   join public.cards c on c.id=f.card_id and c.owner_id=uid and c.copies>0 where f.user_id=uid),
  'favorite_verses',(select coalesce(jsonb_agg(jsonb_build_object(
    'book_id',f.book_id,'book_name',f.book_name,'chapter',f.chapter,'verse',f.verse,
    'text',f.verse_text,'translation',f.translation,'created_at',f.created_at
   ) order by f.created_at desc,f.book_id,f.chapter,f.verse),'[]')
   from public.bf_bible_verse_favorites f where f.user_id=uid),
  'coins_earned',(select coalesce(sum(amount),0) from public.bf_coin_events where user_id=uid and amount>0),
  'first_discoveries',fusion_count+mythical_count+variant_count,
  'discoveries',jsonb_build_object('fusions',fusion_count,'mythicals',mythical_count,'variants',variant_count));
end $$;

create or replace function public.bf_profile_favorite(p_card uuid,p_enabled boolean) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();free_slot smallint;
begin
 if uid is null then raise exception 'Sign in to select favorites';end if;
 if p_enabled is null then raise exception 'Specify whether to add or remove a favorite';end if;
 perform 1 from public.profiles where id=uid for update;
 if not found then raise exception 'Initialize your profile first';end if;
 if p_enabled then
  perform 1 from public.cards where id=p_card and owner_id=uid and copies>0 for share;
  if not found then raise exception 'Only owned cards can be favorites';end if;
  if not exists(select 1 from public.bf_profile_favorites where user_id=uid and card_id=p_card) then
   select s::smallint into free_slot from generate_series(1,20)s where not exists(
    select 1 from public.bf_profile_favorites f where f.user_id=uid and f.slot=s) order by s limit 1;
   if free_slot is null then raise exception 'Your 20 favorite slots are full. Remove a favorite first.';end if;
   insert into public.bf_profile_favorites values(uid,p_card,free_slot);
  end if;
 else delete from public.bf_profile_favorites where user_id=uid and card_id=p_card;
 end if;
 return public.bf_profile_notes_state();
end $$;

create or replace function public.bf_bible_favorite_verse(
  p_user uuid,p_book_id text,p_book_name text,p_chapter integer,p_verse integer,p_text text,p_enabled boolean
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
   or p_enabled is null then
  raise exception 'Choose a valid WEB verse to save or remove';
 end if;
 perform 1 from public.profiles where id=p_user for update;
 if p_enabled then
  insert into public.bf_bible_verse_favorites(user_id,book_id,book_name,chapter,verse,verse_text)
   values(p_user,p_book_id,p_book_name,p_chapter,p_verse,p_text)
   on conflict(user_id,book_id,chapter,verse) do update
    set book_name=excluded.book_name,verse_text=excluded.verse_text,created_at=clock_timestamp();
 else
  delete from public.bf_bible_verse_favorites
   where user_id=p_user and book_id=p_book_id and chapter=p_chapter and verse=p_verse;
 end if;
 return jsonb_build_object('favorite_verses',(select coalesce(jsonb_agg(jsonb_build_object(
   'book_id',f.book_id,'book_name',f.book_name,'chapter',f.chapter,'verse',f.verse,
   'text',f.verse_text,'translation',f.translation,'created_at',f.created_at
  ) order by f.created_at desc,f.book_id,f.chapter,f.verse),'[]')
  from public.bf_bible_verse_favorites f where f.user_id=p_user));
end $$;

revoke all on function public.bf_bible_favorite_verse(uuid,text,text,integer,integer,text,boolean) from public,anon,authenticated;
grant execute on function public.bf_bible_favorite_verse(uuid,text,text,integer,integer,text,boolean) to service_role;
revoke all on function public.bf_profile_notes_state(),public.bf_profile_favorite(uuid,boolean) from public,anon;
grant execute on function public.bf_profile_notes_state(),public.bf_profile_favorite(uuid,boolean) to authenticated,service_role;

notify pgrst,'reload schema';
commit;
