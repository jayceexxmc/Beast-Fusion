begin;

create table public.bf_ai_devotional_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  devotional_id uuid not null,
  title text not null check (length(btrim(title)) between 1 and 100),
  body text not null check (length(btrim(body)) between 1 and 25000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  submitted_at timestamptz not null default clock_timestamp(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  published_devotional_id uuid references public.bf_devotionals(id) on delete set null,
  unique (user_id,devotional_id),
  foreign key (user_id,devotional_id)
    references public.bf_ai_devotional_generations(user_id,devotional_id) on delete cascade
);

create index bf_ai_devotional_submissions_pending
  on public.bf_ai_devotional_submissions(submitted_at,id)
  where status='pending';
alter table public.bf_ai_devotional_submissions enable row level security;
revoke all on public.bf_ai_devotional_submissions from public,anon,authenticated;

create function public.bf_ai_devotional_submit(
  p_user uuid,p_devotional uuid,p_title text,p_body text
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  generation_status text;
  submission_id uuid;
  submission_status text;
begin
  if p_user is null or p_devotional is null
    or p_title is null or length(btrim(p_title)) not between 1 and 100
    or p_body is null or length(btrim(p_body)) not between 1 and 25000
  then
    raise exception 'This devotional submission is incomplete';
  end if;

  select g.status into generation_status
  from public.bf_ai_devotional_generations g
  where g.user_id=p_user and g.devotional_id=p_devotional
  for update;
  if not found or generation_status<>'issued' then
    raise exception 'This generated devotional is no longer available to submit';
  end if;

  insert into public.bf_ai_devotional_submissions(user_id,devotional_id,title,body)
  values(p_user,p_devotional,btrim(p_title),btrim(p_body))
  on conflict(user_id,devotional_id) do nothing
  returning id,status into submission_id,submission_status;

  if submission_id is null then
    select s.id,s.status into submission_id,submission_status
    from public.bf_ai_devotional_submissions s
    where s.user_id=p_user and s.devotional_id=p_devotional;
    return jsonb_build_object(
      'submission_id',submission_id,'status',submission_status,'already_submitted',true
    );
  end if;

  return jsonb_build_object(
    'submission_id',submission_id,'status',submission_status,'already_submitted',false
  );
end;
$$;

create function public.bf_admin_ai_devotional_submission_state(p_user uuid)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_user is null or not exists(
    select 1 from public.bf_admin_users a where a.user_id=p_user
  ) then
    raise exception 'Administrator access required';
  end if;
  return jsonb_build_object(
    'submissions',(
      select coalesce(jsonb_agg(jsonb_build_object(
        'id',s.id,'title',s.title,'body',s.body,'submitted_at',s.submitted_at,
        'submitter_name',coalesce(nullif(p.username,''),'Player')
      ) order by s.submitted_at,s.id),'[]'::jsonb)
      from public.bf_ai_devotional_submissions s
      left join public.profiles p on p.id=s.user_id
      where s.status='pending'
    )
  );
end;
$$;

create function public.bf_admin_ai_devotional_submission_review(
  p_user uuid,p_submission uuid,p_approve boolean
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  submission public.bf_ai_devotional_submissions;
  devotional_id_value uuid;
begin
  if p_user is null or not exists(
    select 1 from public.bf_admin_users a where a.user_id=p_user
  ) then
    raise exception 'Administrator access required';
  end if;
  if p_submission is null or p_approve is null then
    raise exception 'Choose a submission and review decision';
  end if;

  select * into submission
  from public.bf_ai_devotional_submissions
  where id=p_submission
  for update;
  if not found then raise exception 'Generated devotional submission not found'; end if;

  if submission.status<>'pending' then
    return jsonb_build_object(
      'status',submission.status,'devotional_id',submission.published_devotional_id,
      'already_reviewed',true
    );
  end if;

  if p_approve then
    insert into public.bf_devotionals(id,title,author,body,published,version,created_by,updated_by)
    values(gen_random_uuid(),submission.title,'Generated',submission.body,true,1,p_user,p_user)
    returning id into devotional_id_value;
    update public.bf_ai_devotional_submissions
    set status='approved',reviewed_by=p_user,reviewed_at=clock_timestamp(),
        published_devotional_id=devotional_id_value
    where id=p_submission;
    return jsonb_build_object(
      'status','approved','devotional_id',devotional_id_value,'already_reviewed',false
    );
  end if;

  update public.bf_ai_devotional_submissions
  set status='rejected',reviewed_by=p_user,reviewed_at=clock_timestamp()
  where id=p_submission;
  return jsonb_build_object('status','rejected','devotional_id',null,'already_reviewed',false);
end;
$$;

revoke all on function public.bf_ai_devotional_submit(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.bf_ai_devotional_submit(uuid,uuid,text,text) to service_role;
revoke all on function public.bf_admin_ai_devotional_submission_state(uuid) from public,anon,authenticated;
grant execute on function public.bf_admin_ai_devotional_submission_state(uuid) to service_role;
revoke all on function public.bf_admin_ai_devotional_submission_review(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.bf_admin_ai_devotional_submission_review(uuid,uuid,boolean) to service_role;

notify pgrst,'reload schema';
commit;
