begin;

alter table public.bf_ranked_custom_requests
  add column if not exists rarity text not null default 'mythical',
  add column if not exists secondary_element text,
  add column if not exists tertiary_element text,
  add column if not exists crop_x integer not null default 50,
  add column if not exists crop_y integer not null default 50;

alter table public.bf_ranked_custom_requests
  drop constraint if exists bf_ranked_custom_requests_rarity_check,
  drop constraint if exists bf_ranked_custom_requests_secondary_element_check,
  drop constraint if exists bf_ranked_custom_requests_tertiary_element_check,
  drop constraint if exists bf_ranked_custom_requests_crop_x_check,
  drop constraint if exists bf_ranked_custom_requests_crop_y_check;

alter table public.bf_ranked_custom_requests
  add constraint bf_ranked_custom_requests_rarity_check
    check (rarity in ('common','uncommon','rare','epic','legendary','mythical')),
  add constraint bf_ranked_custom_requests_secondary_element_check
    check (
      secondary_element is null
      or (element is not null and secondary_element in ('Air','Water','Earth') and secondary_element <> element)
    ),
  add constraint bf_ranked_custom_requests_tertiary_element_check
    check (
      tertiary_element is null
      or (
        element is not null
        and secondary_element is not null
        and tertiary_element in ('Air','Water','Earth')
        and tertiary_element <> element
        and tertiary_element <> secondary_element
      )
    ),
  add constraint bf_ranked_custom_requests_crop_x_check check (crop_x between 0 and 100),
  add constraint bf_ranked_custom_requests_crop_y_check check (crop_y between 0 and 100);

alter table public.cards drop constraint if exists bf_secondary_element_valid;
alter table public.cards
  add constraint bf_secondary_element_valid
  check (
    secondary_element is null
    or (
      secondary_element = any (array['Air','Water','Earth'])
      and secondary_element <> element
      and (
        category = 'Fusion'
        or standalone_variant_id is not null
        or coalesce(image_path like 'shared:custom-cards/%', false)
      )
    )
  );

do $migration$
declare
  action_definition text;
  review_definition text;
  validation_anchor text := $anchor$  if nullif(p_payload->>'power','') is null or nullif(p_payload->>'element','') is null
   or length(trim(coalesce(p_payload->>'name',''))) not between 1 and 80 or length(trim(coalesce(p_payload->>'description',''))) not between 1 and 1000
   or (p_payload->>'power')::integer not between 0 and 10 or p_payload->>'element' not in('Air','Water','Earth') then raise exception 'Supply a PG name, description, element and Power 0–10';end if;$anchor$;
  validation_addition text := $addition$
  if coalesce(nullif(p_payload->>'rarity',''),'mythical') not in('common','uncommon','rare','epic','legendary','mythical')
   or (nullif(p_payload->>'secondary_element','') is not null and (
    nullif(p_payload->>'secondary_element','') not in('Air','Water','Earth')
    or nullif(p_payload->>'secondary_element','')=p_payload->>'element'))
   or (nullif(p_payload->>'tertiary_element','') is not null and (
    nullif(p_payload->>'secondary_element','') is null
    or nullif(p_payload->>'tertiary_element','') not in('Air','Water','Earth')
    or nullif(p_payload->>'tertiary_element','')=p_payload->>'element'
    or nullif(p_payload->>'tertiary_element','')=nullif(p_payload->>'secondary_element','')))
   or coalesce(nullif(p_payload->>'crop_x','')::integer,50) not between 0 and 100
   or coalesce(nullif(p_payload->>'crop_y','')::integer,50) not between 0 and 100
   then raise exception 'Choose a valid rarity, up to three distinct elements, and crop positions from 0 to 100';end if;
$addition$;
  update_anchor text := $anchor$  update public.bf_ranked_custom_requests set status='pending',name=trim(p_payload->>'name'),description=trim(p_payload->>'description'),
   power=(p_payload->>'power')::integer,element=p_payload->>'element',image_path=coalesce(nullif(p_payload->>'image_path',''),voucher.image_path),admin_note=null where id=voucher.id;$anchor$;
  update_replacement text := $replacement$  update public.bf_ranked_custom_requests set status='pending',name=trim(p_payload->>'name'),description=trim(p_payload->>'description'),
   power=(p_payload->>'power')::integer,element=p_payload->>'element',rarity=coalesce(nullif(p_payload->>'rarity',''),'mythical'),
   secondary_element=nullif(p_payload->>'secondary_element',''),tertiary_element=nullif(p_payload->>'tertiary_element',''),
   crop_x=coalesce(nullif(p_payload->>'crop_x','')::integer,50),crop_y=coalesce(nullif(p_payload->>'crop_y','')::integer,50),
   image_path=coalesce(nullif(p_payload->>'image_path',''),voucher.image_path),admin_note=null where id=voucher.id;$replacement$;
  review_anchor text := $anchor$  insert into public.cards(owner_id,name,image_path,element,power,category,description,rarity)
  values(r.user_id,r.name,'shared:'||r.image_path,r.element,r.power,'Animal',r.description,'mythical') returning * into c;$anchor$;
  review_replacement text := $replacement$  insert into public.cards(owner_id,name,image_path,element,power,category,description,rarity,
   secondary_element,tertiary_element,crop_x,crop_y)
  values(r.user_id,r.name,'shared:'||r.image_path,r.element,r.power,'Animal',r.description,r.rarity,
   r.secondary_element,r.tertiary_element,r.crop_x,r.crop_y) returning * into c;$replacement$;
begin
  action_definition := pg_get_functiondef('public.bf_ranked_action(text,jsonb)'::regprocedure);
  if position('Choose a valid rarity, up to three distinct elements' in action_definition) = 0 then
    if position(validation_anchor in action_definition) = 0 then
      raise exception 'Could not find the expected ranked-action validation block';
    end if;
    action_definition := replace(action_definition, validation_anchor, validation_anchor || chr(10) || validation_addition);
  end if;
  if position('secondary_element=nullif(p_payload' in action_definition) = 0 then
    if position(update_anchor in action_definition) = 0 then
      raise exception 'Could not find the expected ranked-action update block';
    end if;
    action_definition := replace(action_definition, update_anchor, update_replacement);
  end if;
  execute action_definition;

  review_definition := pg_get_functiondef('public.bf_ranked_custom_review(uuid,boolean,text)'::regprocedure);
  if position('tertiary_element,crop_x,crop_y' in review_definition) = 0 then
    if position(review_anchor in review_definition) = 0 then
      raise exception 'Could not find the expected custom-card review insertion';
    end if;
    review_definition := replace(review_definition, review_anchor, review_replacement);
  end if;
  execute review_definition;
end
$migration$;

commit;
