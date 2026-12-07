begin;

alter table public.bf_discoveries
  add column if not exists founder_was_guest boolean not null default false;

update public.bf_discoveries d
set founder_was_guest=true
from auth.users u
where d.kind='fusion'
  and d.founder_id=u.id
  and coalesce(u.is_anonymous,false)
  and not d.founder_was_guest;

create or replace function public.bf_discovery_mark_guest_origin()
returns trigger
language plpgsql
security definer
set search_path=public,auth,pg_temp
as $$
declare guest_origin boolean;
begin
  if new.kind='fusion' and new.founder_id is not null then
    select coalesce(u.is_anonymous,false) into guest_origin
    from auth.users u where u.id=new.founder_id;
    new.founder_was_guest:=coalesce(guest_origin,false);
  else
    new.founder_was_guest:=false;
  end if;
  return new;
end
$$;

revoke all on function public.bf_discovery_mark_guest_origin() from public,anon,authenticated;
drop trigger if exists bf_discoveries_mark_guest_origin on public.bf_discoveries;
create trigger bf_discoveries_mark_guest_origin
before insert on public.bf_discoveries
for each row execute function public.bf_discovery_mark_guest_origin();

create or replace function public.bf_discovery_art_state()
returns jsonb
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
declare uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in required';end if;
  return jsonb_build_object(
    'standalone_cards',true,
    'variants',(select coalesce(jsonb_agg(public.bf_variant_info(variant_id) order by acquired_at desc),'[]')
      from public.bf_variant_ownership where user_id=uid),
    'equips',(select coalesce(jsonb_agg(jsonb_build_object('card_id',card_id,'variant_id',variant_id)),'[]')
      from public.bf_variant_equips where user_id=uid),
    'submissions',(select coalesce(jsonb_agg(to_jsonb(s) order by created_at desc),'[]')
      from public.bf_art_submissions s where user_id=uid and s.kind='fusion'),
    'eligible_fusions',(select coalesce(jsonb_agg(jsonb_build_object(
        'identity',d.identity,
        'name',coalesce(s.name,d.name),
        'community_contributor',d.founder_id is distinct from uid
      ) order by d.discovered_at desc),'[]')
      from public.bf_discoveries d
      left join public.bf_shared_defaults s using(identity)
      where d.kind='fusion'
        and (
          (d.founder_id=uid and exists(
            select 1 from public.cards c
            where c.owner_id=uid and c.discovery_identity=d.identity and c.category='Fusion'
          ))
          or (
            d.founder_was_guest
            and s.image_path is null
            and not exists(
              select 1 from public.bf_art_submissions submitted
              where submitted.identity=d.identity and submitted.kind='fusion'
                and submitted.status in('pending','revision')
                and submitted.user_id<>uid
            )
            and not exists(
              select 1 from public.bf_art_submissions approved
              where approved.identity=d.identity and approved.kind='fusion'
                and approved.status='approved'
            )
          )
        )
    )
  );
end
$$;

create or replace function public.bf_submit_discovery_art(p_identity text,p_path text,p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  uid uuid:=auth.uid();
  s public.bf_art_submissions;
  kind text;
  title text;
  recipients uuid[];
  is_founder boolean;
  guest_origin boolean;
  shared_path text;
begin
  if uid is null then raise exception 'Sign in required';end if;
  if p_identity like 'variant:%' then raise exception 'Founder artwork submissions are disabled for variants';end if;
  if p_request is null then raise exception 'Upload request required';end if;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(p_identity,''),206));

  select * into s from public.bf_art_submissions
  where user_id=uid and request_id=p_request;
  if s.id is not null then
    if s.identity<>p_identity or s.image_path<>p_path then raise exception 'Upload request already used';end if;
    return to_jsonb(s);
  end if;

  select coalesce(g.name,d.name),d.founder_id=uid,d.founder_was_guest,g.image_path
  into title,is_founder,guest_origin,shared_path
  from public.bf_discoveries d
  left join public.bf_shared_defaults g using(identity)
  where d.kind='fusion' and d.identity=p_identity;

  if title is not null and coalesce(is_founder,false) and exists(
    select 1 from public.cards c
    where c.owner_id=uid and c.category='Fusion' and c.discovery_identity=p_identity
  ) then
    kind:='fusion';
  elsif title is not null and coalesce(guest_origin,false) and shared_path is null
    and not exists(
      select 1 from public.bf_art_submissions submitted
      where submitted.identity=p_identity and submitted.kind='fusion'
        and submitted.status in('pending','revision')
        and submitted.user_id<>uid
    )
    and not exists(
      select 1 from public.bf_art_submissions approved
      where approved.identity=p_identity and approved.kind='fusion'
        and approved.status='approved'
    ) then
    kind:='fusion';
  end if;

  if kind is null then
    select 'variant',public.bf_variant_parent(v.parent_identity)||' · '||v.label
    into kind,title
    from public.bf_card_variants v
    join public.bf_variant_ownership o on o.variant_id=v.id
    where 'variant:'||v.id::text=p_identity and v.founder_id=uid and o.user_id=uid;
  end if;
  if kind is null then raise exception 'Only the fusion founder may submit this artwork, except for guest-created fusions without shared art';end if;

  if not exists(
    select 1 from storage.objects
    where bucket_id='discovery-art' and name=p_path
      and owner_id=uid::text and (storage.foldername(name))[1]=uid::text
      and metadata->>'mimetype' in('image/png','image/jpeg','image/webp')
      and (metadata->>'size')::bigint between 1 and 8388608
  ) then raise exception 'Upload your PNG, JPEG or WebP image (up to 8 MB) first';end if;

  update public.bf_art_submissions set status='superseded'
  where identity=p_identity and status='pending';

  insert into public.bf_art_submissions(user_id,request_id,identity,kind,name,username,image_path)
  values(uid,p_request,p_identity,kind,title,(select username from public.profiles where id=uid),p_path)
  returning * into s;

  select array_agg(user_id) into recipients from public.bf_admin_users;
  perform public.bf_art_notify(uid,recipients,'Artwork review requested',
    s.username||' submitted artwork for '||title||'. It is private until approved.','/admin?review='||s.id);
  return to_jsonb(s);
end
$$;

commit;
