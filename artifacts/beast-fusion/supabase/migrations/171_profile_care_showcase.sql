begin;

create or replace function public.bf_profile_care_showcase(p_profile uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
 uid uuid:=auth.uid();
 result jsonb;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_profile is null then raise exception 'Profile is unavailable';end if;
 if p_profile<>uid and not exists(
  select 1 from public.bf_friendships f where f.status='accepted'
   and ((f.requester_id=uid and f.addressee_id=p_profile)
    or (f.requester_id=p_profile and f.addressee_id=uid))
 ) then raise exception 'Profile is unavailable';end if;

 select coalesce(jsonb_agg(
  jsonb_build_object('level',ranked.level,'xp',ranked.xp,'card',ranked.card,'art',ranked.art)
  order by ranked.level desc,ranked.xp desc,ranked.power desc,ranked.display_name,ranked.card_id
 ),'[]'::jsonb)
 into result
 from (
  select cp.level,cp.xp,c.power,
   coalesce(nullif(c.shared_name,''),c.name) display_name,
   c.id card_id,
   to_jsonb(c)||jsonb_build_object(
    'name',coalesce(nullif(c.shared_name,''),c.name),
    'nickname',case when c.shared_name is not null and c.shared_name<>c.name then c.name else null end,
    'pet_nickname',cp.nickname,
    'cosmetics',public.bf_card_cosmetics(c.id)
   ) card,
   jsonb_build_object(
    'image_path',c.image_path,
    'shared_image_path',c.shared_image_path
   ) art
  from public.bf_companions cp
  join public.cards c on c.id=cp.card_id and c.owner_id=p_profile and c.copies>0
  where cp.user_id=p_profile
  order by cp.level desc,cp.xp desc,c.power desc,coalesce(nullif(c.shared_name,''),c.name),c.id
  limit 3
 ) ranked;
 return result;
end $$;

revoke all on function public.bf_profile_care_showcase(uuid) from public,anon;
grant execute on function public.bf_profile_care_showcase(uuid) to authenticated;

notify pgrst,'reload schema';
commit;
