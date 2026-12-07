\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid := '70200000-0000-0000-0000-000000000001';
  v_count integer;
begin
  if current_database() <> 'beast_fusion_test' then
    raise exception 'Disposable database only.';
  end if;

  select count(*) into v_count
  from public.bf_complex_ability_catalog
  where id = 'comet_strike'
    and name = 'Comet Strike'
    and fakimal_only
    and deck_limit is null
    and lane_limit is null;
  if v_count <> 1 then raise exception 'Comet Strike must be a Fakimal-only ability without deck limits.'; end if;

  select count(*) into v_count
  from public.bf_fakimal_catalog
  where lower(btrim(name)) = 'caos'
    and complex_ability_id = 'comet_strike';
  if v_count <> 1 then raise exception 'Caos must be assigned Comet Strike.'; end if;

  if exists (
    select 1
    from public.cards card
    join public.bf_fakimal_catalog fakimal on fakimal.id = card.fakimal_catalog_id
    where fakimal.created_by = v_user
      and lower(btrim(fakimal.name)) = 'caos'
      and (card.category <> 'Fakimal' or card.complex_ability_id <> 'comet_strike')
  ) then raise exception 'Existing Caos cards must receive Comet Strike.'; end if;

  if exists (
    select 1 from public.bf_animal_catalog where complex_ability_id = 'comet_strike'
  ) then raise exception 'Comet Strike must not appear in the regular Animal catalog.'; end if;
end
$test$;
rollback;
