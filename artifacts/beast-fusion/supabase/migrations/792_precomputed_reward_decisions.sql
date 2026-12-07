begin;
create or replace function public.bf_catalog_oracle_begin(p_revision bigint,p_seed text,p_plan jsonb)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_revision is distinct from(select revision from public.bf_catalog_memory_revision where singleton and ready) then
  raise sqlstate 'PBC02' using message='Reward catalog changed';
 end if;
 if jsonb_typeof(p_plan) is distinct from 'object'
   or jsonb_typeof(p_plan->'offers') is distinct from 'object'
   or jsonb_typeof(p_plan->'selections') is distinct from 'object' then
  raise exception 'Trusted reward choices are unavailable';
 end if;
 create temporary table if not exists bf_catalog_oracle_choice_plan_v1(plan jsonb) on commit drop;
 truncate table pg_temp.bf_catalog_oracle_choice_plan_v1;
 insert into pg_temp.bf_catalog_oracle_choice_plan_v1 values(p_plan);
 perform set_config('bf.catalog_oracle_enabled','true',true);
 perform set_config('bf.catalog_oracle_counts','{}',true);
 perform set_config('bf.catalog_oracle_slot','0',true);
 perform set_config('bf.catalog_oracle_claimed_variants','[]',true);
 perform set_config('bf.catalog_oracle_seed',p_seed,true);
 perform set_config('bf.crate_preload_seed',p_seed,true);
 perform set_config('bf.crate_preload_rng_counter','0',true);
end $$;
revoke all on function public.bf_catalog_oracle_begin(bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_catalog_oracle_begin(bigint,text,jsonb) to service_role;

create or replace function public.bf_catalog_validate_fusion_pack_pick(
 p_user uuid,p_key text,p_choice jsonb
) returns table(discovery_identity text,card_id uuid,rarity text,weight integer,duplicate boolean)
language plpgsql security definer set search_path=public,pg_temp as $$
declare k public.bf_crate_types; d public.bf_discoveries; c public.cards;
  v_identity text:=p_choice->>'identity'; dup boolean:=(p_choice->>'duplicate')::boolean;
  expected_weight integer; art_only boolean;
begin
 if p_user is distinct from auth.uid() then raise exception 'Not your collection';end if;
 select * into strict k from public.bf_crate_types where key=p_key and fusion_only;
 if v_identity is null then raise sqlstate 'PBC03' using message='Reward ownership changed';end if;
 select * into d from public.bf_discoveries discovery
  where discovery.kind='fusion' and discovery.identity=v_identity;
 if not found or public.bf_catalog_retired(v_identity) then
  raise sqlstate 'PBC02' using message='Reward catalog changed';
 end if;
 select presentation.art_only into art_only from public.bf_catalog_presentation presentation where singleton;
 if art_only and not exists(select 1 from public.bf_shared_defaults a
   where a.identity=v_identity and nullif(trim(a.image_path),'') is not null) then
  raise sqlstate 'PBC02' using message='Reward catalog changed';
 end if;
 expected_weight:=case when k.rarity_weights is null then 1
   else coalesce(k.rarity_weights[array_position(array['common','uncommon','rare','epic','mythical','legendary'],d.rarity)],0) end;
 if expected_weight<=0 or (p_choice->>'rarity') is distinct from d.rarity
   or (p_choice->>'weight')::integer is distinct from expected_weight then
  raise sqlstate 'PBC02' using message='Reward catalog changed';
 end if;
 if dup then
  select * into c from public.cards owned where owned.id=(p_choice->>'card_id')::uuid
   and owned.owner_id=p_user and owned.category='Fusion' and owned.discovery_identity=v_identity
   and owned.copies<99 for update;
  if not found then raise sqlstate 'PBC03' using message='Reward ownership changed';end if;
 else
  if p_choice->>'card_id' is not null or exists(select 1 from public.cards owned
    where owned.owner_id=p_user and owned.category='Fusion' and owned.discovery_identity=v_identity) then
   raise sqlstate 'PBC03' using message='Reward ownership changed';
  end if;
 end if;
 return query select v_identity,case when dup then c.id else null::uuid end,d.rarity,expected_weight,dup;
end $$;
revoke all on function public.bf_catalog_validate_fusion_pack_pick(uuid,text,jsonb) from public,anon,authenticated;

create or replace function public.bf_catalog_memory_fusion_pick(
 p_user uuid,p_key text,p_duplicate boolean,p_use_rarity boolean
) returns table(discovery_identity text,card_id uuid,rarity text,weight integer,duplicate boolean)
language plpgsql security definer set search_path=public,pg_temp as $$
declare context jsonb:=nullif(current_setting('bf.catalog_memory',true),'')::jsonb;
  recipient jsonb:=public.bf_catalog_recipient(p_user); canonical_owned jsonb;
  signature text; slot integer:=coalesce(nullif(current_setting('bf.catalog_draw_slot',true),''),'0')::integer;
  choice jsonb; seed text:=nullif(current_setting('bf.crate_preload_seed',true),'');
  counter bigint:=coalesce(nullif(current_setting('bf.crate_preload_rng_counter',true),''),'0')::bigint;
begin
 if context is null or context->>'mode'<>'mint' or context->>'user_id'<>p_user::text
   or context->>'key'<>p_key or seed is null then raise exception 'Server reward context required';end if;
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
 perform public.bf_random_int((choice->>'total')::integer);
 return query select * from public.bf_catalog_validate_fusion_pack_pick(p_user,p_key,choice);
end $$;
revoke all on function public.bf_catalog_memory_fusion_pick(uuid,text,boolean,boolean) from public,anon,authenticated;

-- Fusion-only crate draws use the same cached, one-card-at-a-time selection flow.
do $$
declare definition text:=pg_get_functiondef('public.bf_grant_crate_cards(uuid,text)'::regprocedure);
 anchor text:=$anchor$if nullif(current_setting('bf.catalog_memory',true),'') is not null and not fusion_only then$anchor$;
 replacement text:=$patch$if nullif(current_setting('bf.catalog_memory',true),'') is not null and fusion_only then
    select * into pick from public.bf_catalog_memory_fusion_pick(p_user,p_key,is_duplicate,use_rarity_chances);
   elsif nullif(current_setting('bf.catalog_memory',true),'') is not null and not fusion_only then$patch$;
begin
 if position(replacement in definition)>0 then null;
 elsif position(anchor in definition)>0 then execute replace(definition,anchor,replacement);
 else raise exception 'Unexpected cached crate selection definition';end if;
end $$;

create or replace function public.bf_catalog_memory_next_intent(p_index integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare context jsonb:=current_setting('bf.catalog_memory',true)::jsonb;
 offer jsonb:=context->'full_offer'; duplicate boolean; use_rarity boolean; detail text;
 before_counter text:=current_setting('bf.crate_preload_rng_counter',true);
begin
 perform set_config('bf.catalog_draw_slot','0',true);
 perform set_config('bf.catalog_memory',jsonb_set(context,'{choices}','[]'::jsonb)::text,true);
 duplicate:=p_index<=(offer->>'guaranteed_duplicate_cards')::integer
  or(p_index>(offer->>'guaranteed_duplicate_cards')::integer+(offer->>'guaranteed_new_cards')::integer
   and public.bf_random_int(100)<(offer->>'duplicate_chance')::integer);
 select key=any(array['wild','air','earth','water','enchanted','mythic']) and rarity_weights is not null
  into use_rarity from public.bf_crate_types where key=context->>'key';
 begin
  if (select fusion_only from public.bf_crate_types where key=context->>'key') then
   perform * from public.bf_catalog_memory_fusion_pick((context->>'user_id')::uuid,context->>'key',duplicate,use_rarity);
  else
   perform * from public.bf_catalog_memory_pack_pick((context->>'user_id')::uuid,context->>'key',duplicate,use_rarity);
  end if;
  raise exception 'Expected an unselected catalog draw';
 exception when sqlstate 'PBC01' then get stacked diagnostics detail=pg_exception_detail;
 end;
 perform set_config('bf.crate_preload_rng_counter',before_counter,true);
 return detail::jsonb;
end $$;
revoke all on function public.bf_catalog_memory_next_intent(integer) from public,anon,authenticated;

create or replace function public.bf_catalog_memory_open(
 p_user uuid,p_request uuid,p_key text,p_revision bigint,p_signature text,
 p_offer jsonb,p_choices jsonb,p_seed text
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare k public.bf_crate_types; recipient jsonb; expected_cost integer; result jsonb;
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
 select coalesce(k.fixed_cost,ceil(crate_cost*k.cost_multiplier)::integer) into expected_cost
  from public.bf_economy_rules limit 1;
 if p_key in('cosmetic','variant_pack','graded_card','mythic_plus','unique')
  or p_offer->>'key' is distinct from p_key
  or (p_offer->>'cost')::integer is distinct from expected_cost
  or (p_offer->>'card_count')::integer is distinct from k.card_count
  or (p_offer->>'guaranteed_duplicate_cards')::integer is distinct from k.guaranteed_duplicate_cards
  or (p_offer->>'duplicate_chance')::integer is distinct from k.duplicate_chance
  or (not k.fusion_only and (p_offer->>'guaranteed_new_cards')::integer is distinct from k.guaranteed_new_cards)
  or (k.fusion_only and ((p_offer->>'guaranteed_new_cards')::integer<0
    or (p_offer->>'guaranteed_new_cards')::integer>k.guaranteed_new_cards)) then
  raise exception 'Pack configuration changed';
 end if;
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
grant execute on function public.bf_catalog_memory_open(uuid,uuid,text,bigint,text,jsonb,jsonb,text) to service_role;

create or replace function public.bf_catalog_oracle_choice(p_policy text,p_user uuid,p_params jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare plan jsonb; choices jsonb; bucket text; key text; counts jsonb;
  slot integer; choice_index integer; claimed jsonb; answer jsonb;
begin
 if current_setting('bf.catalog_oracle_enabled',true) is distinct from 'true'
   or p_user is distinct from auth.uid() then
  raise exception 'Cached reward selection is not enabled';
 end if;
 select cached.plan into plan from pg_temp.bf_catalog_oracle_choice_plan_v1 cached limit 1;
 if plan is null then raise exception 'Trusted reward choices are unavailable';end if;
 if p_policy='offer' then
  key:=case when coalesce((p_params->>'ranked')::boolean,false) then 'ranked' else 'normal' end;
  return plan->'offers'->key->(p_params->>'key');
 elsif p_policy='available_tiers' then
  return plan->'available_tiers';
 end if;
 bucket:=case
  when p_policy='ranked_variant' then p_policy||':'||coalesce((p_params->>'animated')::boolean,false)
  when p_policy='level_card' then p_policy||':'||coalesce(p_params->>'rarity','')
  else p_policy end;
 choices:=plan->'selections'->bucket;
 if jsonb_typeof(choices)<>'array' or jsonb_array_length(choices)=0 then return null;end if;
 counts:=coalesce(nullif(current_setting('bf.catalog_oracle_counts',true),''),'{}')::jsonb;
 choice_index:=coalesce((counts->>bucket)::integer,0);
 claimed:=coalesce(nullif(current_setting('bf.catalog_oracle_claimed_variants',true),''),'[]')::jsonb;
 if p_policy='ranked_variant' then
  select value into answer from jsonb_array_elements(choices)
   where not exists(select 1 from jsonb_array_elements_text(claimed) claimed_id
     where claimed_id=value->>'id')
   offset choice_index limit 1;
 else
  answer:=choices->(choice_index%jsonb_array_length(choices));
 end if;
 if answer is null then return null;end if;
 perform set_config('bf.catalog_oracle_counts',
   jsonb_set(counts,array[bucket],to_jsonb(choice_index+1),true)::text,true);
 perform set_config('bf.catalog_oracle_slot',
   (coalesce(nullif(current_setting('bf.catalog_oracle_slot',true),''),'0')::integer+1)::text,true);
 return answer;
end $$;
revoke all on function public.bf_catalog_oracle_choice(text,uuid,jsonb) from public,anon,authenticated;

-- Founder attribution is not candidate eligibility. Keep it from invalidating
-- the whole 14k-animal snapshot after every first discovery.
create or replace function public.bf_special_catalog_changed()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_table_name='bf_card_variants' and tg_op='UPDATE' then
  if current_setting('bf.catalog_oracle_enabled',true)='true'
   and old.discovered_at is null and new.discovered_at is not null then
   perform set_config('bf.catalog_oracle_claimed_variants',
    (coalesce(nullif(current_setting('bf.catalog_oracle_claimed_variants',true),''),'[]')::jsonb
     ||jsonb_build_array(new.id))::text,true);
  end if;
  if (to_jsonb(old)-array['founder_id','founder_username','discovered_at','updated_at'])
    =(to_jsonb(new)-array['founder_id','founder_username','discovered_at','updated_at']) then return null;end if;
 end if;
 update public.bf_catalog_memory_revision set revision=revision+1 where singleton;
 return null;
end $$;
revoke all on function public.bf_special_catalog_changed() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
