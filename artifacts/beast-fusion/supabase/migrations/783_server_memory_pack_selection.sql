begin;
create or replace function public.bf_catalog_recipient(p_user uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  with owned as materialized(
    select c.id,c.source_catalog_id,c.category,c.element,c.rarity,c.copies,
      c.is_golden,c.is_monochrome,c.discovery_identity
    from public.cards c where c.owner_id=p_user
  ), grades as materialized(
    select distinct card_id from public.bf_card_grades where owner_id=p_user
  )
  select jsonb_build_object(
    'owned',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',c.id,'source_catalog_id',c.source_catalog_id,'category',c.category,
        'element',c.element,'rarity',c.rarity,'copies',c.copies,
        'is_golden',c.is_golden,'is_monochrome',c.is_monochrome,
        'graded',g.card_id is not null,
        'starter',exists(select 1 from public.bf_starter_species s where s.identity=c.discovery_identity),
        'retired',coalesce(d.retired,false),'has_art',d.image_path is not null
      ) order by c.id)
      from owned c left join grades g on g.card_id=c.id
      left join public.bf_shared_defaults d on d.identity=c.discovery_identity
    ),'[]'::jsonb),
    'graded_catalog_ids',coalesce((
      select jsonb_agg(source_catalog_id order by source_catalog_id) from(
        select distinct c.source_catalog_id from owned c
        join grades g on g.card_id=c.id where c.source_catalog_id is not null
      ) graded
    ),'[]'::jsonb),
    'exclude_custom',coalesce((
      select exclude_public_custom_cards from public.bf_custom_reward_preferences where user_id=p_user
    ),false)
  )
$$;
revoke all on function public.bf_catalog_recipient(uuid) from public,anon,authenticated;

create or replace function public.bf_catalog_memory_prepare(p_user uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  with r as materialized(select public.bf_catalog_recipient(p_user) value)
  select jsonb_build_object(
    'revision',(select revision from public.bf_catalog_memory_revision where singleton),
    'recipient',r.value,'signature',md5(r.value::text)
  ) from r
$$;
revoke all on function public.bf_catalog_memory_prepare(uuid) from public,anon,authenticated;
grant execute on function public.bf_catalog_memory_prepare(uuid) to service_role;

-- Never enumerate the catalog to validate a proposed draw. These are point
-- lookups by chosen catalog/card ID, plus recipient-scoped ownership indexes.
create or replace function public.bf_catalog_validate_pack_pick(p_user uuid,p_key text,p_choice jsonb)
returns table(catalog_id uuid,card_id uuid,rarity text,weight integer,duplicate boolean)
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  k public.bf_crate_types;
  c public.cards;
  a public.bf_animal_catalog;
  d public.bf_shared_defaults;
  v_catalog uuid:=nullif(p_choice->>'catalog_id','')::uuid;
  v_duplicate boolean:=(p_choice->>'duplicate')::boolean;
  v_custom boolean;
  v_public_custom boolean;
  v_exclude boolean;
  v_art_only boolean;
  v_regular boolean;
  v_exclusive boolean;
  v_rarity text;
  v_element text;
  v_weight integer;
begin
  select * into strict k from public.bf_crate_types where key=p_key;
  if k.fusion_only then raise exception 'Fusion registry packs use their own selection policy';end if;
  select art_only into v_art_only from public.bf_catalog_presentation where singleton;
  select coalesce(exclude_public_custom_cards,false) into v_exclude
    from public.bf_custom_reward_preferences where user_id=p_user;
  if v_duplicate then
    select * into c from public.cards owned where owned.owner_id=p_user
      and ((v_catalog is not null and owned.source_catalog_id=v_catalog) or
        (v_catalog is null and owned.id=(p_choice->>'card_id')::uuid and owned.source_catalog_id is null))
      and owned.category='Animal' and not owned.is_golden and not owned.is_monochrome
      and owned.copies<99
      and not exists(select 1 from public.bf_card_grades g where g.card_id=owned.id and g.owner_id=owned.owner_id)
      limit 1 for update;
    if not found then raise sqlstate 'PBC03' using message='Reward ownership changed';end if;
    if exists(select 1 from public.bf_shared_defaults art where art.identity=c.discovery_identity and art.retired) then
      raise sqlstate 'PBC02' using message='Reward catalog changed';
    end if;
    v_rarity:=c.rarity;v_element:=c.element;
  else
    if v_catalog is null or p_key='fusion' or exists(
      select 1 from public.cards owned where owned.owner_id=p_user and owned.source_catalog_id=v_catalog
    ) then raise sqlstate 'PBC03' using message='Reward ownership changed';end if;
  end if;
  if v_catalog is null then
    if not v_duplicate or p_key<>'fusion' or (v_art_only and not exists(
      select 1 from public.bf_shared_defaults art where art.identity=c.discovery_identity and art.image_path is not null
    )) then raise exception 'Ineligible duplicate reward';end if;
  else
    select * into a from public.bf_animal_catalog animal where animal.id=v_catalog;
    if not found then raise sqlstate 'PBC02' using message='Reward catalog changed';end if;
    select * into d from public.bf_shared_defaults art where art.identity='animal:'||a.id::text;
    select exists(select 1 from public.bf_custom_public_card_details custom where custom.catalog_id=a.id)
      into v_custom;
    select exists(select 1 from public.bf_custom_public_card_details custom
      join public.bf_ranked_custom_requests request on request.id=custom.request_id
      where custom.catalog_id=a.id and request.status='approved' and request.is_public)
      into v_public_custom;
    if exists(select 1 from public.cards graded
      join public.bf_card_grades g on g.card_id=graded.id and g.owner_id=graded.owner_id
      where graded.owner_id=p_user and graded.source_catalog_id=a.id
    ) then raise sqlstate 'PBC03' using message='Reward eligibility changed';end if;
    v_regular:=not coalesce(d.retired,false) and not coalesce(d.exclusive,false)
      and (not v_custom or d.identity is not null)
      and (not v_art_only or nullif(btrim(d.image_path),'') is not null)
      and (not v_custom or not coalesce(v_exclude,false));
    v_exclusive:=p_key<>'fusion' and coalesce(d.exclusive,false)
      and a.id=any(k.exclusive_card_ids) and not coalesce(d.retired,false)
      and (not v_custom or v_public_custom)
      and (not v_art_only or nullif(btrim(d.image_path),'') is not null)
      and (not v_public_custom or not coalesce(v_exclude,false));
    if not coalesce(v_regular or v_exclusive,false) then
      raise sqlstate 'PBC02' using message='Reward catalog changed';
    end if;
    if not v_duplicate then v_rarity:=a.rarity;v_element:=a.element;end if;
  end if;
  v_weight:=case when k.rarity_weights is null then 1 else coalesce(k.rarity_weights[
    array_position(array['common','uncommon','rare','epic','mythical','legendary'],v_rarity)],0) end;
  if v_weight<=0 or (k.element is not null and k.element<>v_element) then
    raise exception 'Ineligible reward element or rarity';
  end if;
  return query select v_catalog,c.id,v_rarity,v_weight,v_duplicate;
end $$;
revoke all on function public.bf_catalog_validate_pack_pick(uuid,text,jsonb) from public,anon,authenticated;

-- The first missing decision aborts the entire attempted action. Only the
-- trusted API receives its private context, chooses in RAM, and retries. Nothing
-- is charged or granted until an attempt commits the complete original action.
create or replace function public.bf_catalog_memory_pack_pick(
  p_user uuid,p_key text,p_duplicate boolean,p_use_rarity boolean
) returns table(catalog_id uuid,card_id uuid,rarity text,weight integer,duplicate boolean)
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  context jsonb:=nullif(current_setting('bf.catalog_memory',true),'')::jsonb;
  recipient jsonb:=public.bf_catalog_recipient(p_user);
  canonical_owned jsonb;
  signature text;
  slot integer:=coalesce(nullif(current_setting('bf.catalog_draw_slot',true),''),'0')::integer;
  choice jsonb;
  seed text:=nullif(current_setting('bf.crate_preload_seed',true),'');
  counter bigint:=coalesce(nullif(current_setting('bf.crate_preload_rng_counter',true),''),'0')::bigint;
begin
  if context is null or context->>'user_id'<>p_user::text or context->>'key'<>p_key or seed is null then
    raise exception 'Server reward context required';
  end if;
  select coalesce(jsonb_agg(value-'id' order by (value-'id')::text),'[]'::jsonb)
    into canonical_owned from jsonb_array_elements(recipient->'owned');
  signature:=md5(jsonb_build_object('recipient',jsonb_set(recipient,'{owned}',canonical_owned),
    'key',p_key,'duplicate',p_duplicate,'use_rarity',p_use_rarity,'seed',seed,'counter',counter)::text);
  choice:=context->'choices'->slot;
  if choice is null or choice->>'signature' is distinct from signature then
    raise sqlstate 'PBC01' using message='Server catalog decision required',
      detail=jsonb_build_object('signature',signature,'slot',slot,'key',p_key,
        'prefer_duplicate',p_duplicate,'use_rarity',p_use_rarity,'recipient',recipient,
        'seed',seed,'counter',counter,'legacy_seed',seed<>context->>'seed')::text;
  end if;
  perform set_config('bf.catalog_draw_slot',(slot+1)::text,true);
  -- Keep the original stream position for finish rolls, later draws and bonuses.
  perform public.bf_random_int((choice->>'total')::integer);
  return query select * from public.bf_catalog_validate_pack_pick(p_user,p_key,choice);
end $$;
revoke all on function public.bf_catalog_memory_pack_pick(uuid,text,boolean,boolean) from public,anon,authenticated;

-- Preserve the existing grant/mint/finish code and every legacy client. Only
-- a service-role action can install the private context used by this branch.
do $$
declare definition text:=pg_get_functiondef('public.bf_grant_crate_cards(uuid,text)'::regprocedure);
  anchor text:='  if fusion_only then';
  replacement text:=$patch$  if nullif(current_setting('bf.catalog_memory',true),'') is not null and not fusion_only then
   select * into pick from public.bf_catalog_memory_pack_pick(p_user,p_key,is_duplicate,use_rarity_chances);
  elsif fusion_only then$patch$;
begin
  if position(replacement in definition)>0 then null;
  elsif position(anchor in definition)>0 then execute replace(definition,anchor,replacement);
  else raise exception 'Unexpected grant definition; no reward changes applied';end if;
end $$;
do $$
begin
  if to_regprocedure('public.bf_crate_config_before_memory(text)') is null then
    alter function public.bf_crate_config(text) rename to bf_crate_config_before_memory;
  end if;
end $$;
create or replace function public.bf_crate_config(p_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare context jsonb:=nullif(current_setting('bf.catalog_memory',true),'')::jsonb;
begin
  if context->>'user_id'=auth.uid()::text and context->>'key'=p_key then return context->'offer';end if;
  return public.bf_crate_config_before_memory(p_key);
end $$;

create or replace function public.bf_catalog_memory_open(
  p_user uuid,p_request uuid,p_key text,p_revision bigint,p_signature text,
  p_offer jsonb,p_choices jsonb,p_seed text
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  k public.bf_crate_types;
  recipient jsonb;
  expected_cost integer;
  result jsonb;
begin
  if p_user is null or p_request is null or jsonb_typeof(p_choices)<>'array'
    or jsonb_array_length(p_choices)>100 or length(p_seed)<>64 then raise exception 'Invalid server pack request';end if;
  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
  if p_revision is distinct from(select revision from public.bf_catalog_memory_revision where singleton) then
    raise sqlstate 'PBC02' using message='Reward catalog changed';
  end if;
  perform set_config('request.jwt.claim.sub',p_user::text,true);
  recipient:=public.bf_catalog_recipient(p_user);
  if p_signature is distinct from md5(recipient::text) then
    raise sqlstate 'PBC03' using message='Reward ownership changed';
  end if;
  select * into strict k from public.bf_crate_types where key=p_key;
  select coalesce(k.fixed_cost,ceil(crate_cost*k.cost_multiplier)::integer)
    into expected_cost from public.bf_economy_rules limit 1;
  if k.fusion_only or p_key in('cosmetic','variant_pack','graded_card','mythic_plus','unique')
    or p_offer->>'key' is distinct from p_key
    or (p_offer->>'cost')::integer is distinct from expected_cost
    or (p_offer->>'card_count')::integer is distinct from k.card_count
    or (p_offer->>'guaranteed_new_cards')::integer is distinct from k.guaranteed_new_cards
    or (p_offer->>'guaranteed_duplicate_cards')::integer is distinct from k.guaranteed_duplicate_cards
    or (p_offer->>'duplicate_chance')::integer is distinct from k.duplicate_chance
    then raise exception 'Pack configuration changed';end if;
  perform set_config('bf.catalog_memory',jsonb_build_object('user_id',p_user,'key',p_key,
    'offer',p_offer,'choices',p_choices,'seed',p_seed)::text,true);
  perform set_config('bf.catalog_draw_slot','0',true);
  perform set_config('bf.crate_preload_seed',p_seed,true);
  perform set_config('bf.crate_preload_rng_counter','0',true);
  result:=public.bf_open_crate_inventory_item(p_request,p_key,false);
  return result;
end $$;
revoke all on function public.bf_catalog_memory_open(uuid,uuid,text,bigint,text,jsonb,jsonb,text)
  from public,anon,authenticated;
grant execute on function public.bf_catalog_memory_open(uuid,uuid,text,bigint,text,jsonb,jsonb,text)
  to service_role;
notify pgrst,'reload schema';
commit;
