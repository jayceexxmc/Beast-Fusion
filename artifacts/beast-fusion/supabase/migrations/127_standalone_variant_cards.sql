begin;

-- A cosmetic variant remains equippable on its parent, but ownership also
-- grants one independent card. Parentless variants are standalone creatures.
create or replace function public.bf_variant_stats_valid(p_stats jsonb)
returns boolean
language sql
immutable
set search_path=public,pg_temp
as $$
 select coalesce(jsonb_typeof(p_stats)='object'
  and p_stats->>'element'=any(array['Air','Water','Earth'])
  and p_stats->>'rarity'=any(array['common','uncommon','rare','epic','legendary','mythical'])
  and coalesce(p_stats->>'power','') ~ '^(0|[1-9]|10)$'
  and (p_stats->>'secondary_element' is null or
    (p_stats->>'secondary_element'=any(array['Air','Water','Earth'])
      and p_stats->>'secondary_element'<>p_stats->>'element'))
  and (p_stats->>'tertiary_element' is null or
    ((p_stats->>'secondary_element')=any(array['Air','Water','Earth'])
      and p_stats->>'tertiary_element'=any(array['Air','Water','Earth'])
      and p_stats->>'tertiary_element'<>p_stats->>'element'
      and p_stats->>'tertiary_element'<>p_stats->>'secondary_element')),false);
$$;

alter table public.bf_card_variants alter column parent_identity drop not null;
alter table public.bf_card_variants add column if not exists standalone_stats jsonb;
alter table public.bf_card_variants
  drop constraint if exists bf_card_variants_standalone_stats_valid;
alter table public.bf_card_variants
  add constraint bf_card_variants_standalone_stats_valid
  check (standalone_stats is null or public.bf_variant_stats_valid(standalone_stats));
alter table public.bf_card_variants
  drop constraint if exists bf_card_variants_parent_or_stats;
alter table public.bf_card_variants
  add constraint bf_card_variants_parent_or_stats
  check (parent_identity is not null or standalone_stats is not null);

create unique index if not exists bf_standalone_variant_label_unique
  on public.bf_card_variants(lower(label))
  where parent_identity is null;

alter table public.cards add column if not exists standalone_variant_id uuid
  references public.bf_card_variants(id) on delete restrict;
create unique index if not exists bf_cards_owned_standalone_variant_unique
  on public.cards(owner_id,standalone_variant_id)
  where standalone_variant_id is not null;
alter table public.cards drop constraint if exists bf_secondary_element_valid;
alter table public.cards add constraint bf_secondary_element_valid check (
  secondary_element is null or (
    secondary_element=any(array['Air','Water','Earth'])
    and secondary_element<>element
    and (category='Fusion' or standalone_variant_id is not null)
  )
);

create or replace function public.bf_variant_effective_stats(p_variant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
declare v public.bf_card_variants; stats jsonb; others text[];
begin
 select * into v from public.bf_card_variants where id=p_variant;
 if v.id is null then return null;end if;
 if v.standalone_stats is not null then return v.standalone_stats;end if;
 if v.parent_identity is null then return null;end if;
 select jsonb_build_object('name',s.name,'element',s.element,'power',s.power,
   'rarity','common','category','Animal')
  into stats from public.bf_starter_species s where s.identity=v.parent_identity;
 if stats is not null then return stats;end if;
 begin
  stats:=public.bf_raid_base_snapshot(v.parent_identity);
 exception when others then
  if v.room_raid_template_id is not null then
   select base_snapshot into stats from public.bf_room_raid_catalog where id=v.room_raid_template_id;
  end if;
 end;
 if stats is null then return null;end if;
 if v.ranked_prize then
  select array_agg(e order by e) into others
    from unnest(array['Air','Water','Earth']) e where e<>stats->>'element';
  stats:=stats||jsonb_build_object('rarity','mythical','secondary_element',others[1],'tertiary_element',others[2]);
 end if;
 return stats;
end
$$;

create or replace function public.bf_variant_parent(p_identity text)
returns text
language sql
stable
security definer
set search_path=public,pg_temp
as $$
 select case when p_identity is null then 'Originals' else coalesce(s.name,x.name) end
 from (
  select 'animal:'||id::text identity,name from public.bf_animal_catalog
  union all select identity,name from public.bf_discoveries where kind='fusion'
  union all select identity,name from public.bf_starter_species
 ) x
 left join public.bf_shared_defaults s on s.identity=x.identity
 where x.identity=p_identity
 union all
 select 'Originals' where p_identity is null
 limit 1
$$;

create or replace function public.bf_variant_info(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path=public,pg_temp
as $$
 select public.bf_variant_info_before_ranked(p_id)||
   jsonb_build_object(
    'parent_identity',v.parent_identity,
    'parent_name',public.bf_variant_parent(v.parent_identity),
    'can_submit',false,
    'standalone',v.parent_identity is null,
    'standalone_stats',v.standalone_stats,
    'effective_stats',public.bf_variant_effective_stats(v.id),
    'ranked_prize',v.ranked_prize,
    'raid_event_id',v.raid_event_id,
    'room_raid_template_id',v.room_raid_template_id
   )
 from public.bf_card_variants v where v.id=p_id
$$;

create or replace function public.bf_variant_catalog(
 p_parent text default null,p_search text default '',p_page integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
declare pattern text:='%'||replace(replace(coalesce(p_search,''),'%',''),'_','')||'%';
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 if p_page is null or p_page<0 or p_page>100000 or length(p_search)>100 then
  raise exception 'Invalid variant filter';
 end if;
 return jsonb_build_object(
  'standalone_cards',true,
  'total',(select count(*) from public.bf_card_variants v
   where (v.active or public.bf_is_admin())
    and (p_parent is null
      or (p_parent='__standalone__' and v.parent_identity is null)
      or (p_parent<>'__standalone__' and v.parent_identity=p_parent))
    and (v.parent_identity is null or not public.bf_catalog_retired(v.parent_identity)
      or (p_parent is not null and p_parent<>'__standalone__' and
       (public.bf_is_admin() or exists(
        select 1 from public.bf_variant_ownership o
        join public.bf_card_variants owned on owned.id=o.variant_id
        where o.user_id=auth.uid() and owned.parent_identity=v.parent_identity
       ))))
    and v.label ilike pattern),
  'entries',(select coalesce(jsonb_agg(public.bf_variant_info(x.id) order by x.label,x.id),'[]')
   from(
    select v.id,v.label from public.bf_card_variants v
    where (v.active or public.bf_is_admin())
     and (p_parent is null
       or (p_parent='__standalone__' and v.parent_identity is null)
       or (p_parent<>'__standalone__' and v.parent_identity=p_parent))
     and (v.parent_identity is null or not public.bf_catalog_retired(v.parent_identity)
       or (p_parent is not null and p_parent<>'__standalone__' and
        (public.bf_is_admin() or exists(
         select 1 from public.bf_variant_ownership o
         join public.bf_card_variants owned on owned.id=o.variant_id
         where o.user_id=auth.uid() and owned.parent_identity=v.parent_identity
        ))))
     and v.label ilike pattern order by v.label,v.id limit 50 offset p_page*50
   )x)
 );
end
$$;

create or replace function public.bf_variant_make_card(p_user uuid,p_variant uuid,p_suppress_xp boolean default false)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare v public.bf_card_variants; stats jsonb; card_name text;
  old_grant text:=coalesce(current_setting('bf.rank_reward_grant',true),'');
  old_suppress text:=coalesce(current_setting('bf.card_xp_suppressed',true),'');
begin
 select * into v from public.bf_card_variants where id=p_variant;
 if v.id is null then raise exception 'Variant unavailable';end if;
 stats:=public.bf_variant_effective_stats(v.id);
 if not public.bf_variant_stats_valid(stats) then
  raise exception 'Variant stats are unavailable; an administrator must assign valid card stats';
 end if;
 card_name:=case when v.parent_identity is null then v.label
   else coalesce(public.bf_variant_parent(v.parent_identity),'Creature')||' · '||v.label end;
 card_name:=left(card_name,40);
 perform set_config('bf.rank_reward_grant',p_user::text,true);
 if p_suppress_xp then perform set_config('bf.card_xp_suppressed','true',true);end if;
 insert into public.cards(
  owner_id,name,element,secondary_element,tertiary_element,power,category,rarity,
  recipe,source_catalog_id,discovery_identity,shared_name,shared_image_path,
  image_path,species,art_seed,standalone_variant_id,copies
 ) values(
  p_user,card_name,stats->>'element',stats->>'secondary_element',stats->>'tertiary_element',
  (stats->>'power')::integer,'Animal',stats->>'rarity',null,null,
  'variant:'||v.id::text,card_name,v.image_path,null,v.label,
  (hashtext(v.id::text) & 2147483647),v.id,1
 )
 on conflict(owner_id,standalone_variant_id) where standalone_variant_id is not null do nothing;
 perform set_config('bf.rank_reward_grant',old_grant,true);
 perform set_config('bf.card_xp_suppressed',old_suppress,true);
exception when others then
 perform set_config('bf.rank_reward_grant',old_grant,true);
 perform set_config('bf.card_xp_suppressed',old_suppress,true);
 raise;
end
$$;

create or replace function public.bf_variant_sync_card_rows(p_variant uuid)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare v public.bf_card_variants; stats jsonb; c record; card_name text;
  old_grant text:=coalesce(current_setting('bf.rank_reward_grant',true),'');
begin
 select * into v from public.bf_card_variants where id=p_variant;
 if v.id is null then return;end if;
 stats:=public.bf_variant_effective_stats(v.id);
 if not public.bf_variant_stats_valid(stats) then
  raise exception 'Variant stats must include a valid element, rarity and power from 0 to 10';
 end if;
 card_name:=case when v.parent_identity is null then v.label
   else coalesce(public.bf_variant_parent(v.parent_identity),'Creature')||' · '||v.label end;
 card_name:=left(card_name,40);
 for c in select id,owner_id from public.cards where standalone_variant_id=v.id for update loop
  perform set_config('bf.rank_reward_grant',c.owner_id::text,true);
  update public.cards set name=card_name,shared_name=card_name,
   element=stats->>'element',secondary_element=stats->>'secondary_element',
   tertiary_element=stats->>'tertiary_element',power=(stats->>'power')::integer,
   rarity=stats->>'rarity',shared_image_path=v.image_path,image_path=null,
   species=v.label,discovery_identity='variant:'||v.id::text
   where id=c.id;
 end loop;
 perform set_config('bf.rank_reward_grant',old_grant,true);
exception when others then
 perform set_config('bf.rank_reward_grant',old_grant,true);
 raise;
end
$$;

create or replace function public.bf_variant_ownership_card()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
begin
 perform public.bf_variant_make_card(new.user_id,new.variant_id,false);
 return new;
end
$$;
drop trigger if exists bf_variant_ownership_card_grant on public.bf_variant_ownership;
create trigger bf_variant_ownership_card_grant
 after insert on public.bf_variant_ownership
 for each row execute function public.bf_variant_ownership_card();

-- Convert existing variant unlocks into one playable collection card each.
do $$
declare o record;
begin
 if exists(
  select 1 from public.bf_variant_ownership own
  join public.bf_card_variants v on v.id=own.variant_id
  where public.bf_variant_effective_stats(v.id) is null
 ) then
  raise exception 'Some owned variants have no readable parent or saved stats; add stats before converting them';
 end if;
 for o in select user_id,variant_id from public.bf_variant_ownership order by user_id,variant_id loop
  perform public.bf_variant_make_card(o.user_id,o.variant_id,true);
 end loop;
end
$$;

create or replace function public.bf_admin_variant(p_action text,p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare v public.bf_card_variants; path text; req uuid; parent text;
  new_label text; stats jsonb; is_standalone boolean;
begin
 if not public.bf_is_admin() then raise exception 'Admin access required';end if;
 if p_action not in('create','update') then raise exception 'Unknown variant action';end if;
 path:=case when p_payload?'image_path' then nullif(p_payload->>'image_path','') else null end;
 if path is not null and not exists(
  select 1 from storage.objects where bucket_id='catalog-art' and name=path
   and (storage.foldername(name))[1] in ('catalog',auth.uid()::text)
   and owner_id=auth.uid()::text
   and metadata->>'mimetype' in('image/png','image/jpeg','image/webp')
   and (metadata->>'size')::bigint between 1 and 8388608
 ) then raise exception 'Upload a valid PNG, JPEG, or WebP up to 8 MB to catalog art first';end if;
 if p_action='create' then
  parent:=nullif(p_payload->>'parent_identity','');
  req:=nullif(p_payload->>'request_id','')::uuid;
  new_label:=trim(p_payload->>'label');
  stats:=nullif(p_payload->'standalone_stats','null'::jsonb);
  is_standalone:=coalesce((p_payload->>'standalone')::boolean,false);
  if req is null or new_label is null or length(new_label) not between 1 and 40 then
   raise exception 'Enter a label from 1 to 40 characters';
  end if;
  if parent is null then
   if not is_standalone or not public.bf_variant_stats_valid(stats) then
    raise exception 'Standalone cards need valid element, rarity, and Power settings';
   end if;
   perform pg_advisory_xact_lock(hashtextextended('standalone-variant:'||lower(new_label),205));
   if exists(select 1 from public.bf_card_variants where parent_identity is null and lower(label)=lower(new_label)) then
    raise exception 'A standalone card variant with this name already exists';
   end if;
  else
   if public.bf_variant_parent(parent) is null then raise exception 'Choose a real Bestiary card';end if;
   perform pg_advisory_xact_lock(hashtextextended(parent,205));
   if exists(select 1 from public.bf_card_variants where parent_identity=parent and lower(label)=lower(new_label)) then
    raise exception 'This card already has a variant with that label';
   end if;
  end if;
  select * into v from public.bf_card_variants where created_by=auth.uid() and create_request=req;
  if v.id is not null then
   if v.parent_identity is distinct from parent or v.label<>new_label or
      v.standalone_stats is distinct from stats or v.image_path is distinct from path then
    raise exception 'Request already used for another variant';
   end if;
   return public.bf_variant_info(v.id);
  end if;
  insert into public.bf_card_variants(parent_identity,label,image_path,standalone_stats,created_by,create_request)
   values(parent,new_label,path,stats,auth.uid(),req) returning * into v;
 else
  select * into v from public.bf_card_variants where id=(p_payload->>'id')::uuid for update;
  if v.id is null then raise exception 'Variant not found';end if;
  new_label:=case when p_payload?'label' then trim(p_payload->>'label') else v.label end;
  if new_label is null or length(new_label) not between 1 and 40 then raise exception 'Variant labels must be 1 to 40 characters';end if;
  stats:=case when p_payload?'standalone_stats' then nullif(p_payload->'standalone_stats','null'::jsonb) else v.standalone_stats end;
  if v.parent_identity is null and not public.bf_variant_stats_valid(stats) then raise exception 'Standalone cards need valid element, rarity, and Power settings';end if;
  if stats is not null and not public.bf_variant_stats_valid(stats) then raise exception 'Card stats are invalid';end if;
  if v.parent_identity is not null and stats is null then
   -- Null means use the current parent/boss stats.
   null;
  end if;
  update public.bf_card_variants set label=new_label,
   active=case when p_payload?'active' then (p_payload->>'active')::boolean else active end,
   image_path=case when p_payload?'image_path' then path else image_path end,
   standalone_stats=stats
   where id=v.id returning * into v;
 end if;
 perform public.bf_variant_sync_card_rows(v.id);
 return public.bf_variant_info(v.id);
end
$$;

-- Keep card snapshots and discovery ledgers from treating a variant card as a
-- newly created Fusion Lab recipe.
do $patch$
declare d text; anchor text;
begin
 d:=pg_get_functiondef('public.bf_fusion_traits()'::regprocedure);
 anchor:='begin'||chr(10)||' if tg_op=';
 if position(anchor in d)=0 then raise exception 'Unexpected fusion traits trigger';end if;
 d:=replace(d,anchor,'begin'||chr(10)||' if new.standalone_variant_id is not null then return new;end if;'||chr(10)||' if tg_op=');
 execute d;

 d:=pg_get_functiondef('public.bf_discovery_trigger()'::regprocedure);
 anchor:='begin'||chr(10)||'  perform public.bf_record_discovery(new,clock_timestamp()); return new;';
 if position(anchor in d)=0 then raise exception 'Unexpected discovery trigger';end if;
 d:=replace(d,anchor,'begin'||chr(10)||'  if new.standalone_variant_id is not null then return new;end if;'||chr(10)||'  perform public.bf_record_discovery(new,clock_timestamp()); return new;');
 execute d;
end
$patch$;

create or replace function public.bf_variant_card(p_card jsonb,p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
declare c jsonb; prize boolean; other text[];
begin
 c:=public.bf_variant_card_cosmetic(p_card,p_user);
 if c ? 'standalone_variant_id' and nullif(c->>'standalone_variant_id','') is not null then return c;end if;
 select ranked_prize into prize from public.bf_card_variants where id=nullif(c->>'variant_id','')::uuid;
 if coalesce(prize,false) then
  select array_agg(e order by e) into other from unnest(array['Air','Water','Earth']) e where e<>c->>'element';
  c:=c||jsonb_build_object('rarity','mythical','secondary_element',other[1],'tertiary_element',other[2],'ranked_prize',true);
 end if;
 return c;
end
$$;

-- Variant founder submissions are no longer accepted; fusion art submissions
-- remain available.
do $patch$
declare d text; anchor text;
begin
 d:=pg_get_functiondef('public.bf_submit_discovery_art(text,text,uuid)'::regprocedure);
 anchor:='if uid is null then raise exception ''Sign in required'';end if;';
 if position(anchor in d)=0 then raise exception 'Unexpected discovery-art submission guard';end if;
 d:=replace(d,anchor,anchor||chr(10)||' if p_identity like ''variant:%'' then raise exception ''Founder artwork submissions are disabled for variants'';end if;');
 execute d;

 d:=pg_get_functiondef('public.bf_discovery_art_state()'::regprocedure);
 anchor:='from public.bf_art_submissions s where user_id=auth.uid()';
 if position(anchor in d)=0 then raise exception 'Unexpected discovery-art state query';end if;
 d:=replace(d,anchor,anchor||' and s.kind=''fusion''');
 anchor:='return jsonb_build_object(';
 if position(anchor in d)=0 then raise exception 'Unexpected discovery-art state response';end if;
 d:=replace(d,anchor,anchor||'''standalone_cards'',true,');
 execute d;
end
$patch$;

create or replace function public.bf_admin_art_queue(p_status text default 'pending',p_page integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
begin
 if not public.bf_is_admin() then raise exception 'Admin access required';end if;
 if p_status is null or p_status not in('pending','approved','revision','superseded','withdrawn','all')
   or p_page is null or p_page<0 or p_page>100000 then raise exception 'Invalid review filter';end if;
 return jsonb_build_object(
  'pending',(select count(*) from public.bf_art_submissions where kind='fusion' and status='pending'),
  'total',(select count(*) from public.bf_art_submissions where kind='fusion' and (p_status='all' or status=p_status)),
  'entries',(select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]') from(
   select * from public.bf_art_submissions where kind='fusion' and (p_status='all' or status=p_status)
   order by created_at desc,id limit 20 offset p_page*20
  )x)
 );
end
$$;

-- Room Raid templates still use the selected creature as the boss, but their
-- prize variant can be a separate card with a snapshot of the boss's stats.
do $patch$
declare d text; anchor text; replacement text;
begin
 d:=pg_get_functiondef('public.bf_admin_room_raid_save(jsonb)'::regprocedure);
 anchor:='v public.bf_card_variants;parent text:=p_payload->>''parent_identity'';label_value text:=trim(p_payload->>''variant_label'');';
 if position(anchor in d)=0 then raise exception 'Unexpected Room Raid admin declaration';end if;
 replacement:='v public.bf_card_variants;parent text:=p_payload->>''parent_identity'';standalone boolean:=coalesce((p_payload->>''standalone_variant'')::boolean,false);stats_payload jsonb;label_value text:=trim(p_payload->>''variant_label'');';
 d:=replace(d,anchor,replacement);

 anchor:='if label_value is null or length(label_value) not between 1 and 48 then raise exception ''Variant label must be 1–48 characters'';end if;';
 if position(anchor in d)=0 then raise exception 'Unexpected Room Raid label validation';end if;
  d:=replace(d,anchor,anchor||chr(10)||' if standalone and length(label_value)>40 then raise exception ''Standalone card names must be 40 characters or fewer'';end if;');

 anchor:='if (parent,label_value,art) is distinct from (c.parent_identity,v.label,v.image_path)';
 replacement:='if (parent,label_value,art,standalone) is distinct from (c.parent_identity,v.label,v.image_path,v.parent_identity is null)';
 if position(anchor in d)=0 then raise exception 'Unexpected Room Raid template lock';end if;
 d:=replace(d,anchor,replacement);

  anchor:='if c.id is null then'||chr(10)||'  insert into public.bf_room_raid_catalog';
 if position(anchor in d)=0 then raise exception 'Unexpected Room Raid create branch';end if;
  d:=replace(d,anchor,'if standalone then stats_payload:=public.bf_raid_base_snapshot(parent);end if;'||chr(10)||' if c.id is null then'||chr(10)||'  insert into public.bf_room_raid_catalog');

  anchor:='insert into public.bf_card_variants(parent_identity,label,image_path,created_by,create_request,room_raid_template_id,active)'||chr(10)||'   values(parent,label_value,art,uid,req,c.id,true) returning * into v;';
  replacement:='insert into public.bf_card_variants(parent_identity,label,image_path,standalone_stats,created_by,create_request,room_raid_template_id,active)'||chr(10)||'   values(case when standalone then null else parent end,label_value,art,stats_payload,uid,req,c.id,true) returning * into v;';
 if position(anchor in d)=0 then raise exception 'Unexpected Room Raid variant insert';end if;
 d:=replace(d,anchor,replacement);

 anchor:='update public.bf_card_variants set parent_identity=parent,label=label_value,image_path=art,active=true where id=c.variant_id returning * into v;';
 replacement:='update public.bf_card_variants set parent_identity=case when standalone then null else parent end,label=label_value,image_path=art,active=true,'||
  'standalone_stats=case when standalone then case when v.parent_identity is null and c.parent_identity=parent and v.standalone_stats is not null then v.standalone_stats else stats_payload end else null end '||
  'where id=c.variant_id returning * into v;';
 if position(anchor in d)=0 then raise exception 'Unexpected Room Raid variant update';end if;
 d:=replace(d,anchor,replacement);

 anchor:='update public.bf_room_raid_catalog set name=trim(p_payload->>''name''),base_hp=';
 if position(anchor in d)=0 then raise exception 'Unexpected Room Raid template save';end if;
  d:=replace(d,anchor,'perform public.bf_variant_sync_card_rows(v.id);'||chr(10)||' update public.bf_room_raid_catalog set name=trim(p_payload->>''name''),base_hp=');
 execute d;
end
$patch$;

create or replace function public.bf_room_raid_template(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path=public,pg_temp
as $$
 select jsonb_build_object(
  'id',c.id,'name',c.name,'base_hp',c.base_hp,'available',c.available,
  'boss',c.boss,'boss_identity',c.parent_identity,'boss_name',public.bf_variant_parent(c.parent_identity),
  'variant',jsonb_build_object(
   'id',v.id,'label',v.label,'parent_identity',v.parent_identity,
   'parent_name',public.bf_variant_parent(v.parent_identity),
   'standalone',v.parent_identity is null,'standalone_stats',v.standalone_stats,
   'image_path','shared:'||v.image_path
  ),
  'background_path',case when c.background_path is null then null else 'shared:'||c.background_path end,
  'boosted_elements',c.boosted_elements,'injury_odds',c.injury_odds,
  'rewards',c.rewards,'created_at',c.created_at
 )
 from public.bf_room_raid_catalog c join public.bf_card_variants v on v.id=c.variant_id
 where c.id=p_id
$$;

do $patch$
declare d text; anchor text;
begin
 d:=pg_get_functiondef('public.bf_admin_room_raid_catalog()'::regprocedure);
 anchor:='return jsonb_build_object(''templates'',';
 if position(anchor in d)=0 then raise exception 'Unexpected admin Room Raid catalog output';end if;
 d:=replace(d,anchor,'return jsonb_build_object(''standalone_variants'',true,''templates'',');
 execute d;
end
$patch$;

do $patch$
declare d text; anchor text;
begin
 d:=pg_get_functiondef('public.bf_room_raid_claim_reward(uuid,uuid)'::regprocedure);
 anchor:=$old$if v.parent_identity not like 'animal:%' and not exists(select 1 from public.cards where discovery_identity=v.parent_identity) then
  select base_snapshot into j from public.bf_room_raid_catalog where id=r.template_id;
  previous:=coalesce(current_setting('bf.rank_reward_grant',true),'');
  perform set_config('bf.rank_reward_grant',p_user::text,true);
  insert into public.cards(owner_id,name,element,secondary_element,tertiary_element,power,category,rarity,recipe,discovery_identity,description)
   values(p_user,j->>'name',j->>'element',j->>'secondary_element',j->>'tertiary_element',(j->>'power')::integer,j->>'category',j->>'rarity',j->'recipe',v.parent_identity,'Base restored for an earned Raid variant.');
  perform set_config('bf.rank_reward_grant',previous,true);
 else c:=public.bf_ranked_base_card(p_user,v.parent_identity);end if;$old$;
 if position(anchor in d)=0 then raise exception 'Unexpected Room Raid reward base-card block';end if;
 d:=replace(d,anchor,'-- Variant ownership grants its own playable card; no base card is required.');
 execute d;
end
$patch$;

revoke all on function public.bf_variant_stats_valid(jsonb),
 public.bf_variant_effective_stats(uuid),public.bf_variant_make_card(uuid,uuid,boolean),
 public.bf_variant_sync_card_rows(uuid),public.bf_variant_ownership_card()
 from public,anon,authenticated;

notify pgrst,'reload schema';
commit;
