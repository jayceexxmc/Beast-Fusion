begin;
create table public.bf_card_variants(
 id uuid primary key default gen_random_uuid(),parent_identity text not null,label text not null check(length(trim(label)) between 1 and 48),
 image_path text,active boolean not null default true,created_by uuid references auth.users(id) on delete set null,
 create_request uuid not null,founder_id uuid references auth.users(id) on delete set null,founder_username text,discovered_at timestamptz,
 created_at timestamptz not null default clock_timestamp(),unique(created_by,create_request));
create unique index bf_variant_label_unique on public.bf_card_variants(parent_identity,lower(label));
create table public.bf_variant_ownership(
 user_id uuid references auth.users(id) on delete cascade,variant_id uuid references public.bf_card_variants(id),
 acquired_at timestamptz not null default clock_timestamp(),primary key(user_id,variant_id));
create table public.bf_variant_equips(
 card_id uuid primary key references public.cards(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,variant_id uuid not null references public.bf_card_variants(id));
create table public.bf_art_submissions(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null,identity text not null,kind text not null check(kind in('fusion','variant')),name text not null,
 username text not null,image_path text not null unique,private_visible boolean not null default true,
 status text not null default 'pending' check(status in('pending','approved','revision','superseded','withdrawn')),
 note text,reviewer_id uuid references auth.users(id) on delete set null,reviewed_at timestamptz,
 published_path text,previous_public_path text,created_at timestamptz not null default clock_timestamp(),unique(user_id,request_id));
create unique index bf_art_one_pending on public.bf_art_submissions(identity) where status='pending';
create index bf_art_queue on public.bf_art_submissions(status,created_at);
alter table public.bf_inbox_messages add column action_path text
 check(action_path is null or action_path='/collection' or action_path~'^/admin[?]review=[0-9a-f-]{36}$');
alter table public.bf_crate_openings add column variant jsonb;
alter table public.bf_card_variants enable row level security;
alter table public.bf_variant_ownership enable row level security;
alter table public.bf_variant_equips enable row level security;
alter table public.bf_art_submissions enable row level security;
revoke all on public.bf_card_variants,public.bf_variant_ownership,public.bf_variant_equips,public.bf_art_submissions from public,anon,authenticated;
grant select on public.bf_art_submissions to authenticated;
create policy bf_art_owner_admin on public.bf_art_submissions for select to authenticated using(user_id=auth.uid() or public.bf_is_admin());
create policy bf_variant_own_read on public.bf_variant_ownership for select to authenticated using(user_id=auth.uid());
create policy bf_variant_equip_read on public.bf_variant_equips for select to authenticated using(user_id=auth.uid());

-- A cosmetic parent is a real catalog animal, retained fusion discovery, or starter.
create function public.bf_variant_parent(p_identity text) returns text
language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce(s.name,x.name) from (
  select 'animal:'||id::text identity,name from public.bf_animal_catalog
  union all select identity,name from public.bf_discoveries where kind='fusion'
  union all select identity,name from public.bf_starter_species
 )x left join public.bf_shared_defaults s on s.identity=x.identity where x.identity=p_identity limit 1
$$;
create function public.bf_variant_info(p_id uuid) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object('id',v.id,'parent_identity',v.parent_identity,'parent_name',public.bf_variant_parent(v.parent_identity),
 'label',v.label,'image_path',v.image_path,'active',v.active,'founder_username',v.founder_username,'discovered_at',v.discovered_at,
 'owned',exists(select 1 from public.bf_variant_ownership where user_id=auth.uid() and variant_id=v.id),
 'can_submit',coalesce(v.founder_id=auth.uid(),false) and exists(select 1 from public.bf_variant_ownership where user_id=auth.uid() and variant_id=v.id))
 from public.bf_card_variants v where v.id=p_id
$$;
create function public.bf_variant_catalog(p_parent text default null,p_search text default '',p_page integer default 0) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare pattern text:='%'||replace(replace(coalesce(p_search,''),'%',''),'_','')||'%';
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 if p_page is null or p_page<0 or p_page>100000 or length(p_search)>100 then raise exception 'Invalid variant filter';end if;
 return jsonb_build_object('total',(select count(*) from public.bf_card_variants where (active or public.bf_is_admin())
  and (p_parent is null or parent_identity=p_parent) and label ilike pattern),
 'entries',(select coalesce(jsonb_agg(public.bf_variant_info(x.id) order by x.label,x.id),'[]') from(
  select id,label from public.bf_card_variants where (active or public.bf_is_admin()) and (p_parent is null or parent_identity=p_parent)
  and label ilike pattern order by label,id limit 50 offset p_page*50)x));
end $$;
create function public.bf_admin_variant(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.bf_card_variants;path text;req uuid;parent text;new_label text;
begin
 if not public.bf_is_admin() then raise exception 'Admin access required';end if;
 if p_action not in('create','update') then raise exception 'Unknown variant action';end if;
 path:=nullif(p_payload->>'image_path','');
 if path is not null and not exists(select 1 from storage.objects where bucket_id='catalog-art' and name=path
  and (storage.foldername(name))[1]=auth.uid()::text and owner_id=auth.uid()::text
  and metadata->>'mimetype' in('image/png','image/jpeg','image/webp') and (metadata->>'size')::bigint between 1 and 8388608)
 then raise exception 'Upload approved art to the admin catalog bucket first';end if;
 if p_action='create' then
  parent:=p_payload->>'parent_identity';req:=(p_payload->>'request_id')::uuid;new_label:=trim(p_payload->>'label');
  if public.bf_variant_parent(parent) is null or req is null or new_label is null or length(new_label) not between 1 and 48 then
   raise exception 'Choose a real Bestiary card and a variant label';end if;
  perform pg_advisory_xact_lock(hashtextextended(parent,205));
  select * into v from public.bf_card_variants where created_by=auth.uid() and create_request=req;
  if v.id is not null then
   if v.parent_identity<>parent or v.label<>new_label then raise exception 'Request already used for another variant';end if;
   return public.bf_variant_info(v.id);
  end if;
  insert into public.bf_card_variants(parent_identity,label,image_path,created_by,create_request)
   values(parent,new_label,path,auth.uid(),req) returning * into v;
 else
  select * into v from public.bf_card_variants where id=(p_payload->>'id')::uuid for update;
  if v.id is null then raise exception 'Variant not found';end if;
  update public.bf_card_variants set label=case when p_payload?'label' then trim(p_payload->>'label') else label end,
   active=case when p_payload?'active' then (p_payload->>'active')::boolean else active end,
   image_path=case when p_payload?'image_path' then path else image_path end where id=v.id;
 end if;
 return public.bf_variant_info(v.id);
end $$;
create function public.bf_equip_variant(p_card uuid,p_variant uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.cards;
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 select * into c from public.cards where id=p_card and owner_id=auth.uid() for update;
 if c.id is null then raise exception 'Choose an owned card';end if;
 if p_variant is null then delete from public.bf_variant_equips where card_id=p_card and user_id=auth.uid();
 else
  if not exists(select 1 from public.bf_card_variants v join public.bf_variant_ownership o on o.variant_id=v.id
   where v.id=p_variant and v.parent_identity=c.discovery_identity and o.user_id=auth.uid()) then raise exception 'This variant is not owned or belongs to a different card';end if;
  insert into public.bf_variant_equips values(p_card,auth.uid(),p_variant)
   on conflict(card_id) do update set variant_id=excluded.variant_id;
 end if;
 return jsonb_build_object('card_id',p_card,'variant_id',p_variant);
end $$;
create function public.bf_discovery_art_state() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 return jsonb_build_object(
  'variants',(select coalesce(jsonb_agg(public.bf_variant_info(variant_id) order by acquired_at desc),'[]') from public.bf_variant_ownership where user_id=auth.uid()),
  'equips',(select coalesce(jsonb_agg(jsonb_build_object('card_id',card_id,'variant_id',variant_id)),'[]') from public.bf_variant_equips where user_id=auth.uid()),
  'submissions',(select coalesce(jsonb_agg(to_jsonb(s) order by created_at desc),'[]') from public.bf_art_submissions s where user_id=auth.uid()),
  'eligible_fusions',(select coalesce(jsonb_agg(jsonb_build_object('identity',d.identity,'name',coalesce(s.name,d.name))),'[]')
   from public.bf_discoveries d left join public.bf_shared_defaults s using(identity) where d.kind='fusion' and d.founder_id=auth.uid()
   and exists(select 1 from public.cards c where c.owner_id=auth.uid() and c.discovery_identity=d.identity and c.category='Fusion')));
end $$;
create function public.bf_art_notify(p_sender uuid,p_recipients uuid[],p_title text,p_body text,p_action text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare mid uuid;
begin
 if coalesce(cardinality(p_recipients),0)=0 then return;end if;
 insert into public.bf_inbox_messages(sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path)
 values(p_sender,coalesce((select username from public.profiles where id=p_sender),'Game administrator'),gen_random_uuid(),'player',
 p_recipients[1],p_title,p_body,'[]','{}',p_action) returning id into mid;
 insert into public.bf_inbox_recipients(user_id,message_id) select distinct x,mid from unnest(p_recipients)x;
end $$;
create function public.bf_submit_discovery_art(p_identity text,p_path text,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();s public.bf_art_submissions;kind text;title text;recipients uuid[];
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_request is null then raise exception 'Upload request required';end if;
 perform pg_advisory_xact_lock(hashtextextended(coalesce(p_identity,''),206));
 select * into s from public.bf_art_submissions where user_id=uid and request_id=p_request;
 if s.id is not null then
  if s.identity<>p_identity or s.image_path<>p_path then raise exception 'Upload request already used';end if;
  return to_jsonb(s);
 end if;
 select 'fusion',coalesce(g.name,d.name) into kind,title from public.bf_discoveries d left join public.bf_shared_defaults g using(identity)
 where d.kind='fusion' and d.identity=p_identity and d.founder_id=uid and exists(
  select 1 from public.cards c where c.owner_id=uid and c.category='Fusion' and c.discovery_identity=d.identity);
 if kind is null then
  select 'variant',public.bf_variant_parent(v.parent_identity)||' · '||v.label into kind,title
   from public.bf_card_variants v join public.bf_variant_ownership o on o.variant_id=v.id
   where 'variant:'||v.id::text=p_identity and v.founder_id=uid and o.user_id=uid;
 end if;
 if kind is null then raise exception 'Only the credited first discoverer may submit this artwork';end if;
 if not exists(select 1 from storage.objects where bucket_id='discovery-art' and name=p_path
  and owner_id=uid::text and (storage.foldername(name))[1]=uid::text
  and metadata->>'mimetype' in('image/png','image/jpeg','image/webp') and (metadata->>'size')::bigint between 1 and 8388608)
 then raise exception 'Upload your PNG, JPEG or WebP image (up to 8 MB) first';end if;
 update public.bf_art_submissions set status='superseded' where identity=p_identity and status='pending';
 insert into public.bf_art_submissions(user_id,request_id,identity,kind,name,username,image_path)
 values(uid,p_request,p_identity,kind,title,(select username from public.profiles where id=uid),p_path) returning * into s;
 select array_agg(user_id) into recipients from public.bf_admin_users;
 perform public.bf_art_notify(uid,recipients,'Artwork review requested',
  s.username||' submitted artwork for '||title||'. It is private until approved.','/admin?review='||s.id);
 return to_jsonb(s);
end $$;
create function public.bf_hide_discovery_art(p_identity text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 update public.bf_art_submissions set private_visible=false,status=case when status='pending' then 'withdrawn' else status end
 where user_id=auth.uid() and identity=p_identity;
 return jsonb_build_object('ok',true);
end $$;
create function public.bf_admin_art_queue(p_status text default 'pending',p_page integer default 0) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if not public.bf_is_admin() then raise exception 'Admin access required';end if;
 if p_status is null or p_status not in('pending','approved','revision','superseded','withdrawn','all') or p_page is null or p_page<0 or p_page>100000 then raise exception 'Invalid review filter';end if;
 return jsonb_build_object('pending',(select count(*) from public.bf_art_submissions where status='pending'),
 'total',(select count(*) from public.bf_art_submissions where p_status='all' or status=p_status),
 'entries',(select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]') from(
 select * from public.bf_art_submissions where p_status='all' or status=p_status order by created_at desc,id limit 20 offset p_page*20)x));
end $$;
create function public.bf_review_discovery_art(p_id uuid,p_decision text,p_note text default '',p_published_path text default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.bf_art_submissions;previous text;
begin
 if not public.bf_is_admin() then raise exception 'Admin access required';end if;
 if p_decision is null or p_decision not in('approve','revision') or length(coalesce(p_note,''))>1000 then raise exception 'Invalid review decision';end if;
 select * into s from public.bf_art_submissions where id=p_id for update;
 if s.id is null then raise exception 'Submission not found';end if;
 if (p_decision='approve' and s.status='approved') or (p_decision='revision' and s.status='revision') then
  return jsonb_build_object('submission',to_jsonb(s),'already_applied',true);end if;
 if s.status not in('pending','approved') or (p_decision='approve' and s.status<>'pending') then raise exception 'This submission is no longer awaiting review';end if;
 if p_decision='revision' then
  if length(trim(coalesce(p_note,'')))=0 then raise exception 'Explain the revision needed';end if;
  if s.status='approved' then
   if exists(select 1 from public.bf_art_submissions where published_path=s.previous_public_path and status='revision') then
    s.previous_public_path:=null;end if;
   -- Do not overwrite newer admin art or a newer approved submission.
   if s.kind='fusion' then
    update public.bf_shared_defaults set image_path=s.previous_public_path,updated_at=clock_timestamp()
     where identity=s.identity and image_path=s.published_path;
   else update public.bf_card_variants set image_path=s.previous_public_path
     where 'variant:'||id::text=s.identity and image_path=s.published_path;end if;
  end if;
 else
  if not exists(select 1 from storage.objects where bucket_id='catalog-art' and name=p_published_path
   and owner_id=auth.uid()::text and (storage.foldername(name))[1]=auth.uid()::text
   and metadata->>'mimetype' in('image/png','image/jpeg','image/webp') and (metadata->>'size')::bigint between 1 and 8388608)
  then raise exception 'Copy reviewed artwork to the admin catalog bucket first';end if;
  if s.kind='fusion' then
   select image_path into previous from public.bf_shared_defaults where identity=s.identity for update;
   insert into public.bf_shared_defaults(identity,image_path) values(s.identity,p_published_path)
    on conflict(identity) do update set image_path=excluded.image_path,updated_at=clock_timestamp();
  else
   select image_path into previous from public.bf_card_variants where 'variant:'||id::text=s.identity for update;
   update public.bf_card_variants set image_path=p_published_path where 'variant:'||id::text=s.identity;
  end if;
 end if;
 update public.bf_art_submissions set status=case p_decision when 'approve' then 'approved' else 'revision' end,
  note=nullif(trim(p_note),''),reviewer_id=auth.uid(),reviewed_at=clock_timestamp(),
  published_path=case when p_decision='approve' then p_published_path else published_path end,
  previous_public_path=case when p_decision='approve' then previous else previous_public_path end
 where id=p_id returning * into s;
 perform public.bf_art_notify(auth.uid(),array[s.user_id],case p_decision when 'approve' then 'Artwork approved' else 'Artwork needs revision' end,
  s.name||case p_decision when 'approve' then ' artwork is now public.' else ': '||trim(p_note)||'. Your version remains private; please upload a replacement.' end,'/collection');
 return jsonb_build_object('submission',to_jsonb(s),'already_applied',false);
end $$;

-- Private uploads stay private even after approval: approval publishes a separate copy.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('discovery-art','discovery-art',false,8388608,array['image/png','image/jpeg','image/webp']);
create policy bf_discovery_art_read on storage.objects for select to authenticated
 using(bucket_id='discovery-art' and ((storage.foldername(name))[1]=auth.uid()::text or public.bf_is_admin()));
create policy bf_discovery_art_insert on storage.objects for insert to authenticated
 with check(bucket_id='discovery-art' and (storage.foldername(name))[1]=auth.uid()::text);
create policy bf_discovery_art_delete on storage.objects for delete to authenticated
 using(bucket_id='discovery-art' and (storage.foldername(name))[1]=auth.uid()::text
 and not exists(select 1 from public.bf_art_submissions s where s.image_path=name));

-- Cosmetics are applied once at start. Neither private submission paths nor altered
-- Power/elements enter the server's deck snapshot.
create function public.bf_variant_card(p_card jsonb,p_user uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v public.bf_card_variants;
begin
 if coalesce(p_card->>'id','')!~'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then return p_card;end if;
 select cv.* into v from public.bf_variant_equips e join public.bf_card_variants cv on cv.id=e.variant_id
 join public.cards c on c.id=e.card_id and c.owner_id=e.user_id and c.discovery_identity=cv.parent_identity
 join public.bf_variant_ownership o on o.user_id=e.user_id and o.variant_id=cv.id
 where e.card_id=(p_card->>'id')::uuid and e.user_id=p_user;
 if v.id is null then return p_card;end if;
 return p_card||jsonb_build_object('name',(p_card->>'name')||' · '||v.label,'variant_id',v.id,'variant_label',v.label,
  'image_path',case when v.image_path is not null then null else p_card->>'image_path' end,
  'crop_x',case when v.image_path is not null then 50 else (p_card->>'crop_x')::numeric end,
  'crop_y',case when v.image_path is not null then 50 else (p_card->>'crop_y')::numeric end,
  'shared_image_path',coalesce(v.image_path,p_card->>'shared_image_path'));
end $$;
do $patch$
declare d text;
begin
 d:=pg_get_functiondef('public.bf_deck(uuid,uuid)'::regprocedure);
 if position('return (select jsonb_agg(x||' in d)=0 then raise exception 'Unexpected online snapshot shape';end if;
 d:=replace(d,'return (select jsonb_agg(x||','return (select jsonb_agg(public.bf_variant_card(x,p_user)||');
 execute d;
 d:=pg_get_functiondef('public.bf_inbox_list(integer)'::regprocedure);
 if position('''body'',m.body' in d)=0 then raise exception 'Unexpected inbox projection';end if;
 d:=replace(d,'''body'',m.body','''body'',m.body,''action_path'',m.action_path');execute d;
end $patch$;
create view public.bf_crate_variant_pool as select * from public.bf_card_variants
 where active and (not (select art_only from public.bf_catalog_presentation where singleton) or image_path is not null);
revoke all on public.bf_crate_variant_pool from public,anon,authenticated;
create function public.bf_crate_variant_drop() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.bf_card_variants;added integer;
begin
 if public.bf_random_int(50)<>0 then return new;end if;
 select cv.* into v from public.bf_card_variants cv where cv.id in(select id from public.bf_crate_variant_pool)
 order by gen_random_uuid() limit 1 for update;
 if v.id is null then return new;end if;
 update public.bf_card_variants set founder_id=new.user_id,founder_username=(select username from public.profiles where id=new.user_id),
  discovered_at=clock_timestamp() where id=v.id and discovered_at is null;
 insert into public.bf_variant_ownership(user_id,variant_id) values(new.user_id,v.id) on conflict do nothing;
 get diagnostics added=row_count;
 update public.bf_crate_openings set variant=public.bf_variant_info(v.id)||jsonb_build_object('already_owned',added=0) where id=new.id;
 return new;
end $$;
create trigger bf_crate_variant_drop after insert on public.bf_crate_openings for each row execute function public.bf_crate_variant_drop();
do $patch$
declare d text;
begin
 d:=pg_get_functiondef('public.bf_economy_action(text,jsonb)'::regprocedure);
 d:=replace(d,'FUNCTION public.bf_economy_action(','FUNCTION public.bf_economy_action_pre_variants(');execute d;
 d:=pg_get_functiondef('public.bf_reward_odds()'::regprocedure);
 d:=replace(d,'FUNCTION public.bf_reward_odds(','FUNCTION public.bf_reward_odds_pre_variants(');execute d;
 d:=pg_get_functiondef('public.bf_economy_state()'::regprocedure);
 if position('''bonus_copy_card_id'',o.bonus_copy_card_id' in d)=0 then raise exception 'Unexpected crate history shape';end if;
 d:=replace(d,'''bonus_copy_card_id'',o.bonus_copy_card_id','''bonus_copy_card_id'',o.bonus_copy_card_id,''variant'',o.variant');execute d;
end $patch$;
create or replace function public.bf_economy_action(p_action text,p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;v jsonb;
begin
 result:=public.bf_economy_action_pre_variants(p_action,p_payload);
 if result->'opening'->>'id' is not null then
  select variant into v from public.bf_crate_openings where id=(result->'opening'->>'id')::uuid and user_id=auth.uid();
  result:=result||jsonb_build_object('opening',result->'opening'||jsonb_build_object('variant',v));
 end if;
 return result;
end $$;
create or replace function public.bf_reward_odds() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare n integer;
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 select count(*) into n from public.bf_crate_variant_pool;
 return public.bf_reward_odds_pre_variants()||jsonb_build_object('crate_variant',jsonb_build_object('chance',2,'eligible_types',n,
 'conditional_percentage',case when n>0 then 100.0/n else 0 end,
 'note','Independent 2% roll per crate when at least one active variant is eligible. Uniform selection; already-owned drops retain the same reusable variant, with no extra card or Power change. Art-only mode excludes variants without published art.'));
end $$;
revoke all on function public.bf_variant_parent(text),public.bf_variant_info(uuid),public.bf_art_notify(uuid,uuid[],text,text,text),
 public.bf_variant_card(jsonb,uuid),public.bf_crate_variant_drop(),
 public.bf_economy_action_pre_variants(text,jsonb),public.bf_reward_odds_pre_variants() from public,anon,authenticated;
revoke all on function public.bf_variant_catalog(text,text,integer),public.bf_admin_variant(text,jsonb),public.bf_equip_variant(uuid,uuid),
 public.bf_discovery_art_state(),public.bf_submit_discovery_art(text,text,uuid),public.bf_hide_discovery_art(text),public.bf_admin_art_queue(text,integer),
 public.bf_review_discovery_art(uuid,text,text,text) from public,anon;
grant execute on function public.bf_variant_catalog(text,text,integer),public.bf_admin_variant(text,jsonb),public.bf_equip_variant(uuid,uuid),
 public.bf_discovery_art_state(),public.bf_submit_discovery_art(text,text,uuid),public.bf_hide_discovery_art(text),public.bf_admin_art_queue(text,integer),
 public.bf_review_discovery_art(uuid,text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
