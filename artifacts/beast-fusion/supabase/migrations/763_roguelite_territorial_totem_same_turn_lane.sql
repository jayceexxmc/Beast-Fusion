begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.bf_complex_roguelite_relics
set description='When an enemy card enters a lane where you also played a card this turn, your cards there gain +1 Power.'
where id='territorial_totem' and cursed=false;

update public.bf_complex_roguelite_runs r
set relics=(
    select coalesce(jsonb_agg(
      case when owned.relic->>'id'='territorial_totem'
        then jsonb_set(owned.relic,'{description}',
          to_jsonb('When an enemy card enters a lane where you also played a card this turn, your cards there gain +1 Power.'::text),true)
        else owned.relic
      end order by owned.ordinal
    ),'[]'::jsonb)
    from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) with ordinality owned(relic,ordinal)
  ),
  shop=(
    select coalesce(jsonb_agg(
      case when offer->>'kind'='relic' and offer->>'id'='territorial_totem'
        then jsonb_set(offer,'{description}',
          to_jsonb('When an enemy card enters a lane where you also played a card this turn, your cards there gain +1 Power.'::text),true)
        else offer
      end order by available.ordinal
    ),'[]'::jsonb)
    from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) with ordinality available(offer,ordinal)
  ),
  updated_at=clock_timestamp()
where r.status in ('active','awaiting_life')
  and (
    exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) owned
      where owned->>'id'='territorial_totem')
    or exists(select 1 from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) offer
      where offer->>'kind'='relic' and offer->>'id'='territorial_totem')
  );

do $verify$
declare
  v_description text;
begin
  select description into v_description
  from public.bf_complex_roguelite_relics
  where id='territorial_totem' and cursed=false;

  if v_description is distinct from
    'When an enemy card enters a lane where you also played a card this turn, your cards there gain +1 Power.' then
    raise exception 'Territorial Totem description was not updated.';
  end if;
end
$verify$;

commit;
