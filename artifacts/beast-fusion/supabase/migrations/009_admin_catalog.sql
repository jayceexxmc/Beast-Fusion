begin;
create table public.bf_admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now()
);
create table public.bf_admin_login_attempts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_at timestamptz not null, attempts integer not null
);
alter table public.bf_admin_users enable row level security;
alter table public.bf_admin_login_attempts enable row level security;
revoke all on public.bf_admin_users,public.bf_admin_login_attempts from public,anon,authenticated;
create function public.bf_is_admin()
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select auth.uid() is not null and exists(select 1 from public.bf_admin_users where user_id=auth.uid())
$$;
create function public.bf_admin_status()
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select jsonb_build_object('admin',public.bf_is_admin())
$$;
-- Called exclusively by the trusted API after validating the real Supabase user.
create function public.bf_admin_login_attempt(p_uid uuid)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.bf_admin_login_attempts;
begin
  insert into public.bf_admin_login_attempts values(p_uid,clock_timestamp(),1)
    on conflict(user_id) do update set
    attempts=case when bf_admin_login_attempts.window_at<clock_timestamp()-interval '2 minutes' then 1
      else bf_admin_login_attempts.attempts+1 end,
    window_at=case when bf_admin_login_attempts.window_at<clock_timestamp()-interval '2 minutes'
      then clock_timestamp() else bf_admin_login_attempts.window_at end returning * into a;
  return a.attempts<=5;
end $$;
create function public.bf_admin_grant(p_uid uuid)
returns void language sql security definer set search_path=public,pg_temp as $$
  insert into public.bf_admin_users(user_id) values(p_uid) on conflict do nothing
$$;
create function public.bf_admin_catalog(p_kind text,p_search text,p_page integer)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb; total bigint; pattern text;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if p_kind not in('animal','fusion','starter') or p_page<0 or p_page>100000 or length(p_search)>100 then
    raise exception 'Invalid catalog filter';
  end if;
  pattern:='%'||replace(replace(coalesce(p_search,''),'%',''),'_','')||'%';
  with items as (
    select a.id::text id,'animal:'||a.id::text identity,a.name,a.element,null::text secondary_element,a.power,a.rarity,a.art_seed,'Animal'::text category
      from public.bf_animal_catalog a where p_kind='animal'
    union all select f.id::text,f.identity,f.name,f.element,f.secondary_element,f.power,f.rarity,f.art_seed,'Fusion'
      from public.bf_discoveries f where p_kind='fusion' and f.kind='fusion'
    union all select s.identity,s.identity,s.name,s.element,null::text,s.power,'common',null::integer,'Animal'
      from public.bf_starter_species s where p_kind='starter'
  ), filtered as (
    select i.id,i.identity,coalesce(s.name,i.name) name,i.element,i.secondary_element,i.power,i.rarity,i.art_seed,i.category,
      s.image_path shared_image_path from items i left join public.bf_shared_defaults s using(identity)
      where coalesce(s.name,i.name) ilike pattern
  ), page as (select * from filtered order by name,id limit 40 offset p_page*40)
  select (select count(*) from filtered),coalesce((select jsonb_agg(to_jsonb(page)) from page),'[]')
    into total,result;
  return jsonb_build_object('entries',result,'total',total);
end $$;
create function public.bf_admin_action(p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare key text; title text; path text; cid uuid; e text; tier text; power_value numeric;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if p_action='create_animal' then
    title:=trim(p_payload->>'name'); e:=p_payload->>'element'; tier:=p_payload->>'rarity';
    power_value:=(p_payload->>'power')::numeric;
    if title is null or length(title) not between 1 and 80 or e not in('Air','Water','Earth')
      or e is null or tier not in('common','uncommon','rare','epic','mythical') or tier is null
      or power_value is null or power_value<>trunc(power_value) or power_value not between 0 and 10
      or length(coalesce(p_payload->>'species',''))>120 then raise exception 'Invalid animal card'; end if;
    if exists(select 1 from public.bf_animal_catalog a left join public.bf_shared_defaults s
      on s.identity='animal:'||a.id::text where lower(coalesce(s.name,a.name))=lower(title)) then
      raise exception 'An animal with that name already exists'; end if;
    cid:=gen_random_uuid();
    insert into public.bf_animal_catalog(id,name,element,power,rarity,species,art_seed)
      values(cid,title,e,power_value::integer,tier,coalesce(nullif(trim(p_payload->>'species'),''),title),
        floor(random()*2147483647)::integer);
    return jsonb_build_object('ok',true,'id',cid,'identity','animal:'||cid::text);
  end if;
  key:=p_payload->>'identity';
  if key is null or not (
    exists(select 1 from public.bf_animal_catalog where 'animal:'||id::text=key)
    or exists(select 1 from public.bf_discoveries where identity=key and kind='fusion')
    or exists(select 1 from public.bf_starter_species where identity=key)) then
    raise exception 'Unknown shared card';
  end if;
  if p_action='rename' then
    title:=trim(p_payload->>'name');
    if title is null or length(title) not between 1 and 80 then raise exception 'Use a name of 1–80 characters'; end if;
    insert into public.bf_shared_defaults(identity,name) values(key,title)
      on conflict(identity) do update set name=excluded.name,updated_at=clock_timestamp();
  elsif p_action='set_art' then
    path:=nullif(p_payload->>'image_path','');
    if path is not null and not exists(select 1 from storage.objects where bucket_id='catalog-art' and name=path
      and lower(metadata->>'mimetype') in('image/png','image/jpeg','image/webp')
      and (metadata->>'size')::bigint between 1 and 8388608) then
      raise exception 'Upload a valid PNG, JPEG or WebP image first';
    end if;
    insert into public.bf_shared_defaults(identity,image_path) values(key,path)
      on conflict(identity) do update set image_path=excluded.image_path,updated_at=clock_timestamp();
  else raise exception 'Unknown administrator action';
  end if;
  return jsonb_build_object('ok',true,'identity',key);
end $$;
create function public.bf_apply_shared_defaults()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update public.cards set shared_name=new.name,shared_image_path=new.image_path where discovery_identity=new.identity;
  return new;
end $$;
create trigger bf_apply_shared_defaults after insert or update on public.bf_shared_defaults
  for each row execute function public.bf_apply_shared_defaults();
-- New deck snapshots resolve shared names, but old snapshots remain immutable.
do $$ declare body text; begin
  select pg_get_functiondef('public.bf_deck(uuid,uuid)'::regprocedure) into body;
  if position('to_jsonb(c)||jsonb_build_object(''slot'',x.n-1)' in body)=0 then
    raise exception 'Unexpected deck snapshot definition';
  end if;
  body:=replace(body,'to_jsonb(c)||jsonb_build_object(''slot'',x.n-1)',
    'to_jsonb(c)||jsonb_build_object(''slot'',x.n-1,''name'',coalesce(c.shared_name,c.name))');
  execute body;
end $$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
  values('catalog-art','catalog-art',false,8388608,array['image/png','image/jpeg','image/webp'])
  on conflict(id) do update set public=false,file_size_limit=8388608,allowed_mime_types=excluded.allowed_mime_types;
create policy bf_shared_art_read on storage.objects for select to authenticated
  using(bucket_id='catalog-art');
create policy bf_shared_art_insert on storage.objects for insert to authenticated
  with check(bucket_id='catalog-art' and public.bf_is_admin());
create policy bf_shared_art_update on storage.objects for update to authenticated
  using(bucket_id='catalog-art' and public.bf_is_admin()) with check(bucket_id='catalog-art' and public.bf_is_admin());
create policy bf_shared_art_delete on storage.objects for delete to authenticated
  using(bucket_id='catalog-art' and public.bf_is_admin());
revoke all on function public.bf_admin_login_attempt(uuid),public.bf_admin_grant(uuid),public.bf_apply_shared_defaults()
  from public,anon,authenticated;
grant execute on function public.bf_admin_login_attempt(uuid),public.bf_admin_grant(uuid) to service_role;
revoke all on function public.bf_is_admin(),public.bf_admin_status(),public.bf_admin_catalog(text,text,integer),
  public.bf_admin_action(text,jsonb) from public,anon;
grant execute on function public.bf_is_admin(),public.bf_admin_status(),public.bf_admin_catalog(text,text,integer),
  public.bf_admin_action(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
