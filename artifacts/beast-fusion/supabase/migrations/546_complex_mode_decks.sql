begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

create table if not exists public.bf_complex_decks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 48),
  card_ids uuid[] not null check (cardinality(card_ids)=16),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.bf_complex_decks enable row level security;
drop policy if exists bf_complex_decks_owner_read on public.bf_complex_decks;
create policy bf_complex_decks_owner_read on public.bf_complex_decks
  for select to authenticated using(owner_id=auth.uid());
revoke all on public.bf_complex_decks from public,anon,authenticated;
grant select on public.bf_complex_decks to authenticated;

create or replace function public.bf_complex_deck_save(
  p_deck_id uuid,
  p_name text,
  p_card_ids uuid[]
) returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  uid uuid:=auth.uid();
  clean_name text:=btrim(coalesce(p_name,''));
  saved public.bf_complex_decks%rowtype;
  over_limit boolean;
begin
  if uid is null then raise exception 'Sign in to save a Complex Mode deck'; end if;
  if char_length(clean_name) not between 1 and 48 then
    raise exception 'Deck names must be 1 to 48 characters';
  end if;
  if p_card_ids is null or cardinality(p_card_ids)<>16 then
    raise exception 'A Complex Mode deck must contain exactly 16 cards';
  end if;

  if exists (
    select 1
    from unnest(p_card_ids) selected(card_id)
    group by selected.card_id
    having count(*) > coalesce((
      select c.copies
      from public.cards c
      where c.id=selected.card_id and c.owner_id=uid and c.copies>0
    ),0)
  ) then
    raise exception 'The deck contains more copies of a card than you own';
  end if;

  if exists (
    select 1
    from unnest(p_card_ids) selected(card_id)
    left join public.cards c on c.id=selected.card_id and c.owner_id=uid and c.copies>0
    where c.id is null
       or c.category not in ('Animal','Fusion')
       or c.rarity not in ('common','uncommon','rare','epic','legendary','mythical')
       or c.complex_ability_id is null
       or c.element is null
  ) then
    raise exception 'Every selected card must be an owned Animal or Fusion with a supported rarity and ability';
  end if;

  select (count(*) filter(where rarity_count>3)>1
          or coalesce(max(rarity_count),0)>4)
  into over_limit
  from (
    select c.rarity,count(*) as rarity_count
    from unnest(p_card_ids) selected(card_id)
    join public.cards c on c.id=selected.card_id and c.owner_id=uid
    group by c.rarity
  ) rarity_totals;
  if over_limit then
    raise exception 'Use up to three cards per rarity, with one chosen rarity allowed four';
  end if;

  if exists (
    select 1
    from unnest(p_card_ids) selected(card_id)
    join public.cards c on c.id=selected.card_id and c.owner_id=uid
    join public.bf_complex_ability_catalog ability on ability.id=c.complex_ability_id
    where ability.deck_limit is not null
    group by ability.id,ability.deck_limit
    having count(*)>ability.deck_limit
  ) then
    raise exception 'This deck exceeds an ability-specific deck limit';
  end if;

  if p_deck_id is null then
    insert into public.bf_complex_decks(owner_id,name,card_ids)
    values(uid,clean_name,p_card_ids)
    returning * into saved;
  else
    update public.bf_complex_decks
    set name=clean_name,card_ids=p_card_ids,updated_at=clock_timestamp()
    where id=p_deck_id and owner_id=uid
    returning * into saved;
    if saved.id is null then raise exception 'Complex Mode deck not found'; end if;
  end if;
  return to_jsonb(saved);
end;
$$;

create or replace function public.bf_complex_deck_delete(p_deck_id uuid)
returns boolean
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in to delete a Complex Mode deck'; end if;
  delete from public.bf_complex_decks where id=p_deck_id and owner_id=uid;
  return found;
end;
$$;

revoke all on function public.bf_complex_deck_save(uuid,text,uuid[]) from public,anon;
revoke all on function public.bf_complex_deck_delete(uuid) from public,anon;
grant execute on function public.bf_complex_deck_save(uuid,text,uuid[]) to authenticated;
grant execute on function public.bf_complex_deck_delete(uuid) to authenticated;

notify pgrst,'reload schema';
commit;
