begin;

do $test$
declare
  v_expected integer := 14;
  v_count integer;
begin
  select count(*) into v_count
  from public.bf_complex_ability_catalog
  where fakimal_only
    and id in (
      'nip_the_bud','tidal_splash','eruption','puff_away','starry_way','assimilation','possession',
      'big_step','kings_decree','stardust','kamoflauge','grav_shift','beam_blast','wind_slicer'
    );
  if v_count <> v_expected then
    raise exception 'Expected % new Fakimal-only abilities, found %', v_expected, v_count;
  end if;

  if exists (
    select 1 from public.bf_complex_ability_catalog
    where id in (
      'nip_the_bud','tidal_splash','eruption','puff_away','starry_way','assimilation','possession',
      'big_step','kings_decree','stardust','kamoflauge','grav_shift','beam_blast','wind_slicer'
    )
      and (not fakimal_only or deck_limit is not null or lane_limit is not null)
  ) then
    raise exception 'Fakimal signature abilities must remain Fakimal-only and have no regular deck limits';
  end if;

  if (select count(*) from public.bf_fakimal_catalog where lower(btrim(name)) = 'isciago' and complex_ability_id = 'freeze') <> 1 then
    raise exception 'Isciago must keep its Freeze ability';
  end if;

  if exists (
    select 1
    from public.bf_fakimal_catalog fakimal
    join public.cards card on card.fakimal_catalog_id = fakimal.id
    where card.category = 'Fakimal'
      and card.complex_ability_id is distinct from fakimal.complex_ability_id
  ) then
    raise exception 'Owned Fakimal cards must be synchronized to their catalog ability';
  end if;

  if exists (
    select 1
    from public.bf_complex_ability_catalog ability
    where ability.fakimal_only
      and exists (select 1 from public.bf_animal_catalog animal where animal.complex_ability_id = ability.id)
  ) then
    raise exception 'A Fakimal-only ability leaked into the regular animal catalog';
  end if;
end
$test$;

rollback;
