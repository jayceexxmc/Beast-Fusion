begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_roguelite_card_json(
  p_card public.cards,
  p_modifier jsonb,
  p_run_copies integer default 1
) returns jsonb
language sql stable security definer
set search_path to 'public','pg_temp'
as $function$
  select jsonb_build_object(
    'id',p_card.id,
    'name',p_card.name,
    'rarity',coalesce(p_modifier->>'rarity',p_card.rarity),
    'power',p_card.power+coalesce((p_modifier->>'power')::integer,0),
    'elements',to_jsonb(array_remove(array[p_card.element,p_card.secondary_element,p_card.tertiary_element],null)
      || array(select jsonb_array_elements_text(coalesce(p_modifier->'elements','[]'::jsonb)))),
    'secondary_element',p_card.secondary_element,
    'tertiary_element',p_card.tertiary_element,
    'category',p_card.category,
    'copies',p_card.copies,
    'is_golden',coalesce(p_card.is_golden,false),
    'is_monochrome',coalesce(p_card.is_monochrome,false),
    'crop_x',p_card.crop_x,
    'crop_y',p_card.crop_y,
    'description',p_card.description,
    'recipe',p_card.recipe,
    'created_at',p_card.created_at,
    'species',p_card.species,
    'art_seed',p_card.art_seed,
    'complex_ability_id',coalesce(p_modifier->>'ability_id',
      (select catalog.complex_ability_id from public.bf_animal_catalog catalog where catalog.id=p_card.source_catalog_id)),
    'image_path',coalesce(
      (select 'shared:'||sd.image_path
       from public.bf_shared_defaults sd
       join storage.objects art on art.bucket_id='catalog-art' and art.name=sd.image_path
       where sd.identity='animal:'||p_card.source_catalog_id::text
         and nullif(btrim(sd.image_path),'') is not null),
      case
        when p_card.shared_image_path like 'shared:%' then p_card.shared_image_path
        when nullif(btrim(p_card.shared_image_path),'') is not null
          and exists(select 1 from storage.objects art
            where art.bucket_id='catalog-art' and art.name=p_card.shared_image_path)
          then 'shared:'||p_card.shared_image_path
      end,
      case
        when p_card.image_path like 'shared:%' or p_card.image_path like 'discovery:%' then p_card.image_path
        when nullif(btrim(p_card.image_path),'') is not null
          and exists(select 1 from storage.objects art
            where art.bucket_id='catalog-art' and art.name=p_card.image_path)
          then 'shared:'||p_card.image_path
        when nullif(btrim(p_card.image_path),'') is not null
          and exists(select 1 from storage.objects art
            where art.bucket_id='card-art' and art.name=p_card.image_path)
          then p_card.image_path
      end
    ),
    'run_copies',p_run_copies,
    'run_modifier',p_modifier
  )
$function$;

create or replace function public.bf_roguelite_latest_draft_pack()
returns jsonb
language plpgsql
security definer
set search_path to 'public','pg_temp'
as $function$
declare
  uid uuid:=auth.uid();
  active_run_id uuid;
  result jsonb;
begin
  if uid is null then raise exception 'Sign in to view a saved Draft Pack.'; end if;

  select id into active_run_id
  from public.bf_complex_roguelite_runs
  where user_id=uid and status in ('active','awaiting_life')
  order by created_at desc
  limit 1;
  if active_run_id is null then return null; end if;

  select jsonb_build_object(
    'request_id',saved.request_id,
    'draft_pack',(
      select jsonb_agg(
        item.card_json || jsonb_build_object(
          'is_golden',coalesce(owned.is_golden,false),
          'is_monochrome',coalesce(owned.is_monochrome,false)
        ) order by item.ordinality
      )
      from jsonb_array_elements(saved.response->'draft_pack') with ordinality as item(card_json,ordinality)
      left join public.cards owned
        on owned.id=(item.card_json->>'id')::uuid
       and owned.owner_id=uid
    )
  ) into result
  from public.bf_complex_roguelite_requests saved
  where saved.user_id=uid
    and saved.response->'run'->>'id'=active_run_id::text
    and jsonb_typeof(saved.response->'draft_pack')='array'
    and jsonb_array_length(saved.response->'draft_pack')=16
    and exists(
      select 1
      from jsonb_array_elements(saved.response->'run'->'shop') offer
      where offer->>'id'='draft_pack_16'
        and coalesce((offer->>'purchased')::boolean,false)
    )
  order by saved.created_at desc
  limit 1;

  return result;
end
$function$;

revoke all on function public.bf_roguelite_latest_draft_pack() from public,anon;
grant execute on function public.bf_roguelite_latest_draft_pack() to authenticated;

notify pgrst, 'reload schema';
commit;
