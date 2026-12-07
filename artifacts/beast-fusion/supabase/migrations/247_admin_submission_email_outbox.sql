begin;

create table public.bf_admin_submission_email_outbox (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check(event_type in ('fusion_art', 'custom_voucher')),
  source_id uuid not null,
  payload jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  next_attempt_at timestamptz not null default clock_timestamp(),
  locked_until timestamptz,
  attempts integer not null default 0 check(attempts >= 0),
  sent_at timestamptz,
  last_error text
);
create index bf_admin_submission_email_pending
  on public.bf_admin_submission_email_outbox(next_attempt_at, created_at)
  where sent_at is null;
alter table public.bf_admin_submission_email_outbox enable row level security;
revoke all on public.bf_admin_submission_email_outbox from public, anon, authenticated;

create function public.bf_queue_fusion_art_email()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.kind='fusion' and new.status='pending' then
    insert into public.bf_admin_submission_email_outbox(event_type,source_id,payload)
    values('fusion_art',new.id,jsonb_build_object(
      'player',left(coalesce(new.username,'Player'),80),
      'name',left(new.name,120),
      'review_id',new.id::text
    ));
  end if;
  return new;
end $$;
create trigger bf_queue_fusion_art_email_insert
  after insert on public.bf_art_submissions
  for each row execute function public.bf_queue_fusion_art_email();
create trigger bf_queue_fusion_art_email_status
  after update of status on public.bf_art_submissions
  for each row when (old.status is distinct from new.status)
  execute function public.bf_queue_fusion_art_email();

create function public.bf_queue_custom_voucher_email()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare player_name text;
begin
  if new.status='pending' then
    select coalesce(nullif(trim(p.username),''),'Player') into player_name
      from public.profiles p where p.id=new.user_id;
    insert into public.bf_admin_submission_email_outbox(event_type,source_id,payload)
    values('custom_voucher',new.id,jsonb_build_object(
      'player',left(coalesce(player_name,'Player'),80),
      'name',left(coalesce(new.name,'Untitled card'),120),
      'element',new.element,
      'power',new.power
    ));
  end if;
  return new;
end $$;
create trigger bf_queue_custom_voucher_email_insert
  after insert on public.bf_ranked_custom_requests
  for each row execute function public.bf_queue_custom_voucher_email();
create trigger bf_queue_custom_voucher_email_status
  after update of status on public.bf_ranked_custom_requests
  for each row when (old.status is distinct from new.status)
  execute function public.bf_queue_custom_voucher_email();

create function public.bf_admin_submission_email_claim(p_limit integer default 10)
returns table(notification_id uuid,event_type text,payload jsonb,attempt_count integer)
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;

  return query
  with candidates as (
    select o.id
      from public.bf_admin_submission_email_outbox o
     where o.sent_at is null
       and o.next_attempt_at<=clock_timestamp()
       and (o.locked_until is null or o.locked_until<clock_timestamp())
     order by o.created_at
     limit greatest(1,least(coalesce(p_limit,10),25))
     for update skip locked
  ), claimed as (
    update public.bf_admin_submission_email_outbox o
       set locked_until=clock_timestamp()+interval '2 minutes',
           attempts=o.attempts+1
      from candidates c
     where o.id=c.id
    returning o.id,o.event_type,o.payload,o.attempts,o.created_at
  )
  select c.id,c.event_type,c.payload,c.attempts
    from claimed c order by c.created_at;
end $$;

create function public.bf_admin_submission_email_recipients()
returns table(admin_user_id uuid,email text)
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;
  return query
    select a.user_id,u.email::text
      from public.bf_admin_users a
      join auth.users u on u.id=a.user_id
     where nullif(trim(u.email),'') is not null
     order by a.user_id;
end $$;

create function public.bf_admin_submission_email_finish(
  p_notification_id uuid,p_sent boolean,p_error text default null
)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare updated_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;

  if p_sent then
    update public.bf_admin_submission_email_outbox
       set sent_at=clock_timestamp(),locked_until=null,last_error=null
     where id=p_notification_id and sent_at is null
     returning id into updated_id;
  else
    update public.bf_admin_submission_email_outbox
       set locked_until=null,
           next_attempt_at=clock_timestamp()+make_interval(secs =>
             least(3600,15*power(2,least(greatest(attempts-1,0),8)))::integer),
           last_error=left(coalesce(p_error,'delivery_failed'),120)
     where id=p_notification_id and sent_at is null
     returning id into updated_id;
  end if;
  if updated_id is null then raise exception 'Email notification is missing or already sent';end if;
end $$;

revoke all on function public.bf_queue_fusion_art_email() from public,anon,authenticated;
revoke all on function public.bf_queue_custom_voucher_email() from public,anon,authenticated;
revoke all on function public.bf_admin_submission_email_claim(integer) from public,anon,authenticated;
revoke all on function public.bf_admin_submission_email_recipients() from public,anon,authenticated;
revoke all on function public.bf_admin_submission_email_finish(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.bf_admin_submission_email_claim(integer) to service_role;
grant execute on function public.bf_admin_submission_email_recipients() to service_role;
grant execute on function public.bf_admin_submission_email_finish(uuid,boolean,text) to service_role;

notify pgrst,'reload schema';
commit;
