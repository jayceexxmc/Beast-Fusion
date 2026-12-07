begin;

create table public.bf_profile_bfa_showcase (
  user_id uuid not null references public.profiles(id) on delete cascade,
  grade_copy_id uuid not null references public.bf_card_grades(id) on delete cascade,
  slot smallint not null check (slot between 1 and 5),
  primary key (user_id, grade_copy_id),
  unique (user_id, slot)
);

alter table public.bf_profile_bfa_showcase enable row level security;
revoke all on public.bf_profile_bfa_showcase from public, anon, authenticated;
grant all on public.bf_profile_bfa_showcase to service_role;

create or replace function public.bf_profile_bfa_showcase_state()
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  result jsonb;
begin
  if uid is null then raise exception 'Sign in to manage your BFA showcase'; end if;
  select coalesce(jsonb_agg(s.grade_copy_id order by s.slot),'[]'::jsonb)
    into result
  from public.bf_profile_bfa_showcase s
  join public.bf_card_grades g on g.id=s.grade_copy_id and g.owner_id=uid
    and g.grade_status='graded' and g.grade is not null and g.trade_escrow_id is null
  join public.cards c on c.id=g.card_id and c.owner_id=uid
    and c.copies>0 and c.shared_image_path is not null
  where s.user_id=uid;
  return jsonb_build_object('grade_copy_ids',coalesce(result,'[]'::jsonb));
end;
$$;

create or replace function public.bf_profile_bfa_showcase_save(p_grade_copy_ids uuid[])
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  copy_id uuid;
  slot_index integer:=0;
begin
  if uid is null then raise exception 'Sign in to manage your BFA showcase'; end if;
  if p_grade_copy_ids is null or cardinality(p_grade_copy_ids)>5
    or cardinality(p_grade_copy_ids)<>(select count(distinct item) from unnest(p_grade_copy_ids) as input(item)) then
    raise exception 'Choose up to five different BFA cards';
  end if;
  perform 1 from public.profiles where id=uid for update;
  if not found then raise exception 'Player account not found'; end if;

  foreach copy_id in array p_grade_copy_ids loop
    if not exists(
      select 1
      from public.bf_card_grades g
      join public.cards c on c.id=g.card_id
      where g.id=copy_id and g.owner_id=uid and g.grade_status='graded'
        and g.grade is not null and g.trade_escrow_id is null
        and c.owner_id=uid and c.copies>0 and c.shared_image_path is not null
    ) then
      raise exception 'Only your fully graded BFA cards with shared artwork can be featured';
    end if;
  end loop;

  delete from public.bf_profile_bfa_showcase where user_id=uid;
  foreach copy_id in array p_grade_copy_ids loop
    slot_index:=slot_index+1;
    insert into public.bf_profile_bfa_showcase(user_id,grade_copy_id,slot)
      values(uid,copy_id,slot_index);
  end loop;
  return public.bf_profile_bfa_showcase_state();
end;
$$;

create or replace function public.bf_profile_bfa_showcase_visible(p_profile uuid)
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
    'grade_copy_id',g.id,
    'grade',g.grade,
    'card',jsonb_build_object(
      'id',c.id,
      'name',coalesce(c.shared_name,c.name),
      'species',c.species,
      'art_seed',c.art_seed,
      'element',c.element,
      'secondary_element',c.secondary_element,
      'category',c.category,
      'shared_image_path',c.shared_image_path,
      'crop_x',c.crop_x,
      'crop_y',c.crop_y
    ),
    'crop',case when framing.x is null then null else
      jsonb_build_object('x',framing.x,'y',framing.y,'zoom',framing.zoom) end
  ) order by s.slot),'[]'::jsonb)
  into result
  from public.bf_profile_bfa_showcase s
  join public.bf_card_grades g on g.id=s.grade_copy_id and g.owner_id=p_profile
    and g.grade_status='graded' and g.grade is not null and g.trade_escrow_id is null
  join public.cards c on c.id=g.card_id and c.owner_id=p_profile
    and c.copies>0 and c.shared_image_path is not null
  left join lateral public.bf_bfa_crop_scope(c.id) scope on true
  left join public.bf_bfa_art_crops framing on framing.crop_key=scope.crop_key
  where s.user_id=p_profile;
  return coalesce(result,'[]'::jsonb);
end;
$$;

create or replace function public.bf_friend_profile(p_friend uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();result jsonb;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_friend=uid or not exists(select 1 from public.bf_friendships f where f.status='accepted'
  and ((f.requester_id=uid and f.addressee_id=p_friend) or (f.requester_id=p_friend and f.addressee_id=uid))) then
  raise exception 'Friend profile is unavailable';end if;
 select jsonb_build_object('user_id',p.id,'username',p.username,'avatar_url',p.avatar_url,
  'avatar_border',p.avatar_border,'avatar_hat',p.avatar_hat,'level',p.level,'total_xp',p.total_xp,
  'wins',p.wins,'losses',p.losses,'matches_played',p.matches_played,
  'collection_size',coalesce((select sum(c.copies) from public.cards c where c.owner_id=p.id),0),
  'bfa_graded_cards',public.bf_profile_bfa_showcase_visible(p.id))
 into result from public.profiles p where p.id=p_friend;
 if result is null then raise exception 'Friend profile is unavailable';end if;
 return result;
end $$;

revoke all on function public.bf_profile_bfa_showcase_state() from public,anon;
revoke all on function public.bf_profile_bfa_showcase_save(uuid[]) from public,anon;
revoke all on function public.bf_profile_bfa_showcase_visible(uuid) from public,anon;
grant execute on function public.bf_profile_bfa_showcase_state() to authenticated;
grant execute on function public.bf_profile_bfa_showcase_save(uuid[]) to authenticated;
grant execute on function public.bf_profile_bfa_showcase_visible(uuid) to authenticated,service_role;
revoke all on function public.bf_friend_profile(uuid) from public,anon;
grant execute on function public.bf_friend_profile(uuid) to authenticated;

notify pgrst,'reload schema';
commit;
