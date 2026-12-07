begin;

alter table public.cards
  drop constraint if exists bf_rarity_valid;

alter table public.cards
  add constraint bf_rarity_valid
  check (rarity in ('common','uncommon','rare','epic','legendary','mythical','one_of_one'));

alter table public.cards
  add constraint cards_one_of_one_fakimal_only
  check (rarity <> 'one_of_one' or (category = 'Fakimal' and copies <= 1));

-- One active copy per Fakimal identity, even when owned by a different player.
-- Prefer stable catalog/discovery identity; use normalized name + element for hand-created entries.
create unique index cards_fakimal_one_of_one_global_identity
  on public.cards ((
    case
      when source_catalog_id is not null then 'catalog:' || source_catalog_id::text
      when nullif(btrim(discovery_identity), '') is not null then 'identity:' || lower(btrim(discovery_identity))
      else 'name:' || lower(btrim(name)) || ':' || element
    end
  ))
  where category = 'Fakimal' and rarity = 'one_of_one' and copies > 0;

create or replace function public.bf_reject_fakimal_breeding()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1 from public.cards
    where id = new.card_id and category = 'Fakimal'
  ) then
    raise exception 'Fakimals cannot be bred';
  end if;
  return new;
end;
$$;

revoke all on function public.bf_reject_fakimal_breeding() from public, anon, authenticated;

drop trigger if exists bf_reject_fakimal_breeding on public.bf_care_breeding;
create trigger bf_reject_fakimal_breeding
  before insert or update of card_id on public.bf_care_breeding
  for each row execute function public.bf_reject_fakimal_breeding();

commit;
