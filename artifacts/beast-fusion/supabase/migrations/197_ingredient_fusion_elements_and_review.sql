begin;
set local lock_timeout='5s';

create or replace function public.bf_fusion_ingredient_elements(p_recipe jsonb)
returns text[] language sql immutable set search_path=public,pg_temp as $$
 select coalesce(array_agg(distinct e order by e),'{}'::text[])
 from jsonb_array_elements(coalesce(p_recipe->'ingredients','[]'::jsonb)) ingredient
 cross join lateral unnest(array[ingredient->>'element',ingredient->>'secondary_element',ingredient->>'tertiary_element']) e
 where e in('Air','Water','Earth')
$$;
create or replace function public.bf_valid_fusion_elements(p_first text,p_second text,p_third text,p_count integer,p_available text[])
returns boolean language sql immutable set search_path=public,pg_temp as $$
 select coalesce(p_count in(2,3) and p_first=any(p_available)
  and(p_second is null or(p_second=any(p_available) and p_second<>p_first))
  and(p_third is null or(p_count=3 and p_second is not null and p_third=any(p_available) and p_third<>p_first and p_third<>p_second)),false)
$$;
revoke all on function public.bf_fusion_ingredient_elements(jsonb),public.bf_valid_fusion_elements(text,text,text,integer,text[]) from public,anon,authenticated;

alter table public.bf_shared_defaults add column if not exists fusion_elements jsonb;
alter table public.bf_shared_defaults add constraint bf_shared_fusion_elements_valid check(
 fusion_elements is null or(jsonb_typeof(fusion_elements)='object'
 and public.bf_valid_fusion_elements(fusion_elements->>'element',fusion_elements->>'secondary_element',fusion_elements->>'tertiary_element',3,array['Air','Water','Earth'])));
alter table public.bf_discoveries add column if not exists tertiary_element text;
alter table public.bf_discoveries add constraint bf_discovery_third_element_valid check(
 tertiary_element is null or(tertiary_element in('Air','Water','Earth') and secondary_element is not null and tertiary_element<>element and tertiary_element<>secondary_element));
update public.bf_discoveries d set tertiary_element=c.tertiary_element
from(select distinct on(discovery_identity) discovery_identity,element,secondary_element,tertiary_element
 from public.cards where category='Fusion' and standalone_variant_id is null and tertiary_element is not null
 order by discovery_identity,created_at,id)c
where d.kind='fusion' and d.identity=c.discovery_identity and d.element=c.element and d.secondary_element=c.secondary_element;

do $patch$
declare d text;anchor text;replacement text;
begin
 d:=pg_get_functiondef('public.bf_fusion_traits()'::regprocedure);
 anchor:=' new.tertiary_element:=null;'||chr(10)||
  ' if mythics>=2 then'||chr(10)||
  '  new.element:=elems[1];new.secondary_element:=elems[2];'||chr(10)||
  '  if n=3 and mythics=3 and cardinality(elems)=3 then new.tertiary_element:=elems[3];end if;'||chr(10)||' end if;';
 replacement:=' if coalesce(current_setting(''bf.fusion_create_user'',true),'''')=new.owner_id::text and current_setting(''bf.fusion_create_mode'',true)=''explicit'' then'||chr(10)||
  '  new.tertiary_element:=nullif(current_setting(''bf.fusion_create_third'',true),'''');'||chr(10)||
  ' else'||chr(10)||anchor||chr(10)||' end if;'||chr(10)||
  ' if not public.bf_valid_fusion_elements(new.element,new.secondary_element,new.tertiary_element,n,'||
  'public.bf_fusion_ingredient_elements(jsonb_build_object(''ingredients'',ingredients))) then'||chr(10)||
  '  raise exception ''Fusion elements must be distinct and present in the ingredients; a third element requires three ingredients'';'||chr(10)||' end if;';
 if position(anchor in d)=0 then raise exception 'Inspect current fusion trait assignment before applying this migration';end if;
 execute replace(d,anchor,replacement);

 d:=pg_get_functiondef('public.bf_card_identity()'::regprocedure);
 anchor:='new.shared_name:=defaults.name; new.shared_image_path:=defaults.image_path;';
 if position(anchor in d)=0 then raise exception 'Inspect current shared card defaults';end if;
 execute replace(d,anchor,anchor||chr(10)||
  '  if new.category=''Fusion'' and defaults.fusion_elements is not null then'||chr(10)||
  '   new.element:=defaults.fusion_elements->>''element'';'||chr(10)||
  '   new.secondary_element:=defaults.fusion_elements->>''secondary_element'';'||chr(10)||
  '   new.tertiary_element:=defaults.fusion_elements->>''tertiary_element'';'||chr(10)||'  end if;');

 d:=pg_get_functiondef('public.bf_record_discovery(public.cards,timestamptz)'::regprocedure);
 anchor:='element,secondary_element,power,';
 if position(anchor in d)=0 or position('p_card.secondary_element,p_card.power' in d)=0 then raise exception 'Inspect discovery trait recording';end if;
 d:=replace(d,anchor,'element,secondary_element,tertiary_element,power,');
 d:=replace(d,'p_card.secondary_element,p_card.power','p_card.secondary_element,p_card.tertiary_element,p_card.power');
 anchor:='''name'',coalesce(s.name,a.name,c.name,''Historical ingredient''))';
 if position(anchor in d)=0 then raise exception 'Inspect public ingredient metadata';end if;
 d:=replace(d,anchor,'''name'',coalesce(s.name,a.name,c.name,''Historical ingredient''),'||
  '''element'',case when snapshot.traits is not null then snapshot.traits->>''element'' else c.element end,'||
  '''secondary_element'',case when snapshot.traits is not null then snapshot.traits->>''secondary_element'' else c.secondary_element end,'||
  '''tertiary_element'',case when snapshot.traits is not null then snapshot.traits->>''tertiary_element'' else c.tertiary_element end)');
 anchor:='left join public.bf_starter_species s on s.identity=c.discovery_identity;';
 if position(anchor in d)=0 then raise exception 'Inspect public ingredient joins';end if;
 d:=replace(d,anchor,'left join public.bf_starter_species s on s.identity=c.discovery_identity'||chr(10)||
  '      left join lateral(select value traits from jsonb_array_elements(coalesce(p_card.recipe->''ingredients'',''[]''::jsonb)) snapshot_item'||chr(10)||
  '       where snapshot_item.value->>''id''=c.id::text limit 1) snapshot on true;');
 execute d;

 d:=pg_get_functiondef('public.bf_bestiary(text,text,text,text,integer)'::regprocedure);
 if position('a.element,null::text secondary_element,' in d)=0 or position('f.element,f.secondary_element,' in d)=0 then raise exception 'Inspect Bestiary trait columns';end if;
 d:=replace(d,'a.element,null::text secondary_element,','a.element,null::text secondary_element,null::text tertiary_element,');
 d:=replace(d,'f.element,f.secondary_element,','f.element,f.secondary_element,f.tertiary_element,');
 d:=replace(d,'or secondary_element=p_element)','or secondary_element=p_element or tertiary_element=p_element)');
 execute d;
end $patch$;

create or replace function public.bf_protect_triple_write() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if coalesce(current_setting('bf.rank_reward_grant',true),'')=new.owner_id::text or new.standalone_variant_id is not null then return new;end if;
 if tg_op='UPDATE' and(new.element,new.secondary_element,new.tertiary_element) is not distinct from(old.element,old.secondary_element,old.tertiary_element) then return new;end if;
 if new.category<>'Fusion' then
  if new.tertiary_element is not null then raise exception 'Triple elements require a fusion or authorized prize variant';end if;
  return new;
 end if;
 if coalesce(current_setting('bf.fusion_review_identity',true),'')=new.discovery_identity and public.bf_is_admin() then return new;end if;
 if not public.bf_valid_fusion_elements(new.element,new.secondary_element,new.tertiary_element,
  jsonb_array_length(new.recipe->'ingredients'),public.bf_fusion_ingredient_elements(new.recipe)) then
  -- An approved identity is canonical even if another player's copies of its
  -- ingredient lineages had different personal elements.
  if not exists(select 1 from public.bf_shared_defaults d where d.identity=new.discovery_identity
   and d.fusion_elements=jsonb_build_object('element',new.element,'secondary_element',new.secondary_element,'tertiary_element',new.tertiary_element))
  then raise exception 'Fusion elements must match the ingredients; a third element requires three ingredients';end if;
 end if;
 return new;
end $$;

-- One optional argument replaces, rather than ambiguously overloads, the old
-- endpoint. Old two-element callers and saved request payloads remain valid.
drop function public.bf_fusion_create_once(uuid,text,text,text,integer,uuid[],text,boolean);
create function public.bf_fusion_create_once(
 p_request uuid,p_name text,p_element text,p_secondary_element text,p_power integer,
 p_parent_cards uuid[],p_image_path text,p_confirmed_duplicate boolean,p_tertiary_element text default '__legacy__'
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();args jsonb;prior public.bf_fusion_create_requests;result jsonb;
 previous_user text:=coalesce(current_setting('bf.fusion_create_user',true),'');
 previous_third text:=coalesce(current_setting('bf.fusion_create_third',true),'');
 previous_mode text:=coalesce(current_setting('bf.fusion_create_mode',true),'');
begin
 if uid is null or p_request is null then raise exception 'Sign in and supply a fusion request ID';end if;
 args:=jsonb_build_object('name',p_name,'element',p_element,'secondary_element',p_secondary_element,
  'power',p_power,'parents',p_parent_cards,'image',p_image_path,'confirmed',p_confirmed_duplicate);
 if p_tertiary_element is not null and p_tertiary_element<>'__legacy__' then args:=args||jsonb_build_object('tertiary_element',p_tertiary_element);end if;
 perform pg_advisory_xact_lock(hashtextextended('fusion-request:'||uid::text||':'||p_request::text,0));
 select * into prior from public.bf_fusion_create_requests where user_id=uid and request_id=p_request;
 if found then
  if prior.payload is distinct from args then raise exception 'This fusion request was already used for a different draft';end if;
  return prior.result;
 end if;
 perform set_config('bf.fusion_create_user',uid::text,true);
 perform set_config('bf.fusion_create_third',coalesce(p_tertiary_element,''),true);
 perform set_config('bf.fusion_create_mode',case when p_tertiary_element='__legacy__' then 'legacy' else 'explicit' end,true);
 result:=public.bf_fusion_create(p_name,p_element,p_secondary_element,p_power,p_parent_cards,p_image_path,p_confirmed_duplicate);
 perform set_config('bf.fusion_create_user',previous_user,true);
 perform set_config('bf.fusion_create_third',previous_third,true);
 perform set_config('bf.fusion_create_mode',previous_mode,true);
 insert into public.bf_fusion_create_requests(user_id,request_id,payload,result) values(uid,p_request,args,result);
 return result;
end $$;
revoke all on function public.bf_fusion_create_once(uuid,text,text,text,integer,uuid[],text,boolean,text) from public,anon;
grant execute on function public.bf_fusion_create_once(uuid,text,text,text,integer,uuid[],text,boolean,text) to authenticated;

create function public.bf_fusion_review_details(p_identity text,p_user uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare c public.cards;d public.bf_discoveries;recipe jsonb;traits jsonb;
begin
 select * into d from public.bf_discoveries where identity=p_identity and kind='fusion';
 select * into c from public.cards where discovery_identity=p_identity and category='Fusion' and standalone_variant_id is null
  order by(owner_id=p_user)desc,created_at,id limit 1;
 recipe:=case when jsonb_array_length(c.recipe->'ingredients') in(2,3) then c.recipe else d.recipe end;
 select fusion_elements into traits from public.bf_shared_defaults where identity=p_identity;
 traits:=coalesce(traits,case when c.id is not null then jsonb_build_object('element',c.element,'secondary_element',c.secondary_element,'tertiary_element',c.tertiary_element)
  else jsonb_build_object('element',d.element,'secondary_element',d.secondary_element,'tertiary_element',d.tertiary_element) end);
 return jsonb_build_object('fusion_traits',traits,'fusion_ingredients',coalesce(recipe->'ingredients','[]'::jsonb),
  'fusion_available_elements',to_jsonb(public.bf_fusion_ingredient_elements(recipe)));
end $$;
revoke all on function public.bf_fusion_review_details(text,uuid) from public,anon,authenticated;

do $patch$
declare d text;anchor text:='jsonb_agg(to_jsonb(x) order by x.created_at desc)';
begin
 d:=pg_get_functiondef('public.bf_admin_art_queue(text,integer)'::regprocedure);
 if position(anchor in d)=0 then raise exception 'Inspect current art review queue';end if;
 execute replace(d,anchor,'jsonb_agg(to_jsonb(x)||public.bf_fusion_review_details(x.identity,x.user_id) order by x.created_at desc)');
end $patch$;

create function public.bf_review_fusion_art(p_id uuid,p_note text,p_published_path text,p_elements jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.bf_art_submissions;details jsonb;available text[];elements jsonb;result jsonb;
 previous_review text:=coalesce(current_setting('bf.fusion_review_identity',true),'');target uuid;
begin
 if not public.bf_is_admin() then raise exception 'Admin access required';end if;
 select * into s from public.bf_art_submissions where id=p_id for update;
 if s.id is null or s.kind<>'fusion' then raise exception 'Fusion submission not found';end if;
 if s.status='approved' then return public.bf_review_discovery_art(p_id,'approve',p_note,p_published_path);end if;
 if s.status<>'pending' then raise exception 'This submission is no longer awaiting review';end if;
 perform pg_advisory_xact_lock(hashtextextended('fusion-recipe:'||s.identity,0));
 details:=public.bf_fusion_review_details(s.identity,s.user_id);
 select array_agg(value) into available from jsonb_array_elements_text(details->'fusion_available_elements');
 if jsonb_typeof(p_elements) is distinct from 'object' or not public.bf_valid_fusion_elements(
  p_elements->>'element',p_elements->>'secondary_element',p_elements->>'tertiary_element',
  jsonb_array_length(details->'fusion_ingredients'),available)
 then raise exception 'Choose distinct elements present in the fusion ingredients; a third element requires three ingredients';end if;
 elements:=jsonb_build_object('element',p_elements->>'element','secondary_element',p_elements->>'secondary_element','tertiary_element',p_elements->>'tertiary_element');
 -- Publication, correction, founder notice and all card changes commit together.
 result:=public.bf_review_discovery_art(p_id,'approve',p_note,p_published_path);
 update public.bf_shared_defaults set fusion_elements=elements,updated_at=clock_timestamp() where identity=s.identity;
 perform set_config('bf.fusion_review_identity',s.identity,true);
 for target in select id from public.cards where discovery_identity=s.identity and category='Fusion' and standalone_variant_id is null
  and(element,secondary_element,tertiary_element) is distinct from(elements->>'element',elements->>'secondary_element',elements->>'tertiary_element') order by id for update loop
  update public.cards set element=elements->>'element',secondary_element=elements->>'secondary_element',tertiary_element=elements->>'tertiary_element' where id=target;
 end loop;
 perform set_config('bf.fusion_review_identity',previous_review,true);
 update public.bf_discoveries set element=elements->>'element',secondary_element=elements->>'secondary_element',tertiary_element=elements->>'tertiary_element' where identity=s.identity;
 return result||jsonb_build_object('fusion_traits',elements);
end $$;
revoke all on function public.bf_review_fusion_art(uuid,text,text,jsonb) from public,anon;
grant execute on function public.bf_review_fusion_art(uuid,text,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
