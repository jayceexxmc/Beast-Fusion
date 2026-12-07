begin;

alter table public.bf_card_variants
  add column if not exists solo_raid_den_enemy boolean not null default false;

create or replace function public.bf_variant_info(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path=public,pg_temp
as $$
  select public.bf_variant_info_before_market_exclusive(v.id)
    || jsonb_build_object(
      'exclusive',v.exclusive or v.raid_event_id is not null
        or v.room_raid_template_id is not null or v.ranked_prize,
      'owned_quantity',coalesce((
        select o.copies from public.bf_variant_ownership o
        where o.user_id=auth.uid() and o.variant_id=v.id
      ),0),
      'beastdoku_reward',v.beastdoku_reward,
      'art_uploaded_at',v.art_uploaded_at,
      'solo_raid_den_enemy',v.solo_raid_den_enemy
    )
  from public.bf_card_variants v
  where v.id=p_id
$$;

create or replace function public.bf_admin_variant(p_action text,p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  result jsonb;
  variant_id uuid;
  set_exclusive boolean;
  set_beastdoku_reward boolean;
  set_solo_raid_den_enemy boolean;
  is_system_exclusive boolean;
  parent text;
  stats jsonb;
begin
  result:=public.bf_admin_variant_before_market_exclusive(p_action,p_payload);
  if p_action not in('create','update') then return result;end if;

  variant_id:=coalesce(nullif(p_payload->>'id',''),result->>'id')::uuid;
  select raid_event_id is not null or room_raid_template_id is not null or ranked_prize,
         beastdoku_reward,exclusive,solo_raid_den_enemy,parent_identity,standalone_stats
    into is_system_exclusive,set_beastdoku_reward,set_exclusive,set_solo_raid_den_enemy,parent,stats
    from public.bf_card_variants where id=variant_id for update;
  if not found then raise exception 'Variant not found';end if;

  if p_payload ? 'beastdoku_reward' then
    set_beastdoku_reward:=(p_payload->>'beastdoku_reward')::boolean;
  end if;
  if p_payload ? 'exclusive' then
    set_exclusive:=(p_payload->>'exclusive')::boolean;
  end if;
  if p_payload ? 'solo_raid_den_enemy' then
    set_solo_raid_den_enemy:=(p_payload->>'solo_raid_den_enemy')::boolean;
  end if;

  if set_solo_raid_den_enemy then
    if parent is not null or is_system_exclusive then
      raise exception 'Solo Raid Den enemies must be independent standalone cards';
    end if;
    if not public.bf_variant_stats_valid(stats) then
      raise exception 'Set valid standalone card stats before adding this card to Solo Raid Dens';
    end if;
    if set_beastdoku_reward then
      raise exception 'A standalone card cannot be both a Solo Raid Den enemy and a Beastdoku reward';
    end if;
    set_exclusive:=true;
  end if;
  if set_beastdoku_reward and is_system_exclusive then
    raise exception 'Raid and Ranked prize variants cannot be Beastdoku milestone rewards';
  end if;
  if set_beastdoku_reward then set_exclusive:=true;end if;
  if is_system_exclusive and not set_exclusive then
    raise exception 'Raid variants are always exclusive';
  end if;
  if set_beastdoku_reward and not set_exclusive then
    raise exception 'Beastdoku milestone variants must remain exclusive';
  end if;

  update public.bf_card_variants
     set exclusive=set_exclusive,
         beastdoku_reward=set_beastdoku_reward,
         solo_raid_den_enemy=set_solo_raid_den_enemy
   where id=variant_id;
  return public.bf_variant_info(variant_id);
end
$$;

create or replace function public.bf_solo_raid_variant_guard()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  claim_den uuid;
  restricted boolean;
begin
  select solo_raid_den_enemy into restricted
    from public.bf_card_variants where id=new.variant_id;
  if not coalesce(restricted,false) then return new;end if;
  begin
    claim_den:=nullif(current_setting('bf.solo_raid_claim_den',true),'')::uuid;
  exception when invalid_text_representation then
    claim_den:=null;
  end;
  if claim_den is null or not exists(
    select 1 from public.bf_solo_raid_dens d
    where d.id=claim_den and d.user_id=new.user_id and d.status='defeated'
      and d.enemies @> jsonb_build_array(jsonb_build_object('variant_id',new.variant_id))
  ) then
    raise exception 'This standalone card can only be earned by claiming its defeated Solo Raid Den';
  end if;
  return new;
end
$$;

drop trigger if exists bf_solo_raid_variant_ownership_guard on public.bf_variant_ownership;
create trigger bf_solo_raid_variant_ownership_guard
before insert on public.bf_variant_ownership
for each row execute function public.bf_solo_raid_variant_guard();

create or replace function public.bf_solo_raid_claim_variants(p_den uuid,p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  den public.bf_solo_raid_dens;
  item record;
  variant public.bf_card_variants;
  result jsonb:='[]'::jsonb;
  newly_owned boolean;
  old_context text:=coalesce(current_setting('bf.solo_raid_claim_den',true),'');
begin
  select * into den from public.bf_solo_raid_dens
   where id=p_den and user_id=p_user and status='defeated' for update;
  if den.id is null then raise exception 'The completed Den reward is unavailable';end if;

  perform set_config('bf.solo_raid_claim_den',den.id::text,true);
  for item in
    select distinct (enemy->>'variant_id')::uuid as id,
      enemy->>'name' as label,enemy->>'image_path' as image_path
    from jsonb_array_elements(coalesce(den.enemies,'[]'::jsonb)) as x(enemy)
    where nullif(enemy->>'variant_id','') is not null
    order by 1
  loop
    select * into variant from public.bf_card_variants
     where id=item.id and parent_identity is null and standalone_stats is not null
     for update;
    if variant.id is null then raise exception 'A standalone Den reward card is unavailable';end if;
    insert into public.bf_variant_ownership(user_id,variant_id)
      values(p_user,variant.id)
      on conflict(user_id,variant_id) do nothing;
    newly_owned:=found;
    result:=result||jsonb_build_array(jsonb_build_object(
      'id',variant.id,'label',coalesce(item.label,variant.label),
      'image_path',coalesce(item.image_path,case when variant.image_path is null then null else 'shared:'||variant.image_path end),
      'newly_owned',newly_owned
    ));
  end loop;
  perform set_config('bf.solo_raid_claim_den',old_context,true);
  return result;
exception when others then
  perform set_config('bf.solo_raid_claim_den',old_context,true);
  raise;
end
$$;

revoke all on function public.bf_solo_raid_claim_variants(uuid,uuid) from public,anon,authenticated;
revoke all on function public.bf_solo_raid_variant_guard() from public,anon,authenticated;

do $patch$
declare
  d text;
  anchor text;
  start_pos integer;
  end_pos integer;
begin
  d:=pg_get_functiondef('public.bf_solo_raid_state()'::regprocedure);
  anchor:=$old$return jsonb_build_object('active_den',active_value,'latest_critical',$old$;
  if position(anchor in d)=0 then raise exception 'Unexpected Solo Raid state return';end if;
  d:=replace(d,anchor,$new$return jsonb_build_object(
    'den_variants',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',v.id,'label',v.label,
      'image_path',case when v.image_path is null then null when v.image_path like 'shared:%' then v.image_path else 'shared:'||v.image_path end,
      'standalone_stats',v.standalone_stats,
      'owned',exists(select 1 from public.bf_variant_ownership o where o.user_id=uid and o.variant_id=v.id)
    ) order by v.label),'[]'::jsonb)
      from public.bf_card_variants v
      where v.solo_raid_den_enemy and v.parent_identity is null and v.active
        and public.bf_variant_stats_valid(v.standalone_stats)
        and nullif(trim(v.image_path),'') is not null),
    'active_den',active_value,'latest_critical',$new$);
  execute d;

  d:=pg_get_functiondef('public.bf_solo_raid_action(text,jsonb)'::regprocedure);
  anchor:=$old$ids_count integer;distinct_count integer;available_count integer;stamp timestamptz:=clock_timestamp();$old$;
  if position(anchor in d)=0 then raise exception 'Unexpected Solo Raid action declarations';end if;
  d:=replace(d,anchor,$new$ids_count integer;distinct_count integer;available_count integer;
  variant_count integer:=0;variant_distinct integer:=0;remaining_count integer;variant_ids uuid[]:='{}'::uuid[];
  variant_enemy_list jsonb;random_enemy_list jsonb;variant_rewards jsonb;stamp timestamptz:=clock_timestamp();$new$);

  anchor:=$old$if jsonb_typeof(p_payload->'card_ids')<>'array' then raise exception 'Choose at least one Care Den pet';end if;$old$;
  if position(anchor in d)=0 then raise exception 'Unexpected Solo Raid create pet validation';end if;
  d:=replace(d,anchor,$new$if p_payload ? 'enemy_variant_ids' then
    if jsonb_typeof(p_payload->'enemy_variant_ids')<>'array' then raise exception 'Choose valid standalone variant enemies';end if;
    select count(*)::integer,count(distinct value::uuid)::integer,
      coalesce(array_agg(distinct value::uuid),'{}'::uuid[])
      into variant_count,variant_distinct,variant_ids
      from jsonb_array_elements_text(p_payload->'enemy_variant_ids')x(value);
   end if;
   if variant_count<>variant_distinct or variant_count>enemy_count then
    raise exception 'Choose no more different standalone variants than the den enemy count';
   end if;
   if variant_count>0 and (select count(*) from public.bf_card_variants v
     where v.id=any(variant_ids) and v.solo_raid_den_enemy and v.parent_identity is null
      and v.active and public.bf_variant_stats_valid(v.standalone_stats)
      and nullif(trim(v.image_path),'') is not null)<>variant_count then
    raise exception 'One or more standalone cards are not available as Solo Raid Den enemies';
   end if;
   if jsonb_typeof(p_payload->'card_ids')<>'array' then raise exception 'Choose at least one Care Den pet';end if;$new$);

  anchor:=$old$select count(*) into available_count$old$;
  start_pos:=position(anchor in d);
  end_pos:=position($old$max_hp:=enemy_count::bigint*enemy_level*1000;$old$ in d);
  if start_pos=0 or end_pos<=start_pos then raise exception 'Unexpected Solo Raid enemy generation';end if;
  d:=substring(d from 1 for start_pos-1)||$new$remaining_count:=enemy_count-variant_count;
   select coalesce(jsonb_agg(jsonb_build_object(
      'identity','variant:'||v.id::text,'variant_id',v.id,'name',v.label,
      'image_path',case when v.image_path like 'shared:%' then v.image_path else 'shared:'||v.image_path end,
      'element',v.standalone_stats->>'element','category',coalesce(v.standalone_stats->>'category','Animal'),
      'hp',enemy_level::bigint*1000
    ) order by array_position(variant_ids,v.id)),'[]'::jsonb)
    into variant_enemy_list
    from public.bf_card_variants v where v.id=any(variant_ids);

   select count(*) into available_count
    from public.bf_active_animal_catalog a
    join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
     and nullif(trim(sd.image_path),'') is not null;
   if available_count<remaining_count then raise exception 'Not enough public-art animals are available in the catalog';end if;
   if remaining_count>0 then
    select coalesce(jsonb_agg(public.bf_raid_template('animal:'||picked.id::text)
      ||jsonb_build_object('hp',enemy_level::bigint*1000)),'[]'::jsonb)
      into random_enemy_list
      from (select a.id from public.bf_active_animal_catalog a
        join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
         and nullif(trim(sd.image_path),'') is not null
        order by gen_random_uuid() limit remaining_count)picked;
   else
    random_enemy_list:='[]'::jsonb;
   end if;
   enemy_list:=variant_enemy_list||random_enemy_list;
  $new$||substring(d from end_pos);

  anchor:=$old$result:=jsonb_build_object('den_id',den.id,'reward',jsonb_build_object($old$;
  start_pos:=position(anchor in d);
  end_pos:=position($old$update public.bf_solo_raid_awards set claimed_at=stamp,receipt=result->'reward' where den_id=den.id;$old$ in d);
  if start_pos=0 or end_pos<=start_pos then raise exception 'Unexpected Solo Raid claim receipt';end if;
  d:=substring(d from 1 for start_pos-1)||$new$variant_rewards:=public.bf_solo_raid_claim_variants(den.id,uid);
     result:=jsonb_build_object('den_id',den.id,'reward',jsonb_build_object(
      'coins',award.coin_reward,'coin_percent',den.coin_percent,'account_xp',award.account_xp,
      'pet_xp',award.pet_xp,'pet_count',member_count,'level_before',old_level,'level_after',new_level));
     result:=jsonb_set(result,'{reward,variants}',variant_rewards,true);
     $new$||substring(d from end_pos);
  execute d;
end
$patch$;

create or replace function public.bf_admin_raid_save(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
set timezone='America/New_York'
as $$
declare
  e public.bf_raid_events;
  v public.bf_card_variants;
  req uuid;
  w timestamptz;
  pub boolean;
  force_unlock boolean;
  standalone boolean:=coalesce((p_payload->>'prize_standalone')::boolean,false);
  boss_value jsonb;
  path text;
  prize_path text;
  label_value text;
  parent text;
  stats_payload jsonb;
  result jsonb;
  previous jsonb;
  request_payload jsonb;
  old_context text;
begin
  if not public.bf_is_admin() then raise exception 'Admin access required';end if;
  req:=(p_payload->>'request_id')::uuid;
  if req is null then raise exception 'Request identity required';end if;
  force_unlock:=coalesce((p_payload->>'unlock_locked')::boolean,false);
  parent:=nullif(trim(p_payload->>'prize_parent_identity'),'');
  if standalone then parent:=null;end if;
  perform pg_advisory_xact_lock(hashtextextended('raid-admin',752));
  request_payload:=p_payload-'request_id';
  select rr.result,rr.payload into result,previous from public.bf_raid_requests rr
   where user_id=auth.uid() and request_id=req;
  if found then
    if previous<>request_payload then raise exception 'Request already used for different settings';end if;
    return result;
  end if;

  w:=(p_payload->>'week')::date::timestamp at time zone 'America/New_York';
  if w is null or extract(isodow from w at time zone 'America/New_York')<>1 or
    (w<date_trunc('week',clock_timestamp() at time zone 'America/New_York') at time zone 'America/New_York' and not force_unlock) then
    raise exception 'Choose this week or a future Monday in Eastern';
  end if;
  pub:=coalesce((p_payload->>'publish')::boolean,false);
  if force_unlock and nullif(p_payload->>'id','') is null then raise exception 'Only an existing raid event can be unlocked';end if;
  if nullif(p_payload->>'boosted_element','') is not null and p_payload->>'boosted_element' not in('Air','Water','Earth') then
    raise exception 'Invalid boosted element';
  end if;

  boss_value:=public.bf_raid_template(p_payload->>'boss_identity');
  if public.bf_catalog_retired(p_payload->>'boss_identity') or
    (not standalone and public.bf_catalog_retired(parent)) then
    raise exception 'Choose non-retired catalog cards';
  end if;
  if not standalone then perform public.bf_raid_template(parent);end if;
  label_value:=trim(p_payload->>'prize_label');
  if label_value is null or length(label_value) not between 1 and (case when standalone then 40 else 48 end) then
    raise exception 'Prize label must be 1 to 40 characters for a standalone card or 1 to 48 for a linked variant';
  end if;
  if standalone then
    stats_payload:=p_payload->'prize_standalone_stats';
    if not public.bf_variant_stats_valid(stats_payload) then
      raise exception 'Standalone card stats require power 0–10, a valid rarity and distinct elements';
    end if;
    stats_payload:=jsonb_build_object(
      'name',label_value,'element',stats_payload->>'element',
      'secondary_element',stats_payload->>'secondary_element',
      'tertiary_element',stats_payload->>'tertiary_element',
      'power',(stats_payload->>'power')::integer,'rarity',stats_payload->>'rarity',
      'category','Animal','recipe','[]'::jsonb
    );
  end if;

  if nullif(p_payload->>'id','') is not null then
    select * into e from public.bf_raid_events where id=(p_payload->>'id')::uuid for update;
    if e.id is null then raise exception 'Raid not found';end if;
    if force_unlock and not (e.status='settled' or (e.status='published' and clock_timestamp()>=e.starts_at)) then
      raise exception 'Only a started or settled raid event can be unlocked';
    end if;
    if e.status<>'draft' and clock_timestamp()>=e.starts_at and not force_unlock then
      raise exception 'Started raid configuration is frozen';
    end if;
    select * into v from public.bf_card_variants where id=e.prize_variant_id for update;
  end if;

  path:=nullif(p_payload->>'boss_image_path','');
  prize_path:=nullif(p_payload->>'prize_image_path','');
  if prize_path is null then raise exception 'Upload the event prize artwork';end if;
  if exists(select 1 from (values(path,false),(prize_path,true)) as p(path,is_variant)
    where p.path is not null and not exists(
      select 1 from storage.objects o where o.bucket_id='catalog-art' and o.name=p.path
        and (o.owner_id=auth.uid()::text or p.path=v.image_path or 'shared:'||p.path=e.boss->>'image_path')
        and (storage.foldername(o.name))[1] in('catalog',auth.uid()::text)
        and ((p.is_variant and o.metadata->>'mimetype' in('image/png','image/jpeg','image/webp','image/gif','video/mp4'))
          or (not p.is_variant and o.metadata->>'mimetype' in('image/png','image/jpeg','image/webp')))
        and (o.metadata->>'size')::bigint between 1 and 8388608
    )) then
    raise exception 'Use admin-uploaded PNG/JPEG/WebP or GIF prize art and PNG/JPEG/WebP boss art up to 8 MB';
  end if;
  if path is not null then boss_value:=jsonb_set(boss_value,'{image_path}',to_jsonb('shared:'||path));end if;

  if e.id is not null then
    old_context:=coalesce(current_setting('bf.raid_config_event',true),'');
    perform set_config('bf.raid_config_event',e.id::text,true);
    update public.bf_card_variants
      set parent_identity=parent,label=label_value,image_path=prize_path,active=pub,
        standalone_stats=case when standalone then stats_payload else null end
      where id=v.id returning * into v;
    perform public.bf_variant_sync_card_rows(v.id);
    perform set_config('bf.raid_config_event',old_context,true);
  else
    insert into public.bf_raid_events(starts_at,ends_at,boss,last_tick_at,created_by)
      values(w,w+interval '7 days',boss_value,w,auth.uid()) returning * into e;
    insert into public.bf_card_variants(parent_identity,label,image_path,created_by,create_request,raid_event_id,active,standalone_stats)
      values(parent,label_value,prize_path,auth.uid(),req,e.id,pub,case when standalone then stats_payload else null end)
      returning * into v;
  end if;

  if force_unlock then perform set_config('bf.raid_config_event',e.id::text,true);end if;
  update public.bf_raid_events set calendar_timezone='America/New_York',starts_at=w,ends_at=w+interval '7 days',
    boss=boss_value,prize_variant_id=v.id,
    prize_snapshot=jsonb_build_object('id',v.id,'label',v.label,'parent_identity',v.parent_identity,
      'parent_name',case when standalone then null else public.bf_variant_parent(v.parent_identity) end,
      'image_path','shared:'||v.image_path,'standalone',standalone,
      'standalone_stats',case when standalone then stats_payload else null end),
    base_snapshot=case when standalone then stats_payload else public.bf_raid_base_snapshot(parent) end,
    boosted_element=nullif(p_payload->>'boosted_element',''),
    status=case when force_unlock then e.status when pub then 'published' else 'draft' end,
    last_tick_at=case when force_unlock and e.status='settled' then e.last_tick_at
      when force_unlock and e.status='published' then greatest(w,least(w+interval '7 days',date_trunc('hour',clock_timestamp())))
      when pub then greatest(w,least(w+interval '7 days',date_trunc('hour',clock_timestamp()))) else w end
    where id=e.id;
  if force_unlock then perform set_config('bf.raid_config_event',coalesce(old_context,''),true);end if;
  result:=jsonb_build_object('id',e.id);
  insert into public.bf_raid_requests(user_id,request_id,payload,result)
    values(auth.uid(),req,request_payload,result);
  return result;
end
$$;

revoke all on function public.bf_solo_raid_claim_variants(uuid,uuid) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
