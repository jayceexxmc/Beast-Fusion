begin;

create table public.bf_raid_events(
 id uuid primary key default gen_random_uuid(),starts_at timestamptz not null unique,
 ends_at timestamptz not null,status text not null default 'draft' check(status in('draft','published','settled')),
 boss jsonb not null,prize_snapshot jsonb not null default '{}',base_snapshot jsonb not null default '{}',prize_variant_id uuid unique references public.bf_card_variants(id),
 boosted_element text check(boosted_element in('Air','Water','Earth')),
 last_tick_at timestamptz not null,total_damage bigint not null default 0 check(total_damage>=0),
 settled_at timestamptz,created_by uuid references auth.users(id) on delete set null,
 check(ends_at=starts_at+interval '7 days'),check(last_tick_at between starts_at and ends_at),
 check(extract(isodow from starts_at at time zone 'UTC')=1 and (starts_at at time zone 'UTC')::time=time '00:00'));
alter table public.bf_card_variants add column raid_event_id uuid unique references public.bf_raid_events(id);
alter table public.bf_inbox_messages drop constraint bf_inbox_messages_action_path_check;
alter table public.bf_inbox_messages add constraint bf_inbox_messages_action_path_check
 check(action_path is null or action_path='/collection' or action_path~'^/admin[?]review=[0-9a-f-]{36}$'
  or action_path~'^/raid[?]event=[0-9a-f-]{36}$');
create table public.bf_raid_participants(
 event_id uuid not null references public.bf_raid_events(id),user_id uuid not null references auth.users(id) on delete cascade,
 card_id uuid references public.cards(id) on delete set null,joined_at timestamptz not null default clock_timestamp(),
 pet jsonb not null,damage bigint not null default 0 check(damage>=0),primary key(event_id,user_id));
-- Keep historical rate/ledger snapshots when a card/account is removed.
-- Public projections do not expose orphaned private/account records.
create table public.bf_raid_rates(
 id bigint generated always as identity primary key,event_id uuid not null references public.bf_raid_events(id),
 user_id uuid not null,effective_at timestamptz not null,pet jsonb not null);
create index raid_rate_lookup on public.bf_raid_rates(event_id,user_id,effective_at desc,id desc);
create table public.bf_raid_ticks(
 event_id uuid not null references public.bf_raid_events(id),tick_at timestamptz not null,
 user_id uuid not null,damage integer not null check(damage>=2),pet jsonb not null,
 primary key(event_id,tick_at,user_id));
create table public.bf_raid_awards(
 event_id uuid not null references public.bf_raid_events(id),user_id uuid not null references auth.users(id) on delete cascade,
 message_id uuid not null unique references public.bf_inbox_messages(id),rank integer not null,
 coin_share bigint not null,top_bonus integer not null,variant_id uuid not null references public.bf_card_variants(id),
 primary key(event_id,user_id));
create table public.bf_raid_requests(
 user_id uuid not null references auth.users(id) on delete cascade,request_id uuid not null,
 payload jsonb not null,result jsonb not null,primary key(user_id,request_id));
do $$declare t text;begin
 foreach t in array array['bf_raid_events','bf_raid_participants','bf_raid_rates','bf_raid_ticks','bf_raid_awards','bf_raid_requests'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
end $$;

create function public.bf_raid_base_snapshot(p_identity text) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare j jsonb;
begin
 if p_identity like 'animal:%' then select to_jsonb(a)||'{"category":"Animal"}' into j from public.bf_animal_catalog a where id=substring(p_identity,8)::uuid;
 else select to_jsonb(c) into j from public.cards c where discovery_identity=p_identity order by created_at,id limit 1;end if;
 if j is null then raise exception 'Prize base card unavailable';end if;
 return jsonb_build_object('name',public.bf_variant_parent(p_identity),'element',j->>'element','secondary_element',j->>'secondary_element',
  'tertiary_element',j->>'tertiary_element','power',(j->>'power')::integer,'rarity',j->>'rarity','category',j->>'category',
  'recipe',coalesce((select recipe from public.bf_discoveries where identity=p_identity and kind='fusion'),j->'recipe'));
end $$;

-- Whitelist a base-card projection. Never use a player's image_path or notes.
create function public.bf_raid_template(p_identity text) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare j jsonb;s jsonb;path text;
begin
 if public.bf_variant_parent(p_identity) is null then raise exception 'Choose a real Bestiary card';end if;
 if p_identity like 'animal:%' then
  select to_jsonb(a)||jsonb_build_object('category','Animal') into j from public.bf_animal_catalog a where id=substring(p_identity,8)::uuid;
 else
  select to_jsonb(x) into j from public.bf_starter_species x where identity=p_identity;
  if j is null then select to_jsonb(c) into j from public.cards c where discovery_identity=p_identity order by created_at,id limit 1;end if;
 end if;
 if j is null then raise exception 'Base card unavailable';end if;
 select to_jsonb(d) into s from public.bf_shared_defaults d where identity=p_identity;
 path:=s->>'image_path';
 if path is not null and path not like 'discovery:%' then path:='shared:'||path;end if;
 return jsonb_build_object('identity',p_identity,'name',coalesce(s->>'name',public.bf_variant_parent(p_identity)),
  'image_path',path,'element',j->>'element','category',coalesce(j->>'category','Animal'));
end $$;

create function public.bf_raid_pet(p_card uuid,p_user uuid,p_boost text) returns jsonb
language plpgsql volatile security definer set search_path=public,pg_temp as $$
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
 select image_path into path from public.bf_shared_defaults where identity=identity_value;
 if path is not null and path not like 'discovery:%' then path:='shared:'||path;end if;
 return jsonb_build_object('id',c.id,'name',coalesce(c.shared_name,c.name),'category',c.category,
  'level',level_num,'elements',to_jsonb(els),'image_path',path,
  'rate',level_num*case when p_boost=any(els) then 2 else 1 end);
end $$;

create function public.bf_raid_event_info(p_id uuid) returns jsonb
language sql stable security definer set search_path=public,pg_temp set timezone='UTC' as $$
 select jsonb_build_object('id',e.id,'starts_at',e.starts_at,'ends_at',e.ends_at,'status',e.status,'boss',e.boss,
  'prize',case when e.prize_snapshot<>'{}'::jsonb then e.prize_snapshot else jsonb_build_object('id',v.id,'label',v.label,'parent_identity',v.parent_identity,
   'parent_name',public.bf_variant_parent(v.parent_identity),'image_path',case when v.image_path is null then null else 'shared:'||v.image_path end) end,
  'boosted_element',e.boosted_element,'total_damage',e.total_damage,'last_tick_at',e.last_tick_at,'settled_at',e.settled_at,
  'syncing',e.status='published' and e.last_tick_at<least(e.ends_at,date_trunc('hour',clock_timestamp())))
 from public.bf_raid_events e left join public.bf_card_variants v on v.id=e.prize_variant_id where e.id=p_id
$$;

create function public.bf_raid_freeze() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin
 if old.status<>'draft' and clock_timestamp()>=old.starts_at then
  if (new.starts_at,new.ends_at,new.boss,new.prize_snapshot,new.base_snapshot,new.prize_variant_id,new.boosted_element)
   is distinct from (old.starts_at,old.ends_at,old.boss,old.prize_snapshot,old.base_snapshot,old.prize_variant_id,old.boosted_element) then
   raise exception 'Started raid configuration is frozen';end if;
  if new.status='draft' or (old.status='settled' and new.status<>'settled') then raise exception 'Started raids cannot be unpublished';end if;
 end if;
 return new;
end $$;
create trigger raid_config_freeze before update on public.bf_raid_events for each row execute function public.bf_raid_freeze();

create function public.bf_raid_variant_guard() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare e public.bf_raid_events;
begin
 if tg_table_name='bf_variant_ownership' then
  select r.* into e from public.bf_card_variants v join public.bf_raid_events r on r.id=v.raid_event_id where v.id=new.variant_id;
  if e.id is not null and not exists(select 1 from public.bf_raid_awards a
   where a.event_id=e.id and a.user_id=new.user_id and a.variant_id=new.variant_id
    and a.message_id::text=current_setting('bf.raid_claim_message',true) and e.status='settled') then
   raise exception 'This exclusive variant can only be claimed from its raid inbox award';
  end if;
  return new;
 end if;
 if old.raid_event_id is not null then
  if tg_op='DELETE' then raise exception 'Event variants are retained for raid history';end if;
  select * into e from public.bf_raid_events where id=old.raid_event_id;
  if new.raid_event_id is distinct from old.raid_event_id or new.ranked_prize then
   raise exception 'Raid variants cannot be reassigned or turned into Ranked prizes';end if;
  if (new.label,new.image_path,new.active,new.parent_identity) is distinct from (old.label,old.image_path,old.active,old.parent_identity)
   and current_setting('bf.raid_config_event',true) is distinct from e.id::text then
   raise exception 'Manage this event prize in the Boss Raid admin tab';end if;
  if e.status='draft' and new.active and current_setting('bf.raid_config_event',true) is distinct from e.id::text then
   raise exception 'Publish the raid to activate its exclusive prize';end if;
  if e.status<>'draft' and clock_timestamp()>=e.starts_at and
   (new.label,new.image_path,new.active,new.parent_identity) is distinct from (old.label,old.image_path,old.active,old.parent_identity) then
   raise exception 'Started raid prize is frozen';end if;
 end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end $$;

create or replace function public.bf_variant_info(p_id uuid) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
 select public.bf_variant_info_before_ranked(p_id)||jsonb_build_object('ranked_prize',v.ranked_prize,'raid_event_id',v.raid_event_id)
 from public.bf_card_variants v where v.id=p_id
$$;
create trigger raid_variant_freeze before update or delete on public.bf_card_variants for each row execute function public.bf_raid_variant_guard();
create trigger raid_exclusive_acquisition before insert or update on public.bf_variant_ownership for each row execute function public.bf_raid_variant_guard();

-- Exclude event variants from ALL random/token paths; the ownership trigger
-- additionally rejects any unrelated grant function, even if one is added later.
do $$declare d text;begin
 d:=pg_get_viewdef('public.bf_crate_variant_pool'::regclass,true);
 d:=regexp_replace(d,';[[:space:]]*$','');
 execute 'create or replace view public.bf_crate_variant_pool as select pool.* from ('||d||
  ')pool join public.bf_card_variants source on source.id=pool.id where source.raid_event_id is null';
 d:=pg_get_functiondef('public.bf_ranked_variant(uuid)'::regprocedure);
 if position('and not cv.ranked_prize' in d)=0 then raise exception 'Unexpected random variant implementation';end if;
 execute replace(d,'and not cv.ranked_prize','and not cv.ranked_prize and cv.raid_event_id is null');
end $$;

create function public.bf_admin_raid_events() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.bf_is_admin() then raise exception 'Admin access required';end if;
 return jsonb_build_object('events',coalesce((select jsonb_agg(public.bf_raid_event_info(id) order by starts_at desc)
  from (select id,starts_at from public.bf_raid_events order by starts_at desc limit 52)x),'[]'::jsonb));
end $$;

create function public.bf_admin_raid_save(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp set timezone='UTC' as $$
declare e public.bf_raid_events;v public.bf_card_variants;req uuid;w timestamptz;pub boolean;
 boss_value jsonb;path text;prize_path text;label_value text;parent text;result jsonb;previous jsonb;request_payload jsonb;old_context text;
begin
 if not public.bf_is_admin() then raise exception 'Admin access required';end if;
 req:=(p_payload->>'request_id')::uuid;if req is null then raise exception 'Request identity required';end if;
 perform pg_advisory_xact_lock(hashtextextended('raid-admin',752));
 request_payload:=p_payload-'request_id';
 select rr.result,rr.payload into result,previous from public.bf_raid_requests rr where user_id=auth.uid() and request_id=req;
 if found then
  if previous<>request_payload then raise exception 'Request already used for different settings';end if;return result;
 end if;
 w:=(p_payload->>'week')::date::timestamp at time zone 'UTC';
 if w is null or extract(isodow from w at time zone 'UTC')<>1 or
  w<date_trunc('week',clock_timestamp() at time zone 'UTC') at time zone 'UTC' then
  raise exception 'Choose this week or a future Monday in UTC';
 end if;
 pub:=coalesce((p_payload->>'publish')::boolean,false);
 if nullif(p_payload->>'boosted_element','') is not null and p_payload->>'boosted_element' not in('Air','Water','Earth') then raise exception 'Invalid boosted element';end if;
 boss_value:=public.bf_raid_template(p_payload->>'boss_identity');
 if public.bf_catalog_retired(p_payload->>'boss_identity') or public.bf_catalog_retired(p_payload->>'prize_parent_identity') then raise exception 'Choose non-retired catalog cards';end if;
 parent:=p_payload->>'prize_parent_identity';
 perform public.bf_raid_template(parent);
 label_value:=trim(p_payload->>'prize_label');
 if label_value is null or length(label_value) not between 1 and 48 then raise exception 'Variant label must be 1 to 48 characters';end if;
 if nullif(p_payload->>'id','') is not null then
  select * into e from public.bf_raid_events where id=(p_payload->>'id')::uuid for update;
  if e.id is null then raise exception 'Raid not found';end if;
  if e.status<>'draft' and clock_timestamp()>=e.starts_at then raise exception 'Started raid configuration is frozen';end if;
  select * into v from public.bf_card_variants where id=e.prize_variant_id for update;
 end if;
 path:=nullif(p_payload->>'boss_image_path','');prize_path:=nullif(p_payload->>'prize_image_path','');
 if prize_path is null then raise exception 'Upload the event prize artwork';end if;
 if exists(select 1 from unnest(array[path,prize_path])p where p is not null and not exists(
  select 1 from storage.objects o where o.bucket_id='catalog-art' and o.name=p
   and (o.owner_id=auth.uid()::text or p=v.image_path or 'shared:'||p=e.boss->>'image_path')
   and (storage.foldername(o.name))[1] in('catalog',auth.uid()::text)
   and o.metadata->>'mimetype' in('image/png','image/jpeg','image/webp')
   and (o.metadata->>'size')::bigint between 1 and 8388608)) then raise exception 'Use valid admin-uploaded catalog artwork up to 8 MB';end if;
 if path is not null then boss_value:=jsonb_set(boss_value,'{image_path}',to_jsonb('shared:'||path));end if;
 if e.id is not null then
  old_context:=coalesce(current_setting('bf.raid_config_event',true),'');
  perform set_config('bf.raid_config_event',e.id::text,true);
  update public.bf_card_variants set parent_identity=parent,label=label_value,image_path=prize_path,active=pub where id=v.id returning * into v;
  perform set_config('bf.raid_config_event',old_context,true);
 else
  insert into public.bf_raid_events(starts_at,ends_at,boss,last_tick_at,created_by)
   values(w,w+interval '7 days',boss_value,w,auth.uid()) returning * into e;
  insert into public.bf_card_variants(parent_identity,label,image_path,created_by,create_request,raid_event_id,active)
   values(parent,label_value,prize_path,auth.uid(),req,e.id,pub) returning * into v;
 end if;
 update public.bf_raid_events set starts_at=w,ends_at=w+interval '7 days',boss=boss_value,prize_variant_id=v.id,
  prize_snapshot=jsonb_build_object('id',v.id,'label',v.label,'parent_identity',v.parent_identity,
   'parent_name',public.bf_variant_parent(v.parent_identity),'image_path','shared:'||v.image_path),
  base_snapshot=public.bf_raid_base_snapshot(parent),
  boosted_element=nullif(p_payload->>'boosted_element',''),status=case when pub then 'published' else 'draft' end,
  last_tick_at=case when pub then greatest(w,least(w+interval '7 days',date_trunc('hour',clock_timestamp()))) else w end where id=e.id;
 result:=jsonb_build_object('id',e.id);
 insert into public.bf_raid_requests(user_id,request_id,payload,result) values(auth.uid(),req,request_payload,result);
 return result;
end $$;

create function public.bf_raid_assign(p_event uuid,p_card uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare e public.bf_raid_events;j jsonb;r jsonb;payload_value jsonb:=jsonb_build_object('event',p_event,'card',p_card);old_payload jsonb;stamp timestamptz;
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 if p_request is null then raise exception 'Request identity required';end if;
 perform 1 from public.profiles where id=auth.uid() for update;
 select result,payload into r,old_payload from public.bf_raid_requests where user_id=auth.uid() and request_id=p_request;
 if found then if old_payload<>payload_value then raise exception 'Request already used for another assignment';end if;return r;end if;
 select * into e from public.bf_raid_events where id=p_event for update;
 stamp:=clock_timestamp();
 if stamp>=e.ends_at then raise exception 'This raid has closed';end if;
 if e.id is null or e.status<>'published' or stamp<e.starts_at or stamp>=e.ends_at then raise exception 'This raid is not open for enrollment';end if;
 perform 1 from public.cards where id=p_card and owner_id=auth.uid() for share;
 j:=public.bf_raid_pet(p_card,auth.uid(),e.boosted_element);
 stamp:=clock_timestamp();
 if stamp>=e.ends_at then raise exception 'This raid has closed';end if;
 insert into public.bf_raid_participants(event_id,user_id,card_id,pet,joined_at) values(e.id,auth.uid(),p_card,j,stamp)
  on conflict(event_id,user_id) do update set card_id=excluded.card_id,pet=excluded.pet;
 insert into public.bf_raid_rates(event_id,user_id,effective_at,pet) values(e.id,auth.uid(),stamp,j);
 r:=jsonb_build_object('ok',true);
 insert into public.bf_raid_requests(user_id,request_id,payload,result) values(auth.uid(),p_request,payload_value,r);
 return r;
end $$;

create function public.bf_raid_rate_changed() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare p record;j jsonb;card_value uuid;stamp timestamptz:=clock_timestamp();
begin
 if tg_table_name='bf_companions' then
  if new.level=old.level then return new;end if;card_value:=new.card_id;
 else card_value:=new.id;end if;
 for p in select rp.event_id,rp.user_id,e.boosted_element from public.bf_raid_participants rp
  join public.bf_raid_events e on e.id=rp.event_id where rp.card_id=card_value and e.status='published'
   and stamp>=e.starts_at and stamp<e.ends_at loop
  j:=public.bf_raid_pet(card_value,p.user_id,p.boosted_element);
  update public.bf_raid_participants set pet=j where event_id=p.event_id and user_id=p.user_id;
  insert into public.bf_raid_rates(event_id,user_id,effective_at,pet) values(p.event_id,p.user_id,stamp,j);
 end loop;
 return new;
end $$;
create trigger raid_claimed_level after update of level on public.bf_companions for each row execute function public.bf_raid_rate_changed();
create trigger raid_element_change after update of element,secondary_element,tertiary_element on public.cards for each row execute function public.bf_raid_rate_changed();

create function public.bf_raid_card_departure() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare p record;j jsonb;stamp timestamptz:=clock_timestamp();
begin
 if tg_op='UPDATE' and new.owner_id=old.owner_id then return new;end if;
 for p in select rp.event_id,rp.user_id from public.bf_raid_participants rp join public.bf_raid_events e on e.id=rp.event_id
  where rp.card_id=old.id and e.status='published' and stamp<e.ends_at loop
  update public.bf_raid_participants set card_id=null,pet=pet||'{"rate":0,"unavailable":true}'::jsonb
   where event_id=p.event_id and user_id=p.user_id and card_id=old.id returning pet into j;
  if found then insert into public.bf_raid_rates(event_id,user_id,effective_at,pet) values(p.event_id,p.user_id,stamp,j);end if;
 end loop;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger raid_card_removed before delete on public.cards for each row execute function public.bf_raid_card_departure();
create trigger raid_card_transferred after update of owner_id on public.cards for each row execute function public.bf_raid_card_departure();

create function public.bf_raid_public_pet(p_event uuid,p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.bf_raid_participants;e public.bf_raid_events;
begin
 select * into p from public.bf_raid_participants where event_id=p_event and user_id=p_user;
 select * into e from public.bf_raid_events where id=p_event;
 if e.status='published' and clock_timestamp()<e.ends_at and exists(
  select 1 from public.cards c join public.bf_companions cp on cp.card_id=c.id
  where c.id=p.card_id and c.owner_id=p_user and cp.user_id=p_user and cp.level>=2) then
  return public.bf_raid_pet(p.card_id,p_user,e.boosted_element);
 end if;
 return p.pet;
end $$;

create function public.bf_raid_advance() returns jsonb
language plpgsql security definer set search_path=public,pg_temp set timezone='UTC' as $$
declare e public.bf_raid_events;stamp timestamptz:=clock_timestamp();tick timestamptz;amount bigint;
 processed integer:=0;settled integer:=0;i integer;n integer;entry record;v public.bf_card_variants;m uuid;share bigint;bonus integer;
begin
 if not pg_try_advisory_xact_lock(752,33) then return jsonb_build_object('ticks',0,'settled',0,'busy',true);end if;
 for e in select * from public.bf_raid_events where status='published' and starts_at<=stamp
  and (last_tick_at<least(ends_at,date_trunc('hour',stamp)) or ends_at<=stamp)
  order by starts_at limit 4 for update skip locked loop
  for i in 1..12 loop
   tick:=e.last_tick_at+interval '1 hour';
   exit when tick>least(e.ends_at,date_trunc('hour',stamp));
   with added as (
    insert into public.bf_raid_ticks(event_id,tick_at,user_id,damage,pet)
    select e.id,tick,p.user_id,(h.pet->>'rate')::integer,h.pet from public.bf_raid_participants p
    cross join lateral(select rr.pet from public.bf_raid_rates rr where rr.event_id=p.event_id and rr.user_id=p.user_id
     and rr.effective_at<=tick order by effective_at desc,id desc limit 1)h
    where p.event_id=e.id and p.joined_at<tick and (h.pet->>'rate')::integer>=2 on conflict do nothing returning user_id,damage
   ),upd as(
    update public.bf_raid_participants p set damage=p.damage+a.damage from added a where p.event_id=e.id and p.user_id=a.user_id returning a.damage
   ) select coalesce(sum(damage),0) into amount from upd;
   e.total_damage:=e.total_damage+amount;e.last_tick_at:=tick;processed:=processed+1;
   update public.bf_raid_events set total_damage=e.total_damage,last_tick_at=tick where id=e.id;
  end loop;
  if e.last_tick_at=e.ends_at and stamp>=e.ends_at then
   select count(*) into n from public.bf_raid_participants where event_id=e.id and damage>0;
   select * into v from public.bf_card_variants where id=e.prize_variant_id;
   for entry in select p.*,row_number()over(order by damage desc,joined_at,user_id) place
    from public.bf_raid_participants p where event_id=e.id and damage>0 order by damage desc,joined_at,user_id loop
    share:=e.total_damage/n+case when entry.place<=mod(e.total_damage,n) then 1 else 0 end;
    bonus:=case when entry.place<=100 then 5000 else 0 end;m:=gen_random_uuid();
    insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path)
     values(m,'Boss Raid',md5('raid:'||e.id||':'||entry.user_id)::uuid,'player',entry.user_id,'Weekly Boss Raid rewards',
      'Your hourly damage: '||entry.damage||'. Shared coin pool: '||e.total_damage||' divided among '||n||
      ' qualified players. Your share: '||share||' coins. Top-100 bonus: '||bonus||
      ' coins. Your event-exclusive variant: '||v.label||'. Remainders and tied ranks use damage, earlier enrollment, then player ID.',
      jsonb_build_array(jsonb_build_object('kind','coins','quantity',share+bonus,'name','Raid coins'),
       jsonb_build_object('kind','raid_variant','quantity',1,'key',v.id,'name',v.label)),
      jsonb_build_object('raid_event',e.id),'/raid?event='||e.id);
    insert into public.bf_inbox_recipients(user_id,message_id) values(entry.user_id,m);
    insert into public.bf_raid_awards(event_id,user_id,message_id,rank,coin_share,top_bonus,variant_id)
     values(e.id,entry.user_id,m,entry.place,share,bonus,v.id);
   end loop;
   update public.bf_raid_events set status='settled',settled_at=stamp where id=e.id;settled:=settled+1;
  end if;
 end loop;
 return jsonb_build_object('ticks',processed,'settled',settled);
end $$;

create function public.bf_raid_grant(p_user uuid,p_message uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.bf_raid_awards;v public.bf_card_variants;c public.cards;previous text;j jsonb;grant_context text;
begin
 select * into a from public.bf_raid_awards where user_id=p_user and message_id=p_message;
 if a.event_id is null or not exists(select 1 from public.bf_raid_events where id=a.event_id and status='settled') then raise exception 'Raid award not found';end if;
 select * into v from public.bf_card_variants where id=a.variant_id and raid_event_id=a.event_id;
 if v.id is null then raise exception 'Raid prize is unavailable; your inbox award is retained';end if;
 if v.parent_identity not like 'animal:%' and not exists(select 1 from public.cards where discovery_identity=v.parent_identity) then
  select base_snapshot into j from public.bf_raid_events where id=a.event_id;
  if j is null or j='{}'::jsonb then raise exception 'Archived base is unavailable; your reward is retained';end if;
  grant_context:=coalesce(current_setting('bf.rank_reward_grant',true),'');
  perform set_config('bf.rank_reward_grant',p_user::text,true);
  insert into public.cards(owner_id,name,element,secondary_element,tertiary_element,power,category,rarity,recipe,discovery_identity,description)
  values(p_user,j->>'name',j->>'element',j->>'secondary_element',j->>'tertiary_element',(j->>'power')::integer,
   j->>'category',j->>'rarity',j->'recipe',v.parent_identity,'Base restored for an earned Boss Raid variant.') returning * into c;
  perform set_config('bf.rank_reward_grant',grant_context,true);
 else c:=public.bf_ranked_base_card(p_user,v.parent_identity);end if;
 previous:=coalesce(current_setting('bf.raid_claim_message',true),'');
 perform set_config('bf.raid_claim_message',p_message::text,true);
 insert into public.bf_variant_ownership(user_id,variant_id) values(p_user,v.id) on conflict do nothing;
 perform set_config('bf.raid_claim_message',previous,true);
 return public.bf_variant_info(v.id);
end $$;
do $$declare d text;old text:=$old$if g->>'kind'='coins' then$old$;begin
 d:=pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
 if position(old in d)=0 then raise exception 'Unexpected inbox claim implementation';end if;
 d:=replace(d,old,$new$if g->>'kind'='raid_variant' then
   if qty<>1 or not exists(select 1 from public.bf_raid_awards where user_id=uid and message_id=m.id and variant_id=(g->>'key')::uuid) then raise exception 'Invalid raid entitlement';end if;
   perform public.bf_raid_grant(uid,m.id);
  elsif g->>'kind'='coins' then$new$);
 execute d;
end $$;

create function public.bf_raid_state(p_event uuid default null,p_page integer default 0) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp set timezone='UTC' as $$
declare e public.bf_raid_events;rows jsonb;leaders jsonb;mine jsonb;pets_value jsonb;next_event jsonb;total integer;page_num integer:=greatest(0,least(coalesce(p_page,0),100000));
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 if p_event is not null then select * into e from public.bf_raid_events where id=p_event and status<>'draft';
 else
  select * into e from public.bf_raid_events where status<>'draft' and starts_at<=clock_timestamp()
   order by starts_at desc limit 1;
 end if;
 if p_event is not null and e.id is null then raise exception 'Published raid not found';end if;
 select jsonb_build_object('starts_at',starts_at,'ends_at',ends_at) into next_event from public.bf_raid_events
  where status='published' and starts_at>clock_timestamp() order by starts_at limit 1;
 select coalesce(jsonb_agg(public.bf_raid_pet(c.card_id,auth.uid(),e.boosted_element) order by c.level desc,c.card_id),'[]')
  into pets_value from public.bf_companions c join public.cards card on card.id=c.card_id
  where c.user_id=auth.uid() and c.level between 2 and 100000 and card.owner_id=auth.uid() and card.copies>0 and card.category in('Animal','Fusion');
 select count(*) into total from public.bf_raid_participants where event_id=e.id;
 with ranked as(select p.*,row_number()over(order by damage desc,joined_at,user_id) place from public.bf_raid_participants p where event_id=e.id)
 select coalesce(jsonb_agg(jsonb_build_object('user_id',r.user_id,'username',pr.username,'joined_at',r.joined_at,'pet',public.bf_raid_public_pet(e.id,r.user_id),
  'damage',r.damage,'qualified',r.damage>0,'rank',r.place) order by r.place),'[]') into rows
 from(select * from ranked order by place limit 30 offset page_num*30)r join public.profiles pr on pr.id=r.user_id;
 select coalesce(jsonb_agg(x.value),'[]') into leaders from (
  select jsonb_build_object('user_id',p.user_id,'username',pr.username,'joined_at',p.joined_at,'pet',public.bf_raid_public_pet(e.id,p.user_id),'damage',p.damage,
   'qualified',p.damage>0,'rank',row_number()over(order by p.damage desc,p.joined_at,p.user_id)) value
   from public.bf_raid_participants p join public.profiles pr on pr.id=p.user_id where p.event_id=e.id and p.damage>0
   order by p.damage desc,p.joined_at,p.user_id limit 100)x;
 select jsonb_build_object('user_id',p.user_id,'username',pr.username,'joined_at',p.joined_at,'pet',public.bf_raid_public_pet(e.id,p.user_id),'damage',p.damage,'qualified',p.damage>0)
  into mine from public.bf_raid_participants p join public.profiles pr on pr.id=p.user_id where p.event_id=e.id and p.user_id=auth.uid();
 return jsonb_build_object('event',public.bf_raid_event_info(e.id),'upcoming',next_event,'server_time',clock_timestamp(),
  'next_tick_at',case when e.status='published' and e.last_tick_at<e.ends_at then
    greatest(e.last_tick_at+interval '1 hour',least(e.ends_at,date_trunc('hour',clock_timestamp())+interval '1 hour')) else null end,
  'pets',pets_value,'participants',rows,'total_participants',total,'page',page_num,'page_size',30,'top',leaders,'me',mine);
end $$;

-- Public surface is authenticated and sanitized. Worker/grant/history functions
-- are private; RLS grants no direct client mutation or raw history access.
revoke all on function public.bf_raid_template(text),public.bf_raid_base_snapshot(text),public.bf_raid_pet(uuid,uuid,text),public.bf_raid_event_info(uuid),
 public.bf_raid_freeze(),public.bf_raid_variant_guard(),public.bf_raid_rate_changed(),public.bf_raid_grant(uuid,uuid),
 public.bf_raid_advance(),public.bf_raid_card_departure(),public.bf_raid_public_pet(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_raid_advance() to service_role;
revoke all on function public.bf_admin_raid_events(),public.bf_admin_raid_save(jsonb),public.bf_raid_assign(uuid,uuid,uuid),
 public.bf_raid_state(uuid,integer) from public,anon,authenticated;
grant execute on function public.bf_admin_raid_events(),public.bf_admin_raid_save(jsonb),public.bf_raid_assign(uuid,uuid,uuid),
 public.bf_raid_state(uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
