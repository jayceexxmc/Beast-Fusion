begin;

do $test$
declare
  v_player uuid := '47500000-0000-0000-0000-000000000001';
  v_other_player uuid := '47500000-0000-0000-0000-000000000002';
  v_admin uuid := '47500000-0000-0000-0000-000000000003';
  v_player_request uuid := '47500000-0000-0000-0000-000000000011';
  v_other_request uuid := '47500000-0000-0000-0000-000000000012';
  v_player_session uuid := '47500000-0000-0000-0000-000000000021';
  v_other_session uuid := '47500000-0000-0000-0000-000000000022';
  v_player_id uuid;
  v_other_id uuid;
  v_player_title text := 'Private Review Reflection 475';
  v_other_title text := 'Rejected Review Reflection 475';
  v_player_body text := 'This submitted snapshot remains private until an administrator approves it.';
  v_other_body text := 'This rejected snapshot must never enter the public devotional library.';
  v_issue jsonb;
  v_submit jsonb;
  v_repeated_submit jsonb;
  v_admin_state jsonb;
  v_review jsonb;
  v_repeat_review jsonb;
  v_public_list jsonb;
  v_loaded jsonb;
  v_blocked boolean;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (v_player,'generated-review-player@game.test','{"username":"GeneratedReviewPlayer"}'),
    (v_other_player,'generated-review-other@game.test','{"username":"GeneratedReviewOther"}'),
    (v_admin,'generated-review-admin@game.test','{"username":"GeneratedReviewAdmin"}')
  on conflict(id) do nothing;
  perform set_config('request.jwt.claim.sub',v_player::text,true);
  perform public.initialize_profile();
  perform set_config('request.jwt.claim.sub',v_other_player::text,true);
  perform public.initialize_profile();
  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  perform public.initialize_profile();
  insert into public.bf_admin_users(user_id) values(v_admin) on conflict do nothing;

  perform public.bf_ai_devotional_reserve(v_player,v_player_request);
  v_issue:=public.bf_ai_devotional_issue(v_player,v_player_session,v_player_request,v_player_title);
  v_player_id:=(v_issue->>'devotional_id')::uuid;
  perform public.bf_ai_devotional_reserve(v_other_player,v_other_request);
  v_issue:=public.bf_ai_devotional_issue(v_other_player,v_other_session,v_other_request,v_other_title);
  v_other_id:=(v_issue->>'devotional_id')::uuid;

  v_submit:=public.bf_ai_devotional_submit(v_player,v_player_id,v_player_title,v_player_body);
  assert v_submit->>'status'='pending' and not (v_submit->>'already_submitted')::boolean,
    'A player submission enters the private pending-review queue.';
  v_repeated_submit:=public.bf_ai_devotional_submit(v_player,v_player_id,v_player_title||' changed','changed body');
  assert v_repeated_submit->>'submission_id'=v_submit->>'submission_id'
    and v_repeated_submit->>'status'='pending'
    and (v_repeated_submit->>'already_submitted')::boolean,
    'Retries keep the original submitted snapshot and cannot replace its text.';
  assert not exists (
    select 1 from public.bf_devotionals d where d.title=v_player_title
  ), 'Submitting must not create a public-library devotional.';

  perform set_config('request.jwt.claim.sub',v_player::text,true);
  v_public_list:=public.bf_devotional_list(v_player_title,0,false);
  assert jsonb_array_length(v_public_list->'entries')=0,
    'The public devotional list must not expose an unapproved submission.';
  v_blocked:=false;
  begin
    perform public.bf_bible_devotional_load(v_player,gen_random_uuid(),v_player_id);
  exception when raise_exception then
    v_blocked:=sqlerrm='This devotional is no longer published';
  end;
  assert v_blocked,'Players cannot load a pending devotional as published Scripture-adjacent content.';
  v_blocked:=false;
  begin
    perform public.bf_admin_ai_devotional_submission_state(v_player);
  exception when raise_exception then
    v_blocked:=sqlerrm='Administrator access required';
  end;
  assert v_blocked,'Players cannot read the admin review queue.';

  v_blocked:=false;
  begin
    perform public.bf_ai_devotional_submit(v_player,v_other_id,v_other_title,v_other_body);
  exception when raise_exception then
    v_blocked:=sqlerrm='This generated devotional is no longer available to submit';
  end;
  assert v_blocked,'A player cannot submit another player’s generated devotional.';

  perform set_config('request.jwt.claim.sub',v_other_player::text,true);
  v_submit:=public.bf_ai_devotional_submit(v_other_player,v_other_id,v_other_title,v_other_body);
  assert v_submit->>'status'='pending';
  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  v_admin_state:=public.bf_admin_ai_devotional_submission_state(v_admin);
  assert jsonb_array_length(v_admin_state->'submissions')=2,
    'Administrators see both pending submissions in the review queue.';

  v_review:=public.bf_admin_ai_devotional_submission_review(v_admin,(v_submit->>'submission_id')::uuid,false);
  assert v_review->>'status'='rejected' and v_review->>'devotional_id' is null;
  assert not exists (
    select 1 from public.bf_devotionals d where d.title=v_other_title
  ), 'Rejecting a submission keeps it out of the published library.';
  v_repeat_review:=public.bf_admin_ai_devotional_submission_review(v_admin,(v_submit->>'submission_id')::uuid,true);
  assert v_repeat_review->>'status'='rejected' and (v_repeat_review->>'already_reviewed')::boolean,
    'A rejected submission cannot later be published by a retry with a different decision.';

  v_review:=public.bf_admin_ai_devotional_submission_review(v_admin,(v_repeated_submit->>'submission_id')::uuid,true);
  assert v_review->>'status'='approved' and not (v_review->>'already_reviewed')::boolean;
  assert exists (
    select 1 from public.bf_devotionals d
    where d.id=(v_review->>'devotional_id')::uuid
      and d.title=v_player_title and d.body=v_player_body
      and d.author='Generated' and d.published
  ), 'Approval publishes the exact submitted snapshot under the Generated author.';
  v_repeat_review:=public.bf_admin_ai_devotional_submission_review(v_admin,(v_repeated_submit->>'submission_id')::uuid,true);
  assert v_repeat_review->>'devotional_id'=v_review->>'devotional_id'
    and (v_repeat_review->>'already_reviewed')::boolean
    and (select count(*)=1 from public.bf_devotionals d where d.title=v_player_title),
    'Approval retries return the same published devotional without duplicates.';

  perform set_config('request.jwt.claim.sub',v_player::text,true);
  v_public_list:=public.bf_devotional_list(v_player_title,0,false);
  assert jsonb_array_length(v_public_list->'entries')=1
    and v_public_list->'entries'->0->>'title'=v_player_title;
  v_loaded:=public.bf_bible_devotional_load(v_player,gen_random_uuid(),(v_review->>'devotional_id')::uuid);
  assert v_loaded->>'author'='Generated' and v_loaded->>'body'=v_player_body;
  v_repeated_submit:=public.bf_ai_devotional_submit(v_player,v_player_id,v_player_title,v_player_body);
  assert v_repeated_submit->>'status'='approved'
    and (v_repeated_submit->>'already_submitted')::boolean,
    'Submission retries remain idempotent after approval.';

  assert not has_table_privilege('authenticated','public.bf_ai_devotional_submissions','SELECT')
    and not has_function_privilege('authenticated','public.bf_admin_ai_devotional_submission_state(uuid)','EXECUTE')
    and not has_function_privilege('authenticated','public.bf_admin_ai_devotional_submission_review(uuid,uuid,boolean)','EXECUTE')
    and not has_function_privilege('authenticated','public.bf_ai_devotional_submit(uuid,uuid,text,text)','EXECUTE'),
    'Submission storage and service-only review RPCs are not directly accessible to players.';
  assert jsonb_array_length(public.bf_admin_ai_devotional_submission_state(v_admin)->'submissions')=0,
    'Reviewed submissions leave the pending queue.';

  raise notice 'PASS: generated devotional submissions stay private until admin approval; rejection, account isolation, publication, and retries are covered.';
end
$test$;

rollback;
