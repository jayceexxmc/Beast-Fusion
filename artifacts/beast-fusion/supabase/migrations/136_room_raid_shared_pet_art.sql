begin;

-- Raid participants only expose art that is already public/shared. Prefer the live
-- shared default, then the card's explicitly shared snapshot; never expose private art.
create or replace function public.bf_raid_pet(p_card uuid,p_user uuid,p_boost text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.cards;level_num integer;els text[];identity_value text;path text;
begin
 select * into c from public.cards where id=p_card and owner_id=p_user and copies>0 and category in('Animal','Fusion');
 select level into level_num from public.bf_companions where card_id=p_card and user_id=p_user;
 if c.id is null or level_num is null or level_num not between 2 and 100000 then
  raise exception 'Choose an owned Animal or Fusion with a claimed Care Den level of at least 2';
 end if;
 els:=array_remove(array[c.element,c.secondary_element,c.tertiary_element],null);
 identity_value:=coalesce(c.discovery_identity,'animal:'||c.source_catalog_id::text,
  (select identity from public.bf_starter_species where name=c.name limit 1));
 select coalesce(nullif(trim(s.image_path),''),nullif(trim(c.shared_image_path),''))
  into path from (select 1) as one left join public.bf_shared_defaults s on s.identity=identity_value;
 if path is not null and path not like 'discovery:%' and path not like 'shared:%' then path:='shared:'||path;end if;
 return jsonb_build_object('id',c.id,'name',coalesce(c.shared_name,c.name),'category',c.category,
  'level',level_num,'elements',to_jsonb(els),'image_path',path,
  'rate',level_num*case when p_boost=any(els) then 2 else 1 end);
end $$;

-- Existing room snapshots may have been captured before public shared art existed.
-- Refresh only an absent art path while preserving the member's original pet stats.
create or replace function public.bf_room_raid_state(p_room uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();r public.bf_room_raids;members jsonb;mine jsonb;
begin
 if uid is null then raise exception 'Sign in required';end if;
 select * into r from public.bf_room_raids where id=p_room;
 if r.id is null or (r.visibility='private' and not public.bf_is_admin() and not exists(select 1 from public.bf_room_raid_members where room_id=r.id and user_id=uid)) then raise exception 'Raid room unavailable or unauthorized';end if;
 select coalesce(jsonb_agg(j.value order by m.damage desc,m.joined_at),'[]') into members
 from public.bf_room_raid_members m join public.profiles pr on pr.id=m.user_id
 left join lateral(
  select nullif(public.bf_raid_pet(m.card_id,m.user_id,null)->>'image_path','') image_path
  from public.cards current_card
  join public.bf_companions current_companion
   on current_companion.card_id=current_card.id and current_companion.user_id=m.user_id
   and current_companion.level between 2 and 100000
  where current_card.id=m.card_id and current_card.owner_id=m.user_id and current_card.copies>0
  limit 1
 ) fresh_pet on true
 cross join lateral(select jsonb_build_object('user_id',m.user_id,'username',pr.username,
  'pet',m.pet||jsonb_build_object('image_path',coalesce(nullif(m.pet->>'image_path',''),
   fresh_pet.image_path)),'status',m.status,
  'damage',m.damage,'manual_taps',m.manual_taps,'auto_taps',m.auto_taps,
  'pending_taps',case when m.user_id=uid then coalesce((select taps from public.bf_room_raid_taps where room_id=r.id and user_id=uid and hour_at=date_trunc('hour',clock_timestamp())),0) else 0 end,
  'injury',(select jsonb_build_object('kind',i.kind,'food',i.food,'recover_at',i.recover_at) from public.bf_room_raid_injuries i
   where i.card_id=m.card_id and i.injured_at<=clock_timestamp() and least(i.recover_at,coalesce(i.paid_at,i.recover_at))>clock_timestamp() order by i.injured_at desc limit 1),
  'eligible',exists(select 1 from public.bf_room_raid_awards a where a.room_id=r.id and a.user_id=m.user_id),
  'claimed',exists(select 1 from public.bf_room_raid_awards a where a.room_id=r.id and a.user_id=m.user_id and a.claimed_at is not null))value)j
 where m.room_id=r.id;
 select x into mine from jsonb_array_elements(members)x where x->>'user_id'=uid::text;
 return jsonb_build_object('room',public.bf_room_raid_info(r.id,uid),'members',members,'me',mine,
  'food',coalesce((select food from public.bf_care_wallets where user_id=uid),0),'server_time',clock_timestamp());
end $$;

notify pgrst,'reload schema';
commit;
