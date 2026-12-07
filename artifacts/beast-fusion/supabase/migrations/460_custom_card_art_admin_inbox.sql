begin;

do $patch$
declare
  definition text;
  submit_anchor constant text := $old$
   is_public=coalesce((p_payload->>'is_public')::boolean,false),admin_note=null where id=voucher.id;
  result:='{}';
$old$;
  submit_replacement constant text := $new$
   is_public=coalesce((p_payload->>'is_public')::boolean,false),admin_note=null where id=voucher.id;
  with notice as (
    insert into public.bf_inbox_messages(
      sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload
    )
    values(
      uid,
      coalesce((select nullif(trim(username),'') from public.profiles where id=uid),'Player'),
      req,
      'player',
      null,
      'Custom-card art approval request',
      'Please review "'||trim(p_payload->>'name')||'" in Admin → Ranked prizes.',
      '[]'::jsonb,
      jsonb_build_object('kind','custom_card_artwork_review','voucher_id',voucher.id)
    )
    on conflict(sender_id,request_id) do nothing
    returning id
  )
  insert into public.bf_inbox_recipients(user_id,message_id)
  select admin.user_id,notice.id
  from public.bf_admin_users admin
  cross join notice
  on conflict(user_id,message_id) do nothing;
  result:='{}';
$new$;
begin
  if to_regclass('public.bf_inbox_messages') is null
     or to_regclass('public.bf_inbox_recipients') is null
     or to_regclass('public.bf_admin_users') is null then
    raise exception 'Admin Inbox tables are missing';
  end if;
  if to_regprocedure('public.bf_ranked_action(text,jsonb)') is null then
    raise exception 'Custom-card submission action is missing';
  end if;

  select pg_get_functiondef('public.bf_ranked_action(text,jsonb)'::regprocedure)
  into definition;
  if position(submit_anchor in definition)=0 then
    raise exception 'Custom-card submission changed; inspect bf_ranked_action before adding Inbox notices';
  end if;
  if position('custom_card_artwork_review' in definition)>0 then
    raise exception 'Custom-card Inbox notification is already installed';
  end if;
  if length(definition)-length(replace(definition,submit_anchor,''))<>length(submit_anchor) then
    raise exception 'Expected one custom-card submission anchor';
  end if;

  execute replace(definition,submit_anchor,submit_replacement);
end
$patch$;

notify pgrst,'reload schema';
commit;
