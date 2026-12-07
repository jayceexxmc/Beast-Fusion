begin;

alter table public.cards
  add column if not exists artwork_recovery_excluded boolean not null default false;

-- Existing artwork paths and saved fusion requests are the durable evidence
-- that artwork was already generated, uploaded, or attached to this Fusion.
update public.cards c
set artwork_recovery_excluded = true
where c.category = 'Fusion'
  and not c.artwork_recovery_excluded
  and (
    nullif(btrim(c.image_path), '') is not null
    or nullif(btrim(c.shared_image_path), '') is not null
    or exists (
      select 1
      from public.bf_fusion_create_requests r
      where r.user_id = c.owner_id
        and r.result #>> '{card,id}' = c.id::text
        and nullif(btrim(r.payload ->> 'image'), '') is not null
    )
  );

create or replace function public.bf_mark_fusion_artwork_recovery_excluded()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    new.artwork_recovery_excluded :=
      coalesce(old.artwork_recovery_excluded, false)
      or coalesce(new.artwork_recovery_excluded, false);
  end if;

  if new.category = 'Fusion'
    and (
      nullif(btrim(new.image_path), '') is not null
      or nullif(btrim(new.shared_image_path), '') is not null
    ) then
    new.artwork_recovery_excluded := true;
  end if;

  return new;
end;
$$;

revoke all on function public.bf_mark_fusion_artwork_recovery_excluded()
  from public, anon, authenticated;

drop trigger if exists bf_cards_artwork_recovery_excluded on public.cards;
create trigger bf_cards_artwork_recovery_excluded
before insert or update of category, image_path, shared_image_path, artwork_recovery_excluded
on public.cards
for each row
execute function public.bf_mark_fusion_artwork_recovery_excluded();

notify pgrst, 'reload schema';
commit;
