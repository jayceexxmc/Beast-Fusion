begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create or replace function public.bf_catalog_memory_snapshot_extended()
returns json language sql stable security definer set search_path=public,pg_temp as $$
 select json_build_object(
  'base',public.bf_catalog_memory_snapshot_compact(),
  'special',json_build_object(
   'cosmetics',(select coalesce(json_agg(row_to_json(c)),'[]'::json) from(
     select kind,key,name,symbol,image_path,exclusive,particle_duration_ms from public.bf_cosmetic_catalog)c),
   'fakimals',(select coalesce(json_agg(row_to_json(f) order by f.created_at desc,f.name,f.id),'[]'::json)
     from(select id,name,element,secondary_element,tertiary_element,power,rarity,image_path,
       still_image_path,animated_image_path,complex_ability_id,created_at,updated_at
       from public.bf_fakimal_catalog)f),
   'trophies',(select coalesce(json_agg(row_to_json(t) order by t.created_at desc,t.id),'[]'::json)
     from(select id,name,image_path,active,created_at,updated_at,is_public,owner_id,machine_id
       from public.bf_trophy_catalog)t),
   'trophy_machines',(select coalesce(json_agg(row_to_json(m) order by m.sort_order,m.created_at,m.id),'[]'::json)
     from(select id,name,roll_cost,image_path,active,sort_order,created_at,updated_at
       from public.bf_trophy_machines)m),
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
  )
 )
$$;
revoke all on function public.bf_catalog_memory_snapshot_extended() from public,anon,authenticated;
grant execute on function public.bf_catalog_memory_snapshot_extended() to service_role;

create or replace function public.bf_catalog_memory_fakimal_access(p_user uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object(
   'claimed_ids',(select coalesce(jsonb_agg(catalog_id order by catalog_id),'[]'::jsonb)
     from public.bf_fakimal_unique_claims)
 )
$$;
revoke all on function public.bf_catalog_memory_fakimal_access(uuid) from public,anon,authenticated;
grant execute on function public.bf_catalog_memory_fakimal_access(uuid) to service_role;

create or replace function public.bf_catalog_memory_trophy_access(p_user uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object(
   'revision',(select revision from public.bf_catalog_memory_revision where singleton and ready),
   'owned',(select coalesce(jsonb_agg(jsonb_build_object(
       'id',p.trophy_id,'quantity',p.quantity,'invaluable_quantity',p.invaluable_quantity,
       'monochrome_quantity',p.monochrome_quantity) order by p.trophy_id),'[]'::jsonb)
     from public.bf_player_trophies p where p.user_id=p_user)
 )
$$;
revoke all on function public.bf_catalog_memory_trophy_access(uuid) from public,anon,authenticated;
grant execute on function public.bf_catalog_memory_trophy_access(uuid) to service_role;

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
  when p_policy='fakimal' then 'fakimal:'||coalesce(p_params->>'rarity','ordinary')
  when p_policy='trophy' then 'trophy:'||coalesce(p_params->>'machine_id','')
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
 elsif p_policy='trophy' then
  select value into answer from jsonb_array_elements(choices)
   where p_params->>'exclude_id' is null or value->>'id' is distinct from p_params->>'exclude_id'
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

create or replace function public.bf_catalog_trophy_pick(p_user uuid,p_machine uuid,p_exclude_id uuid default null)
returns public.bf_trophy_catalog
language plpgsql security definer set search_path=public,pg_temp as $$
declare chosen public.bf_trophy_catalog; selection jsonb;
begin
 if p_user is distinct from auth.uid() then raise exception 'Trophy selection is not available';end if;
 if current_setting('bf.catalog_oracle_enabled',true)='true' then
   selection:=public.bf_catalog_oracle_choice('trophy',p_user,
     jsonb_build_object('machine_id',p_machine,'exclude_id',p_exclude_id));
   if selection is null then return null;end if;
   select * into chosen from public.bf_trophy_catalog t
    where t.id=(selection->>'id')::uuid and t.machine_id=p_machine and t.active and t.is_public;
   if not found then perform public.bf_catalog_oracle_missing(selection);end if;
   return chosen;
 end if;
 select * into chosen from public.bf_trophy_catalog t
  where t.machine_id=p_machine and t.active and t.is_public
    and(p_exclude_id is null or t.id<>p_exclude_id)
  order by random(),t.id limit 1;
 return chosen;
end $$;
revoke all on function public.bf_catalog_trophy_pick(uuid,uuid,uuid) from public,anon,authenticated;

do $migration$
declare definition text; original text;
begin
 definition:=pg_get_functiondef('public.bf_buy_fakimal_pack(uuid,text)'::regprocedure);
 original:=definition;
 definition:=replace(definition,'v_jackpot boolean:=false; v_card_json jsonb;',
   'v_jackpot boolean:=false; v_card_json jsonb; v_choice jsonb;');
 definition:=replace(definition,
 $old$  select * into v_fakimal from public.bf_fakimal_catalog f
  where f.rarity<>'one_of_one' and f.complex_ability_id is not null
    and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
    and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)
  order by random() limit 1 for update of f;
  if not found then raise exception 'Ordinary-rarity Fakimals have not been added yet. You have not been charged.'; end if;$old$,
 $new$  if current_setting('bf.catalog_oracle_enabled',true)='true' then
    v_choice:=public.bf_catalog_oracle_choice('fakimal',v_uid,'{"rarity":"ordinary"}');
    if v_choice is null then raise exception 'Ordinary-rarity Fakimals have not been added yet. You have not been charged.';end if;
    select * into v_fakimal from public.bf_fakimal_catalog f
      where f.id=(v_choice->>'id')::uuid and f.rarity<>'one_of_one'
        and f.complex_ability_id is not null
        and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
        and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)
      for update of f;
    if not found then perform public.bf_catalog_oracle_missing(v_choice);end if;
  else
    select * into v_fakimal from public.bf_fakimal_catalog f
      where f.rarity<>'one_of_one' and f.complex_ability_id is not null
        and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
        and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)
      order by random() limit 1 for update of f;
    if not found then raise exception 'Ordinary-rarity Fakimals have not been added yet. You have not been charged.';end if;
  end if;$new$);
 definition:=replace(definition,
 $old$  if public.bf_random_int(v_denominator)<7 then
    for v_card_json in
      select jsonb_build_object('id',f.id) from public.bf_fakimal_catalog f
      where f.rarity='one_of_one' and f.complex_ability_id is not null
        and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
        and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)
      order by random()
    loop
      perform 1 from public.bf_fakimal_catalog where id=(v_card_json->>'id')::uuid for update;
      if not exists(select 1 from public.bf_fakimal_unique_claims where catalog_id=(v_card_json->>'id')::uuid) then
        select * into v_fakimal from public.bf_fakimal_catalog where id=(v_card_json->>'id')::uuid;
        v_jackpot:=true;
        exit;
      end if;
    end loop;
  end if;$old$,
 $new$  if public.bf_random_int(v_denominator)<7 then
    if current_setting('bf.catalog_oracle_enabled',true)='true' then
      v_choice:=public.bf_catalog_oracle_choice('fakimal',v_uid,'{"rarity":"one_of_one"}');
      if v_choice is not null then
        select * into v_fakimal from public.bf_fakimal_catalog f
          where f.id=(v_choice->>'id')::uuid and f.rarity='one_of_one'
            and f.complex_ability_id is not null
            and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
            and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)
          for update of f;
        if not found then perform public.bf_catalog_oracle_missing(v_choice);end if;
        v_jackpot:=true;
      end if;
    else
      for v_card_json in
        select jsonb_build_object('id',f.id) from public.bf_fakimal_catalog f
        where f.rarity='one_of_one' and f.complex_ability_id is not null
          and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
          and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)
        order by random()
      loop
        perform 1 from public.bf_fakimal_catalog where id=(v_card_json->>'id')::uuid for update;
        if not exists(select 1 from public.bf_fakimal_unique_claims where catalog_id=(v_card_json->>'id')::uuid) then
          select * into v_fakimal from public.bf_fakimal_catalog where id=(v_card_json->>'id')::uuid;
          v_jackpot:=true;
          exit;
        end if;
      end loop;
    end if;
  end if;$new$);
 if definition=original or position('bf.catalog_oracle_enabled' in definition)=0
   or position('bf_catalog_oracle_choice(''fakimal''' in definition)=0 then
   raise exception 'Could not safely add in-memory Fakimal selection';
 end if;
 execute definition;
end
$migration$;

do $migration$
declare signature text; definition text; original text;
begin
 foreach signature in array array[
   'public.bf_trophy_buy(uuid,uuid)',
   'public.bf_trophy_free_roll(uuid,uuid)',
   'public.bf_trophy_buy_retired(uuid,uuid,text)'
 ] loop
  definition:=pg_get_functiondef(signature::regprocedure);
  original:=definition;
  if signature like '%retired%' then
   definition:=replace(definition,
    $old$select * into prize
      from public.bf_trophy_catalog
      where machine_id=p_machine_id and active and is_public and id<>spotlight_id
      order by random(),id limit 1;$old$,
    $new$select * into prize from public.bf_catalog_trophy_pick(uid,machine.id,spotlight_id);$new$);
   definition:=replace(definition,
    $old$select * into prize
    from public.bf_trophy_catalog
    where machine_id=p_machine_id and active and is_public
    order by random(),id limit 1;$old$,
    $new$select * into prize from public.bf_catalog_trophy_pick(uid,machine.id,null);$new$);
  else
   definition:=replace(definition,
    $old$select * into prize
        from public.bf_trophy_catalog
        where active and is_public and machine_id=machine.id and id<>spotlight_id
        order by random(),id
        limit 1;$old$,
    $new$select * into prize from public.bf_catalog_trophy_pick(uid,machine.id,spotlight_id);$new$);
   definition:=replace(definition,
    $old$select * into prize from public.bf_trophy_catalog
      where active and is_public and machine_id=machine.id order by random(),id limit 1;$old$,
    $new$select * into prize from public.bf_catalog_trophy_pick(uid,machine.id,null);$new$);
  end if;
  if definition=original or
     position('bf_catalog_trophy_pick(uid,machine.id,spotlight_id)' in definition)=0 or
     position('bf_catalog_trophy_pick(uid,machine.id,null)' in definition)=0 then
   raise exception 'Could not safely move Trophy Machine selection to memory for %',signature;
  end if;
  execute definition;
 end loop;
end
$migration$;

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
  if (to_jsonb(old)-array['founder_id','founder_username','updated_at'])
    =(to_jsonb(new)-array['founder_id','founder_username','updated_at']) then return null;end if;
 end if;
 update public.bf_catalog_memory_revision set revision=revision+1 where singleton;
 return null;
end $$;
revoke all on function public.bf_special_catalog_changed() from public,anon,authenticated;

create or replace trigger bf_fakimals_memory_changed after insert or update or delete on public.bf_fakimal_catalog
 for each row execute function public.bf_special_catalog_changed();
create or replace trigger bf_trophies_memory_changed after insert or update or delete on public.bf_trophy_catalog
 for each row execute function public.bf_special_catalog_changed();
create or replace trigger bf_trophy_machines_memory_changed after insert or update or delete on public.bf_trophy_machines
 for each row execute function public.bf_special_catalog_changed();

commit;
