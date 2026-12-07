begin;
create table public.bf_bible_progress (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 seconds numeric(10,3) not null default 0 check(seconds between 0 and 600),
 successful_claims integer not null default 0 check(successful_claims>=0),
 sealed_crates integer not null default 0 check(sealed_crates>=0),
 pending_outcome integer check(pending_outcome between 0 and 2),
 active_session uuid, lease_until timestamptz, last_heartbeat_at timestamptz,was_active boolean not null default false,
 book_id text not null default 'GEN', chapter integer not null default 1 check(chapter>0)
);
create table public.bf_bible_readers (
 user_id uuid references public.profiles(id) on delete cascade,
 session_id uuid, loaded_at timestamptz not null,
 primary key(user_id,session_id)
);
create table public.bf_bible_claims (
 user_id uuid references public.profiles(id) on delete cascade,
 request_id uuid, receipt jsonb not null, created_at timestamptz not null default clock_timestamp(),
 primary key(user_id,request_id)
);
create table public.bf_blessed_openings (
 user_id uuid references public.profiles(id) on delete cascade,
 request_id uuid, receipt jsonb not null, created_at timestamptz not null default clock_timestamp(),
 primary key(user_id,request_id)
);
alter table public.bf_bible_progress enable row level security;
alter table public.bf_bible_readers enable row level security;
alter table public.bf_bible_claims enable row level security;
alter table public.bf_blessed_openings enable row level security;
revoke all on public.bf_bible_progress,public.bf_bible_readers,public.bf_bible_claims,public.bf_blessed_openings from public,anon,authenticated;

alter table public.bf_coin_events drop constraint bf_coin_events_kind_check;
alter table public.bf_coin_events add constraint bf_coin_events_kind_check check
 (kind in('match','level','hourly','daily','crate','minigame','care','admin','paid_store','bible'));

-- Only the authenticated backend may call these operations. p_user is taken
-- from Supabase's verified /auth/v1/user response, never from a browser payload.
create function public.bf_bible_state(p_user uuid,p_session uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.bf_bible_progress;
begin
 if p_user is null then raise exception 'Sign in to read';end if;
 insert into public.bf_bible_progress(user_id) values(p_user) on conflict do nothing;
 select * into s from public.bf_bible_progress where user_id=p_user;
 return jsonb_build_object('seconds',floor(s.seconds),'claims_until_crate',6-mod(s.successful_claims,6),
  'sealed_crates',s.sealed_crates,'active_elsewhere',coalesce(s.lease_until>clock_timestamp() and s.active_session<>p_session,false),
  'book_id',s.book_id,'chapter',s.chapter,'server_time',clock_timestamp());
end $$;
create function public.bf_bible_loaded(p_user uuid,p_session uuid,p_book text,p_chapter integer) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_user is null or p_session is null then raise exception 'Sign in to read';end if;
 insert into public.bf_bible_progress(user_id) values(p_user) on conflict do nothing;
 update public.bf_bible_progress set book_id=p_book,chapter=p_chapter where user_id=p_user;
 insert into public.bf_bible_readers(user_id,session_id,loaded_at) values(p_user,p_session,clock_timestamp())
 on conflict(user_id,session_id) do update set loaded_at=excluded.loaded_at;
 delete from public.bf_bible_readers where user_id=p_user and loaded_at<clock_timestamp()-interval '1 day';
end $$;
create function public.bf_bible_heartbeat(p_user uuid,p_session uuid,p_visible boolean,p_has_text boolean,p_active boolean) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.bf_bible_progress;n timestamptz:=clock_timestamp();elapsed numeric;eligible boolean;
begin
 if p_user is null or p_session is null then raise exception 'Sign in to read';end if;
 insert into public.bf_bible_progress(user_id) values(p_user) on conflict do nothing;
 select * into s from public.bf_bible_progress where user_id=p_user for update;
 if s.active_session is distinct from p_session and s.lease_until>n then return public.bf_bible_state(p_user,p_session);end if;
 if s.active_session is distinct from p_session or coalesce(s.lease_until,n)<n then
  s.last_heartbeat_at:=null;
  s.was_active:=false;
 end if;
 elapsed:=extract(epoch from(n-s.last_heartbeat_at));
 -- No catch-up for gaps longer than 30s. Rapid or concurrent heartbeats
 -- divide the same wall-clock interval and cannot accelerate it.
 eligible:=p_visible and p_has_text and p_active and exists(
  select 1 from public.bf_bible_readers where user_id=p_user and session_id=p_session and loaded_at>n-interval '1 day');
 if eligible and s.was_active and elapsed between 0 and 30 then
  s.seconds:=least(600,s.seconds+elapsed);
 end if;
 update public.bf_bible_progress set seconds=s.seconds,active_session=p_session,
  lease_until=case when eligible then n+interval '40 seconds' else n end,
  last_heartbeat_at=n,was_active=eligible where user_id=p_user;
 return public.bf_bible_state(p_user,p_session);
end $$;
create function public.bf_bible_claim(p_user uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.bf_bible_progress;r jsonb;before_level integer;after_level integer;new_total integer;crate boolean;
begin
 if p_user is null or p_request is null then raise exception 'Sign in to claim';end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select * into s from public.bf_bible_progress where user_id=p_user for update;
 select receipt into r from public.bf_bible_claims where user_id=p_user and request_id=p_request;
 if r is not null then return r;end if;
 if s.user_id is null or s.seconds<600 then raise exception 'Complete 10 eligible reading minutes before claiming';end if;
 select level,total_xp+100 into before_level,new_total from public.profiles where id=p_user for update;
 after_level:=public.level_for_xp(new_total);
 update public.profiles set total_xp=new_total,level=after_level where id=p_user;
 perform public.bf_credit_coins(p_user,'bible-claim:'||p_request,'bible',100,jsonb_build_object('account_xp',100));
 crate:=mod(s.successful_claims+1,6)=0;
 update public.bf_bible_progress set seconds=0,successful_claims=successful_claims+1,
  sealed_crates=sealed_crates+case when crate then 1 else 0 end,last_heartbeat_at=null,lease_until=null,was_active=false
  where user_id=p_user returning * into s;
 r:=jsonb_build_object('seconds',0,'account_xp',100,'coins',100,'level_before',before_level,'level_after',after_level,
  'claims_until_crate',6-mod(s.successful_claims,6),'sealed_crates',s.sealed_crates,'crate_awarded',crate);
 insert into public.bf_bible_claims(user_id,request_id,receipt) values(p_user,p_request,r);
 return r;
end $$;

-- An earned prize uses the existing private reward-grant path, not ordinary
-- player fusion creation. It charges neither ingredients nor Fusion Cells.
-- Ingredients are three real Mythic animals from the current eligible public
-- crate pool, one per element. Their sorted species identities give the same
-- recipe-based first-discovery identity as ordinary player fusions.
create function public.bf_blessed_fusion(p_user uuid,p_request uuid) returns public.cards
language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.bf_animal_catalog;e text;ingredients jsonb:='[]';identities text[]:='{}';key text;
 c public.cards;uname text;nm text;pw integer;previous text:=coalesce(current_setting('bf.rank_reward_grant',true),'');
begin
 perform pg_advisory_xact_lock_shared(hashtextextended('bf-catalog-presentation',0));
 foreach e in array array['Air','Earth','Water'] loop
  select * into a from public.bf_crate_animal_pool where rarity='mythical' and element=e order by random() limit 1;
  if a.id is null then return null;end if;
  identities:=array_append(identities,'animal:'||a.id);
  ingredients:=ingredients||jsonb_build_array(jsonb_build_object('identity','animal:'||a.id,'name',a.name,
   'element',a.element,'rarity',a.rarity,'power',a.power));
 end loop;
 select 'fusion:'||public.bf_hash_token(jsonb_agg(x order by x)::text) into key from unnest(identities)x;
 perform pg_advisory_xact_lock(hashtextextended('fusion-recipe:'||key,0));
 select username into uname from public.profiles where id=p_user;
 nm:='Blessed Fusion · '||substring(p_request::text,1,8);pw:=public.bf_random_int(11);
 insert into public.bf_discoveries(kind,identity,name,element,secondary_element,power,rarity,recipe,founder_id,founder_username,discovered_at)
 select kind,key,nm,'Air','Earth',pw,'mythical',jsonb_build_object('ingredients',ingredients),p_user,uname,clock_timestamp()
 from unnest(array['fusion','mythical'])kind on conflict on constraint bf_discoveries_kind_identity_key do nothing;
 perform set_config('bf.rank_reward_grant',p_user::text,true);
 insert into public.cards(owner_id,name,element,secondary_element,tertiary_element,power,category,rarity,description,
  recipe,discovery_identity,shared_name,shared_image_path)
 values(p_user,nm,'Air','Earth','Water',pw,'Fusion','mythical','A triple-element Mythic fusion earned from a Blessed Crate.',
  jsonb_build_object('parents','[]'::jsonb,'ingredients',ingredients,'reward','blessed'),key,
  (select name from public.bf_shared_defaults where identity=key),
  (select image_path from public.bf_shared_defaults where identity=key)) returning * into c;
 perform set_config('bf.rank_reward_grant',previous,true);
 return c;
end $$;
create function public.bf_bible_open_crate(p_user uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.bf_bible_progress;r jsonb;pick integer;c public.cards;
begin
 if p_user is null or p_request is null then raise exception 'Sign in to open your crate';end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select * into s from public.bf_bible_progress where user_id=p_user for update;
 select receipt into r from public.bf_blessed_openings where user_id=p_user and request_id=p_request;
 if r is not null then return r;end if;
 if s.user_id is null or s.sealed_crates<1 then raise exception 'Earn a Blessed Crate by claiming six reading rewards';end if;
 pick:=coalesce(s.pending_outcome,public.bf_random_int(3));
 if pick=0 then
  c:=public.bf_blessed_fusion(p_user,p_request);
  if c.id is null then
   update public.bf_bible_progress set pending_outcome=0 where user_id=p_user;
   return jsonb_build_object('request_id',p_request,'outcome','unavailable','sealed_crates',s.sealed_crates,
    'message','The eligible catalog needs a Mythic animal from each element for this fusion. Your crate and selected fusion reward are reserved; retry after the catalog is updated. The outcome will not be rerolled.');
  end if;
  r:=jsonb_build_object('outcome','triple_fusion','card',to_jsonb(c));
 elsif pick=1 then
  perform public.bf_credit_coins(p_user,'blessed-crate:'||p_request,'bible',1500,'{"reward":"blessed_crate"}');
  r:=jsonb_build_object('outcome','coins','coins',1500);
 else
  insert into public.bf_ranked_inventory(user_id) values(p_user) on conflict do nothing;
  update public.bf_ranked_inventory set variant_tokens=variant_tokens+1 where user_id=p_user;
  r:=jsonb_build_object('outcome','variant_token');
 end if;
 update public.bf_bible_progress set sealed_crates=sealed_crates-1,pending_outcome=null where user_id=p_user returning * into s;
 r:=r||jsonb_build_object('request_id',p_request,'sealed_crates',s.sealed_crates);
 insert into public.bf_blessed_openings(user_id,request_id,receipt) values(p_user,p_request,r);
 return r;
end $$;
revoke all on function public.bf_bible_state(uuid,uuid),public.bf_bible_loaded(uuid,uuid,text,integer),
 public.bf_bible_heartbeat(uuid,uuid,boolean,boolean,boolean),public.bf_bible_claim(uuid,uuid),
 public.bf_bible_open_crate(uuid,uuid),public.bf_blessed_fusion(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_bible_state(uuid,uuid),public.bf_bible_loaded(uuid,uuid,text,integer),
 public.bf_bible_heartbeat(uuid,uuid,boolean,boolean,boolean),public.bf_bible_claim(uuid,uuid),
 public.bf_bible_open_crate(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
