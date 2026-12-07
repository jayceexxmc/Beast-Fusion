begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create or replace function public.bf_profile_fakimal_showcase_visible(p_profile uuid)
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  jwt_role text:=coalesce(auth.role(),'');
  result jsonb;
begin
  if p_profile is null then raise exception 'Player profile is unavailable'; end if;
  if jwt_role<>'service_role' and (
    uid is null or (uid<>p_profile and not exists(
      select 1 from public.bf_friendships f
      where f.status='accepted' and (
        (f.requester_id=uid and f.addressee_id=p_profile)
        or (f.requester_id=p_profile and f.addressee_id=uid)
      )
    ))
  ) then
    raise exception 'This profile is unavailable';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'card',jsonb_build_object(
      'id',c.id,
      'name',coalesce(nullif(trim(c.shared_name),''),c.name),
      'species',c.species,
      'art_seed',c.art_seed,
      'element',c.element,
      'secondary_element',c.secondary_element,
      'tertiary_element',c.tertiary_element,
      'power',c.power,
      'category',c.category,
      'rarity',c.rarity,
      'shared_image_path',coalesce(
        nullif(trim(c.shared_image_path),''),
        case when c.image_path like 'shared:%' then nullif(trim(substring(c.image_path from 8)),'') end
      ),
      'crop_x',c.crop_x,
      'crop_y',c.crop_y,
      'crop_zoom',c.crop_zoom,
      'is_golden',coalesce(c.is_golden,false),
      'is_monochrome',coalesce(c.is_monochrome,false),
      'cosmetics',coalesce(public.bf_card_cosmetics(c.id),'{}'::jsonb)
    )
  ) order by s.slot),'[]'::jsonb)
  into result
  from public.bf_profile_fakimal_showcase s
  join public.cards c on c.id=s.card_id and c.owner_id=p_profile
    and c.copies>0 and c.category='Fakimal'
    and coalesce(nullif(trim(c.shared_image_path),''),case when c.image_path like 'shared:%' then nullif(trim(substring(c.image_path from 8)),'') end) is not null
  where s.user_id=p_profile;
  return coalesce(result,'[]'::jsonb);
end;
$$;

notify pgrst,'reload schema';
commit;
