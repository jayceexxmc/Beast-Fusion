begin;
set local lock_timeout='5s';

alter table public.bf_card_variants
  add column if not exists art_uploaded_at timestamptz;

-- Recover known upload times only; do not invent dates for older artwork.
update public.bf_card_variants v
set art_uploaded_at=coalesce(
  (select a.imported_at from public.bf_commons_art_attributions a
   where a.identity='variant:'||v.id::text and a.image_path=v.image_path),
  (select o.created_at from storage.objects o
   where o.bucket_id='catalog-art' and o.name=v.image_path)
)
where v.image_path is not null and v.art_uploaded_at is null;

create or replace function public.bf_variant_track_art_upload()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
begin
  if tg_op='INSERT' then
    new.art_uploaded_at:=case when nullif(new.image_path,'') is null then null else clock_timestamp() end;
  elsif new.image_path is distinct from old.image_path then
    new.art_uploaded_at:=case when nullif(new.image_path,'') is null then null else clock_timestamp() end;
  else
    new.art_uploaded_at:=old.art_uploaded_at;
  end if;
  return new;
end
$$;
revoke all on function public.bf_variant_track_art_upload() from public,anon,authenticated;
drop trigger if exists bf_variant_track_art_upload on public.bf_card_variants;
create trigger bf_variant_track_art_upload
before insert or update on public.bf_card_variants
for each row execute function public.bf_variant_track_art_upload();

-- All variant catalogs already use this canonical serializer. Preserve its
-- existing ownership, reward eligibility and standalone-card behavior.
do $migration$
declare v_definition text;
begin
  select pg_get_functiondef('public.bf_variant_info(uuid)'::regprocedure) into v_definition;
  if position('''art_uploaded_at''' in v_definition)=0 then
    if position('''beastdoku_reward'',v.beastdoku_reward' in v_definition)=0 then
      raise exception 'Unexpected variant serializer; newest art migration was not applied';
    end if;
    execute replace(v_definition,
      '''beastdoku_reward'',v.beastdoku_reward',
      '''beastdoku_reward'',v.beastdoku_reward, ''art_uploaded_at'',v.art_uploaded_at');
  end if;
end
$migration$;

notify pgrst,'reload schema';
commit;
