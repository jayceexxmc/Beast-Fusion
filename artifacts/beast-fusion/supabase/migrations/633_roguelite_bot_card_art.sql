begin;
set local lock_timeout='5s';

create or replace function public.bf_complex_match_roguelite_bot_appearances(
  p_user uuid,
  p_match uuid,
  p_card_ids uuid[]
) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_match public.bf_complex_matches;
  v_bot_card_ids uuid[] := '{}'::uuid[];
begin
  if p_user is null or p_card_ids is null or cardinality(p_card_ids)>32 then
    raise exception 'Invalid Roguelite bot artwork request.';
  end if;

  select * into v_match
  from public.bf_complex_matches m
  where m.id=p_match and m.host_user_id=p_user and m.guest_is_bot;
  if not found then raise exception 'Roguelite match not found.'; end if;
  if v_match.roguelite_run_id is null or v_match.state is null then
    return '[]'::jsonb;
  end if;

  select coalesce(array_agg(distinct (card.value->>'cardId')::uuid),'{}'::uuid[])
  into v_bot_card_ids
  from jsonb_array_elements(coalesce(v_match.state->'players','[]'::jsonb)) player(value)
  cross join lateral jsonb_array_elements(coalesce(player.value->'deck','[]'::jsonb)) card(value)
  where player.value->>'userId'='00000000-0000-4000-8000-000000000001'
    and card.value->>'cardId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'card_id',a.id,
      'owner_id',p_user,
      'name',a.name,
      'category','Animal',
      'rarity',a.rarity,
      'element',a.element,
      'secondary_element',null,
      'tertiary_element',null,
      'power',a.power,
      'crop_x',50,
      'crop_y',50,
      'crop_zoom',1,
      'is_golden',false,
      'is_monochrome',false,
      'is_custom_card',false,
      'species',a.species,
      'scientific_name',a.scientific_name,
      'art_seed',a.art_seed,
      'variant_id',null,
      'variant_label',null,
      'cosmetics','{}'::jsonb,
      'art_path','shared:'||sd.image_path,
      'fallback_art_path',null
    ) order by a.id),'[]'::jsonb)
    from public.bf_active_animal_catalog a
    join public.bf_animal_catalog catalog on catalog.id=a.id
    join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
    join storage.objects art on art.bucket_id='catalog-art' and art.name=sd.image_path
    where a.id=any(p_card_ids)
      and a.id=any(v_bot_card_ids)
      and catalog.complex_ability_id is not null
      and not coalesce(sd.exclusive,false)
      and nullif(btrim(sd.image_path),'') is not null
  );
end $$;

revoke all on function public.bf_complex_match_roguelite_bot_appearances(uuid,uuid,uuid[])
  from public,anon,authenticated;
grant execute on function public.bf_complex_match_roguelite_bot_appearances(uuid,uuid,uuid[])
  to service_role;

do $migration$
declare
  v_definition text;
  v_old text:=E'\n  );\nend;';
  v_new text:=E'\n  ) || public.bf_complex_match_roguelite_bot_appearances(p_user,p_match,p_card_ids);\nend;';
  v_count integer;
begin
  v_definition:=pg_get_functiondef(
    'public.bf_complex_match_visible_appearances(uuid,uuid,uuid[])'::regprocedure
  );
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then
    raise exception 'Could not safely extend the Complex Mode appearance response for Roguelite bots.';
  end if;
  execute replace(v_definition,v_old,v_new);
end
$migration$;

do $migration$
declare
  v_definition text;
  v_anchor text:='where catalog.complex_ability_id is not null and not coalesce(sd.exclusive,false)';
  v_replacement text:=v_anchor||E'\n          and public.bf_roguelite_card_has_art(a.id)';
  v_count integer;
begin
  v_definition:=pg_get_functiondef(
    'public.bf_roguelite_prepare_battle(uuid)'::regprocedure
  );
  v_count:=(length(v_definition)-length(replace(v_definition,v_anchor,'')))/length(v_anchor);
  if v_count<>3 then
    raise exception 'Could not safely require published artwork for all Roguelite bot deck cards.';
  end if;
  execute replace(v_definition,v_anchor,v_replacement);
end
$migration$;

notify pgrst,'reload schema';
commit;
