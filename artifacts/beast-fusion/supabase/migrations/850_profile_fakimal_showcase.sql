begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create table public.bf_profile_fakimal_showcase (
  user_id uuid not null references public.profiles(id) on delete cascade,
  card_id uuid not null references public.cards(id) on delete cascade,
  slot smallint not null check (slot between 1 and 5),
  primary key (user_id, card_id),
  unique (user_id, slot)
);

alter table public.bf_profile_fakimal_showcase enable row level security;
revoke all on public.bf_profile_fakimal_showcase from public, anon, authenticated;
grant all on public.bf_profile_fakimal_showcase to service_role;

create or replace function public.bf_profile_fakimal_showcase_state()
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  result jsonb;
begin
  if uid is null then raise exception 'Sign in to manage your Fakimal showcase'; end if;
  select coalesce(jsonb_agg(s.card_id order by s.slot),'[]'::jsonb)
    into result
  from public.bf_profile_fakimal_showcase s
  join public.cards c on c.id=s.card_id and c.owner_id=uid
    and c.copies>0 and c.category='Fakimal'
    and coalesce(nullif(trim(c.shared_image_path),''),case when c.image_path like 'shared:%' then nullif(trim(substring(c.image_path from 8)),'') end) is not null
  where s.user_id=uid;
  return jsonb_build_object('card_ids',coalesce(result,'[]'::jsonb));
end;
$$;

create or replace function public.bf_profile_fakimal_showcase_save(p_card_ids uuid[])
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  card_id uuid;
  slot_index integer:=0;
begin
  if uid is null then raise exception 'Sign in to manage your Fakimal showcase'; end if;
  if p_card_ids is null or cardinality(p_card_ids)>5
    or cardinality(p_card_ids)<>(select count(distinct item) from unnest(p_card_ids) as input(item)) then
    raise exception 'Choose up to five different Fakimals';
  end if;
  perform 1 from public.profiles where id=uid for update;
  if not found then raise exception 'Player account not found'; end if;

  foreach card_id in array p_card_ids loop
    if not exists(
      select 1 from public.cards c
      where c.id=card_id and c.owner_id=uid and c.copies>0
        and c.category='Fakimal'
        and coalesce(nullif(trim(c.shared_image_path),''),case when c.image_path like 'shared:%' then nullif(trim(substring(c.image_path from 8)),'') end) is not null
    ) then
      raise exception 'Only your owned Fakimals with shared artwork can be featured';
    end if;
  end loop;

  delete from public.bf_profile_fakimal_showcase where user_id=uid;
  foreach card_id in array p_card_ids loop
    slot_index:=slot_index+1;
    insert into public.bf_profile_fakimal_showcase(user_id,card_id,slot)
      values(uid,card_id,slot_index);
  end loop;
  return public.bf_profile_fakimal_showcase_state();
end;
$$;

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
      'crop_y',c.crop_y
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

create or replace function public.bf_friend_profile(p_friend uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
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
  'bfa_graded_cards',public.bf_profile_bfa_showcase_visible(p.id),
  'fakimal_showcase',public.bf_profile_fakimal_showcase_visible(p.id))
 into result from public.profiles p where p.id=p_friend;
 if result is null then raise exception 'Friend profile is unavailable';end if;
 return result;
end $$;

revoke all on function public.bf_profile_fakimal_showcase_state() from public,anon;
revoke all on function public.bf_profile_fakimal_showcase_save(uuid[]) from public,anon;
revoke all on function public.bf_profile_fakimal_showcase_visible(uuid) from public,anon;
revoke all on function public.bf_friend_profile(uuid) from public,anon;
grant execute on function public.bf_profile_fakimal_showcase_state() to authenticated;
grant execute on function public.bf_profile_fakimal_showcase_save(uuid[]) to authenticated;
grant execute on function public.bf_profile_fakimal_showcase_visible(uuid) to authenticated,service_role;
grant execute on function public.bf_friend_profile(uuid) to authenticated;

notify pgrst,'reload schema';
commit;
