begin;
set local lock_timeout='5s';
alter table public.bf_cosmetic_catalog add column exclusive boolean not null default false;

-- Normalize new lists while retaining the legacy first-item projection.
create function public.bf_room_raid_cosmetic_rewards(p jsonb) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare keys jsonb; details jsonb; amount integer;
begin
 if p is null or jsonb_typeof(p)<>'object' then raise exception 'Raid rewards required';end if;
 keys:=case when p?'cosmetic_keys' then p->'cosmetic_keys'
   when nullif(p->>'cosmetic_key','') is not null then jsonb_build_array(p->>'cosmetic_key') else '[]'::jsonb end;
 if jsonb_typeof(keys) is distinct from 'array' then raise exception 'Choose a list of cosmetics';end if;
 amount:=jsonb_array_length(keys);
 if amount>50 then raise exception 'Choose up to 50 different cosmetic rewards';end if;
 if exists(select 1 from jsonb_array_elements(keys) x where jsonb_typeof(x)<>'string')
   or (select count(distinct x) from jsonb_array_elements_text(keys) x)<>amount
   or exists(select 1 from jsonb_array_elements_text(keys) x where not exists(
     select 1 from public.bf_cosmetic_catalog c where c.key=x)) then
   raise exception 'Choose valid, different cosmetic rewards';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('key',c.key,'name',c.name,'kind',c.kind) order by x.ordinality),'[]')
   into details from jsonb_array_elements_text(keys) with ordinality x(key,ordinality)
   join public.bf_cosmetic_catalog c on c.key=x.key;
 return p||jsonb_build_object('cosmetic_keys',keys,'cosmetic_key',keys->>0,'cosmetics',details);
end $$;
revoke all on function public.bf_room_raid_cosmetic_rewards(jsonb) from public,anon,authenticated;

-- Preserve current save/claim implementations, locks and request replay contracts.
do $patch$
declare definition text; old text; replacement text;
begin
 definition:=pg_get_functiondef('public.bf_admin_room_raid_save(jsonb)'::regprocedure);
 old:=$old$if nullif(rewards_value->>'cosmetic_key','') is not null and not exists(select 1 from public.bf_cosmetic_catalog where key=rewards_value->>'cosmetic_key') then raise exception 'Choose a valid cosmetic';end if;$old$;
 replacement:=$new$
 if not (rewards_value?'cosmetic_keys') and nullif(p_payload->>'id','') is not null
   and exists(select 1 from public.bf_room_raid_catalog where id=(p_payload->>'id')::uuid
     and jsonb_array_length(coalesce(rewards->'cosmetic_keys','[]'))>1) then
   raise exception 'This raid has multiple cosmetic rewards. Refresh before editing its rewards';
 end if;
 rewards_value:=public.bf_room_raid_cosmetic_rewards(rewards_value);
 $new$;
 if strpos(definition,old)=0 then raise exception 'Raid save definition changed; review before migration';end if;
 execute replace(definition,old,replacement);
 definition:=pg_get_functiondef('public.bf_room_raid_claim_reward(uuid,uuid)'::regprocedure);
 if strpos(definition,$old$reward:=r.raid->'rewards';$old$)=0 then raise exception 'Raid reward snapshot definition changed; review before migration';end if;
 definition:=replace(definition,$old$reward:=r.raid->'rewards';$old$,
   $new$reward:=public.bf_room_raid_cosmetic_rewards(r.raid->'rewards');$new$);
 old:=$old$if nullif(reward->>'cosmetic_key','') is not null then
  select * into item from public.bf_cosmetic_catalog where key=reward->>'cosmetic_key';
  if item.key is null then raise exception 'Configured cosmetic unavailable; your reward is retained';end if;
  insert into public.bf_cosmetic_items(user_id,key,kind,source_exploration) values(p_user,item.key,item.kind,md5('room-raid-cosmetic:'||p_room)::uuid) on conflict(user_id,source_exploration) do nothing;
 end if;$old$;
 replacement:=$new$for item in select reward_style.* from public.bf_cosmetic_catalog reward_style
   join jsonb_array_elements_text(reward->'cosmetic_keys') x(key) on reward_style.key=x.key loop
  insert into public.bf_cosmetic_items(user_id,key,kind,source_exploration)
   values(p_user,item.key,item.kind,md5('room-raid-cosmetic:'||p_room||':'||item.key)::uuid)
   on conflict(user_id,source_exploration) do nothing;
 end loop;$new$;
 if strpos(definition,old)=0 then raise exception 'Raid claim definition changed; review before migration';end if;
 execute replace(definition,old,replacement);
 definition:=pg_get_functiondef('public.bf_admin_room_raid_catalog()'::regprocedure);
 old:=$old$jsonb_build_object('parentless_standalone_variants',true$old$;
 if strpos(definition,old)=0 then raise exception 'Raid catalog definition changed; review before migration';end if;
 execute replace(replace(definition,old,$new$jsonb_build_object('multiple_cosmetics',true,'parentless_standalone_variants',true$new$),
   $old$'kind',kind)$old$,$new$'kind',kind,'exclusive',exclusive)$new$);
 definition:=pg_get_functiondef('public.bf_explore_cosmetic(uuid,uuid)'::regprocedure);
 old:='select * into c from public.bf_cosmetic_catalog order by gen_random_uuid() limit 1;';
 if strpos(definition,old)=0 then raise exception 'Exploration drop definition changed; review before migration';end if;
 execute replace(definition,old,
   'select * into c from public.bf_cosmetic_catalog where not exclusive order by gen_random_uuid() limit 1; if c.key is null then return null;end if;');
 definition:=pg_get_functiondef('public.bf_reward_odds_pre_variants()'::regprocedure);
 old:='select count(*) into styles from public.bf_cosmetic_catalog;';
 if strpos(definition,old)=0 or strpos(definition,'from public.bf_cosmetic_catalog group by kind')=0 then
   raise exception 'Cosmetic odds definition changed; review before migration';end if;
 definition:=replace(definition,old,'select count(*) into styles from public.bf_cosmetic_catalog where not exclusive;');
 definition:=replace(definition,'from public.bf_cosmetic_catalog group by kind','from public.bf_cosmetic_catalog where not exclusive group by kind');
 execute replace(definition,'every catalog style is equally likely','every non-exclusive catalog style is equally likely');
end $patch$;

create or replace function public.bf_admin_card_sticker_save(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_key text;v_name text;v_path text;v_existing public.bf_cosmetic_catalog;v_exclusive boolean;
begin
 if auth.uid() is null or not public.bf_is_admin() then raise exception 'Admin access required';end if;
 if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Invalid sticker details';end if;
 v_key:=nullif(trim(p_payload->>'key'),'');v_name:=trim(coalesce(p_payload->>'display_name',''));v_path:=nullif(trim(p_payload->>'image_path'),'');
 if length(v_name) not between 1 and 60 then raise exception 'Sticker name must be 1 to 60 characters';end if;
 if v_key is null or v_key !~ '^custom-sticker-[0-9a-f-]{36}$' then raise exception 'Unknown card sticker';end if;
 select * into v_existing from public.bf_cosmetic_catalog where key=v_key for update;
 if v_existing.key is not null and v_existing.kind<>'sticker' then raise exception 'Unknown card sticker';end if;
 if p_payload?'exclusive' and jsonb_typeof(p_payload->'exclusive') is distinct from 'boolean' then
   raise exception 'Exclusive must be true or false';end if;
 v_exclusive:=coalesce((p_payload->>'exclusive')::boolean,v_existing.exclusive,false);
 if v_path is null or not exists(select 1 from storage.objects o where o.bucket_id='card-stickers' and o.name=v_path
   and (o.name=v_existing.image_path or (o.owner_id=auth.uid()::text and o.name ~
     ('^admin/'||auth.uid()::text||'/[a-f0-9-]{36}[.](png|jpg|webp)$')))
   and o.metadata->>'mimetype' in('image/png','image/jpeg','image/webp')
   and (o.metadata->>'size')::bigint between 1 and 8388608) then
   raise exception 'The uploaded sticker image is missing or invalid';end if;
 insert into public.bf_cosmetic_catalog(key,kind,name,symbol,image_path,exclusive)
   values(v_key,'sticker',v_name,'✦',v_path,v_exclusive)
   on conflict(key) do update set name=excluded.name,image_path=excluded.image_path,exclusive=excluded.exclusive;
 return jsonb_build_object('key',v_key,'display_name',v_name,'image_path',v_path,'exclusive',v_exclusive);
end $$;
revoke all on function public.bf_admin_card_sticker_save(jsonb) from public,anon,authenticated;
grant execute on function public.bf_admin_card_sticker_save(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
