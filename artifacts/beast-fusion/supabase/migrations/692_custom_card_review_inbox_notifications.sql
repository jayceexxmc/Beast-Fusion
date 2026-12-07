begin;

create or replace function public.bf_notify_ranked_custom_review_result()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_message_id uuid;
  card_name text:=coalesce(nullif(trim(new.name),''),'Your custom card');
  message_title text;
  message_body text;
begin
  if old.status is distinct from 'pending'
    or new.status not in ('approved','rejected') then
    return new;
  end if;

  if new.status='approved' then
    message_title:='Custom card approved';
    message_body:=format(
      'Your custom card “%s” was approved and added to your collection.%s',
      card_name,
      case when new.is_public then ' It is also available in shared card rewards.' else '' end
    );
  else
    message_title:='Custom card needs changes';
    message_body:=format(
      'Your proposal “%s” was not approved. Admin note: %s',
      card_name,
      coalesce(nullif(trim(new.admin_note),''),'Please review your proposal and make changes before resubmitting.')
    );
  end if;

  insert into public.bf_inbox_messages(
    sender_name,request_id,audience,target_id,title,body,gifts,request_payload
  ) values (
    'Beast Fusion',gen_random_uuid(),'player',new.user_id,message_title,message_body,'[]'::jsonb,
    jsonb_build_object('type','custom_card_review','request_id',new.id,'status',new.status)
  ) returning id into v_message_id;

  insert into public.bf_inbox_recipients(user_id,message_id)
  values(new.user_id,v_message_id)
  on conflict(user_id,message_id) do nothing;

  return new;
end
$$;

revoke all on function public.bf_notify_ranked_custom_review_result() from public,anon,authenticated;

drop trigger if exists bf_ranked_custom_review_inbox_notice on public.bf_ranked_custom_requests;
create trigger bf_ranked_custom_review_inbox_notice
  after update of status on public.bf_ranked_custom_requests
  for each row
  when (old.status is distinct from new.status)
  execute function public.bf_notify_ranked_custom_review_result();

commit;
