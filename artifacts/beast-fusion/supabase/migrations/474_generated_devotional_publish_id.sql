begin;

create or replace function public.bf_admin_ai_devotional_submission_review(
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

notify pgrst,'reload schema';
commit;
