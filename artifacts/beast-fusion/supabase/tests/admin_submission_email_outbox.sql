begin;

do $test$
declare
  uid uuid := gen_random_uuid();
  v_request_id uuid := gen_random_uuid();
  v_voucher_id uuid;
  claimed integer := 0;
  job record;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(uid,uid::text||'@submission-email.test','{"username":"SubmissionEmailQA"}');
  insert into public.bf_admin_users(user_id) values(uid);

  insert into public.bf_ranked_custom_requests(user_id,month,status,name,element,power)
    values(uid,date_trunc('month',current_date)::date,'available','Voucher Art QA','Air',4)
    returning id into v_voucher_id;
  update public.bf_ranked_custom_requests set status='pending' where id=v_voucher_id;
  update public.bf_ranked_custom_requests set name='Voucher Art QA Revised' where id=v_voucher_id;
  update public.bf_ranked_custom_requests set status='rejected' where id=v_voucher_id;
  update public.bf_ranked_custom_requests set status='pending' where id=v_voucher_id;

  insert into public.bf_art_submissions(user_id,request_id,identity,kind,name,username,image_path)
    values(uid,v_request_id,'fusion:submission-email-qa','fusion','Fusion Art QA','SubmissionEmailQA',
      'submission-email-qa/'||uid::text||'.png');
  insert into public.bf_art_submissions(user_id,request_id,identity,kind,name,username,image_path)
    values(uid,v_request_id,'fusion:submission-email-qa','fusion','Fusion Art QA','SubmissionEmailQA',
      'submission-email-qa/'||uid::text||'.png')
    on conflict(user_id,request_id) do nothing;

  assert (select count(*)=3 from public.bf_admin_submission_email_outbox
    where source_id=v_voucher_id or payload->>'name' in('Voucher Art QA','Voucher Art QA Revised','Fusion Art QA')),
    'A voucher submission, voucher resubmission, and fusion artwork should each enqueue one email';
  assert (select count(*)=2 from public.bf_admin_submission_email_outbox where source_id=v_voucher_id),
    'A voucher status transition back to pending should enqueue a fresh notification';
  assert (select count(*)=1 from public.bf_admin_submission_email_outbox where event_type='fusion_art'),
    'A retried fusion upload request should not enqueue a duplicate';

  perform set_config('request.jwt.claim.role','service_role',true);
  assert exists(select 1 from public.bf_admin_submission_email_recipients()
    where admin_user_id=uid and email=uid::text||'@submission-email.test'),
    'Only the server-side recipient RPC should reveal registered admin addresses';
  for job in select * from public.bf_admin_submission_email_claim(10) loop
    claimed:=claimed+1;
    perform public.bf_admin_submission_email_finish(job.notification_id,true,null);
  end loop;
  assert claimed=3, 'The worker claim function should return all queued events';
  assert (select count(*)=3 from public.bf_admin_submission_email_outbox where sent_at is not null),
    'Completed email notifications should be marked sent';
  assert not exists(select 1 from public.bf_admin_submission_email_claim(10)),
    'Completed notifications should not be claimed again';
  raise notice 'PASS admin submission emails: voucher and fusion triggers, resubmission, private recipients, retry-safe claims';
end
$test$;

rollback;
