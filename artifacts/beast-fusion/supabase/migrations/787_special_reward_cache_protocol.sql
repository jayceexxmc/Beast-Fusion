begin;
create or replace function public.bf_catalog_memory_snapshot_extended()
returns json language sql stable security definer set search_path=public,pg_temp as $$
 select json_build_object('base',public.bf_catalog_memory_snapshot_compact(),
 'special',json_build_object(
  'cosmetics',(select coalesce(json_agg(row_to_json(c)),'[]'::json) from(
    select kind,key,exclusive from public.bf_cosmetic_catalog)c),
  'fusions',(select coalesce(json_agg(row_to_json(f)),'[]'::json) from(
    select d.identity,d.rarity,coalesce(s.retired,false) retired
    from public.bf_discoveries d left join public.bf_shared_defaults s using(identity) where d.kind='fusion')f),
  'global_variant_parents',(select coalesce(json_agg(parent),'[]'::json) from(
    select distinct c.discovery_identity parent from public.cards c
    join(select distinct parent_identity from public.bf_card_variants
      where parent_identity not like 'animal:%') v on v.parent_identity=c.discovery_identity)p),
  'variants',(select coalesce(json_agg(row_to_json(v) order by v.label,v.id),'[]'::json) from(
    select v.id,v.parent_identity,v.label,v.image_path,v.active,v.founder_username,v.founder_id,v.discovered_at,
      v.exclusive or v.ranked_prize or v.raid_event_id is not null or v.room_raid_template_id is not null exclusive,
      v.ranked_prize,v.beastdoku_reward,v.art_uploaded_at,v.standalone_stats,v.raid_event_id,v.room_raid_template_id,
      coalesce(s.retired,false) retired,v.image_path is not null has_art,
      v.discovered_at is not null discovered,
      (lower(coalesce(v.label,'')) ~ '(^|[^[:alpha:]])animated([^[:alpha:]]|$)'
       or right(lower(coalesce(v.image_path,'')),4)='.gif') animated,
      coalesce(v.parent_identity like 'animal:%',false) animal_parent
    from public.bf_card_variants v left join public.bf_shared_defaults s on s.identity=v.parent_identity)v)
 ))
$$;
revoke all on function public.bf_catalog_memory_snapshot_extended() from public,anon,authenticated;
grant execute on function public.bf_catalog_memory_snapshot_extended() to service_role;

create or replace function public.bf_catalog_memory_variant_access(p_user uuid)
returns json language sql stable security definer set search_path=public,pg_temp as $$
 select json_build_object('revision',(select revision from public.bf_catalog_memory_revision where singleton and ready),
  'is_admin',exists(select 1 from public.bf_admin_users where user_id=p_user),
  'owned',(select coalesce(json_agg(json_build_object('id',o.variant_id,'copies',o.copies)),'[]'::json)
    from public.bf_variant_ownership o where o.user_id=p_user))
$$;
revoke all on function public.bf_catalog_memory_variant_access(uuid) from public,anon,authenticated;
grant execute on function public.bf_catalog_memory_variant_access(uuid) to service_role;

-- Recipient facts remain account-scoped. Include Fusion identity so the Node
-- selector can distinguish registry Fusions without reading the registry again.
do $$
declare definition text:=pg_get_functiondef('public.bf_catalog_recipient(uuid)'::regprocedure);
begin
 if position('''discovery_identity'',c.discovery_identity' in definition)=0 then
  execute replace(definition,'''id'',c.id,''source_catalog_id''',
    '''discovery_identity'',c.discovery_identity,''id'',c.id,''source_catalog_id''');
 end if;
end $$;

create or replace function public.bf_catalog_oracle_begin(p_revision bigint,p_seed text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_revision is distinct from(select revision from public.bf_catalog_memory_revision where singleton and ready) then
  raise sqlstate 'PBC02' using message='Reward catalog changed';
 end if;
 perform set_config('bf.catalog_oracle_enabled','true',true);
 perform set_config('bf.catalog_oracle_seed',p_seed,true);
 perform set_config('bf.catalog_oracle_claimed_variants','[]',true);
 perform set_config('bf.crate_preload_seed',p_seed,true);
 perform set_config('bf.crate_preload_rng_counter','0',true);
end $$;
revoke all on function public.bf_catalog_oracle_begin(bigint,text) from public,anon,authenticated;
grant execute on function public.bf_catalog_oracle_begin(bigint,text) to service_role;

create or replace function public.bf_catalog_oracle_choice(p_policy text,p_user uuid,p_params jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare recipient jsonb:=public.bf_catalog_recipient(p_user); normalized jsonb;
  slot integer:=coalesce(nullif(current_setting('bf.catalog_oracle_slot',true),''),'0')::integer;
  choices jsonb:=coalesce(nullif(current_setting('bf.catalog_oracle_choices',true),''),'[]')::jsonb;
  seed text:=coalesce(current_setting('bf.crate_preload_seed',true),'');
  counter bigint:=coalesce(nullif(current_setting('bf.crate_preload_rng_counter',true),''),'0')::bigint;
  claimed jsonb:=coalesce(nullif(current_setting('bf.catalog_oracle_claimed_variants',true),''),'[]')::jsonb;
  signature text;intent jsonb;answer jsonb;
begin
 if current_setting('bf.catalog_oracle_enabled',true) is distinct from 'true' then
  raise exception 'Cached reward selection is not enabled';
 end if;
 select coalesce(jsonb_agg(value-'id' order by (value-'id')::text),'[]'::jsonb)
 into normalized from jsonb_array_elements(recipient->'owned');
 signature:=md5(jsonb_build_object('policy',p_policy,'user',p_user,'params',p_params,
   'recipient',jsonb_set(recipient,'{owned}',normalized),
   'seed',case when p_policy in('offer','available_tiers') then '' else seed end,
   'counter',case when p_policy in('offer','available_tiers') then 0 else counter end,'claimed',claimed)::text);
 answer:=choices->slot;
 if answer->>'signature' is distinct from signature then
  if p_policy in('offer','available_tiers') then
   select value into answer from jsonb_array_elements(choices) where value->>'signature'=signature limit 1;
   if found then return nullif(answer->'value','null'::jsonb);end if;
  end if;
  intent:=jsonb_build_object('slot',slot,'signature',signature,'policy',p_policy,'user',p_user,
    'params',p_params,'recipient',recipient,'seed',seed,'counter',counter,'claimed_variants',claimed,
    'legacy_seed',seed is distinct from current_setting('bf.catalog_oracle_seed',true));
  raise sqlstate 'PBC11' using message='A trusted cached reward decision is required',detail=intent::text;
 end if;
 perform set_config('bf.catalog_oracle_slot',(slot+1)::text,true);
 return nullif(answer->'value','null'::jsonb);
end $$;
revoke all on function public.bf_catalog_oracle_choice(text,uuid,jsonb) from public,anon,authenticated;

create or replace function public.bf_catalog_oracle_missing(p_value jsonb)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_value is not null then
  raise sqlstate 'PBC12' using message='Selected reward is no longer eligible',
   detail=jsonb_build_object('slot',coalesce(nullif(current_setting('bf.catalog_oracle_slot',true),''),'1')::integer-1,
     'identity',coalesce(p_value->>'id',p_value->>'discovery_identity',p_value->>'card_id',
       p_value->>'catalog_id',p_value->>'kind'||':'||(p_value->>'key')))::text;
 end if;
end $$;
revoke all on function public.bf_catalog_oracle_missing(jsonb) from public,anon,authenticated;

create or replace function public.bf_catalog_oracle_animal_valid(p_user uuid,p_id uuid,p_rarity text default null)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(
  select 1 from public.bf_animal_catalog a
  left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
  left join public.bf_custom_public_card_details custom on custom.catalog_id=a.id
  where a.id=p_id and not coalesce(d.retired,false) and not coalesce(d.exclusive,false)
    and(custom.catalog_id is null or d.identity is not null)
    and(not coalesce((select art_only from public.bf_catalog_presentation where singleton),false)
      or nullif(btrim(d.image_path),'') is not null)
    and(custom.catalog_id is null or not exists(select 1 from public.bf_custom_reward_preferences
      where user_id=p_user and exclude_public_custom_cards))
    and not exists(select 1 from public.cards c join public.bf_card_grades g on g.card_id=c.id and g.owner_id=c.owner_id
      where c.owner_id=p_user and c.source_catalog_id=a.id)
    and(case when p_rarity is null then p_user is not null and nullif(btrim(d.image_path),'') is not null
      else a.rarity=p_rarity end)
    and(not exists(select 1 from public.cards c where c.owner_id=p_user and c.source_catalog_id=a.id
       and(p_rarity is null or c.rarity=p_rarity))
      or exists(select 1 from public.cards c where c.owner_id=p_user and c.source_catalog_id=a.id and c.copies<99
       and(p_rarity is null or c.rarity=p_rarity)))
 )
$$;
revoke all on function public.bf_catalog_oracle_animal_valid(uuid,uuid,text) from public,anon,authenticated;

create or replace function public.bf_catalog_oracle_pack_pick(p_user uuid,p_key text,p_duplicate boolean,p_use_rarity boolean,p_fusion boolean)
returns table(catalog_id uuid,card_id uuid,discovery_identity text,rarity text,weight integer,duplicate boolean)
language plpgsql security definer set search_path=public,pg_temp as $$
declare answer jsonb; actual uuid;valid boolean;
begin
 answer:=public.bf_catalog_oracle_choice('pack',p_user,jsonb_build_object('key',p_key,'duplicate',p_duplicate,'use_rarity',p_use_rarity));
 if answer is null then raise exception 'No eligible cards remain; no coins were spent';end if;
 if coalesce((answer->>'duplicate')::boolean,false) then
  actual:=(answer->>'card_id')::uuid;
  if not exists(select 1 from public.cards where id=actual and owner_id=p_user) then
   select c.id into actual from public.cards c where c.owner_id=p_user
    and c.source_catalog_id is not distinct from nullif(answer->>'catalog_id','')::uuid
    and(not p_fusion or c.discovery_identity=answer->>'discovery_identity')
    and c.rarity=answer->>'rarity' and not c.is_golden and not c.is_monochrome and c.copies<99
    and not exists(select 1 from public.bf_card_grades g where g.owner_id=p_user and g.card_id=c.id)
    order by c.created_at,c.id limit 1;
   answer:=jsonb_set(answer,'{card_id}',coalesce(to_jsonb(actual),'null'::jsonb));
  end if;
 end if;
 if p_fusion then
  select exists(select 1 from public.bf_discoveries d
   left join public.bf_shared_defaults s using(identity)
   where d.kind='fusion' and d.identity=answer->>'discovery_identity' and not coalesce(s.retired,false)
    and(case when (answer->>'duplicate')::boolean then exists(select 1 from public.cards c
     where c.id=(answer->>'card_id')::uuid and c.owner_id=p_user and c.category='Fusion'
       and c.discovery_identity=d.identity and c.copies<99 and not c.is_golden and not c.is_monochrome
       and not exists(select 1 from public.bf_card_grades g where g.card_id=c.id and g.owner_id=p_user))
    else not exists(select 1 from public.cards c where c.owner_id=p_user and c.category='Fusion' and c.discovery_identity=d.identity) end))
   into valid;
  if not valid then perform public.bf_catalog_oracle_missing(answer);end if;
 else
  select v.card_id into actual from public.bf_catalog_validate_pack_pick(p_user,p_key,answer) v;
  if (answer->>'duplicate')::boolean then answer:=jsonb_set(answer,'{card_id}',to_jsonb(actual));end if;
 end if;
 perform public.bf_random_int((answer->>'total')::integer);
 return query select nullif(answer->>'catalog_id','')::uuid,nullif(answer->>'card_id','')::uuid,
   answer->>'discovery_identity',answer->>'rarity',(answer->>'weight')::integer,(answer->>'duplicate')::boolean;
end $$;
revoke all on function public.bf_catalog_oracle_pack_pick(uuid,text,boolean,boolean,boolean) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
