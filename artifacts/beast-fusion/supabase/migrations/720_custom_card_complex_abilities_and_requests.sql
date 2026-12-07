begin;
set local lock_timeout = '5s';

alter table public.bf_ranked_custom_requests
  add column if not exists complex_ability_id text,
  add column if not exists ability_change_used boolean not null default false;

-- The Complex Mode trigger normally derives Animal abilities from the catalog.
-- Its guarded migration context must preserve an explicitly chosen ability
-- when custom-card review or the creator's one-time change sets the value.
do $migration$
declare
  function_definition text;
  marker text := $marker$if new.category = 'Animal' then$marker$;
  replacement text := $replacement$if new.category = 'Animal' then
    if coalesce(current_setting('bf.custom_card_ability_write',true),'')='on' then
      return new;
    end if;$replacement$;
begin
  function_definition := pg_get_functiondef('public.bf_complex_card_ability_apply()'::regprocedure);
  if position('bf.custom_card_ability_write' in function_definition) > 0 then
    null;
  elsif position(marker in function_definition) = 0 then
    raise exception 'bf_complex_card_ability_apply changed; review custom ability support before applying';
  else
    function_definition := replace(function_definition, marker, replacement);
    execute function_definition;
  end if;
end
$migration$;

create table if not exists public.bf_complex_ability_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 60),
  description text not null check (length(btrim(description)) between 10 and 800),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'changes_requested', 'declined')),
  admin_note text,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null
);

create index if not exists bf_complex_ability_requests_pending_idx
  on public.bf_complex_ability_requests (created_at)
  where status = 'pending';

alter table public.bf_complex_ability_requests enable row level security;
revoke all on public.bf_complex_ability_requests from public, anon, authenticated;

-- Preserve the ranked action's idempotency and validation flow while adding a
-- required, implemented, non-Fakimal ability to custom-card submissions.
do $migration$
declare
  function_definition text;
  validation_marker text := $marker$if coalesce(nullif(p_payload->>'image_path',''),voucher.image_path) is null$marker$;
  validation_replacement text := $replacement$if nullif(p_payload->>'complex_ability_id','') is null
    or not exists(
      select 1 from public.bf_complex_ability_catalog ability
      where ability.id = nullif(p_payload->>'complex_ability_id','')
        and not ability.fakimal_only
    ) then raise exception 'Choose an implemented regular Complex Mode ability';end if;

  if coalesce(nullif(p_payload->>'image_path',''),voucher.image_path) is null$replacement$;
  update_marker text := $marker$update public.bf_ranked_custom_requests set status='pending',name=trim(p_payload->>'name'),description=trim(p_payload->>'description'),$marker$;
  update_replacement text := $replacement$update public.bf_ranked_custom_requests set status='pending',
    complex_ability_id=nullif(p_payload->>'complex_ability_id',''),
    name=trim(p_payload->>'name'),description=trim(p_payload->>'description'),$replacement$;
begin
  function_definition := pg_get_functiondef('public.bf_ranked_action(text,jsonb)'::regprocedure);
  if position($marker$complex_ability_id=nullif(p_payload->>'complex_ability_id','')$marker$ in function_definition) > 0 then
    null;
  else
    if position(validation_marker in function_definition) = 0
      or position(update_marker in function_definition) = 0 then
      raise exception 'bf_ranked_action custom-card submission changed; review the ability-selection patch before applying';
    end if;
    function_definition := replace(function_definition, validation_marker, validation_replacement);
    function_definition := replace(function_definition, update_marker, update_replacement);
    execute function_definition;
  end if;
end
$migration$;

create or replace function public.bf_apply_custom_card_complex_ability()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  previous_migration_setting text := coalesce(current_setting('bf.complex_ability_migration', true), '');
  previous_custom_ability_setting text := coalesce(current_setting('bf.custom_card_ability_write', true), '');
  affected_rows integer;
begin
  if old.status is distinct from 'approved'
    and new.status = 'approved'
    and new.complex_ability_id is not null then
    perform set_config('bf.complex_ability_migration', 'on', true);
    perform set_config('bf.custom_card_ability_write', 'on', true);
    update public.cards
    set complex_ability_id = new.complex_ability_id
    where id = new.card_id and owner_id = new.user_id;
    get diagnostics affected_rows = row_count;
    perform set_config('bf.custom_card_ability_write', previous_custom_ability_setting, true);
    perform set_config('bf.complex_ability_migration', previous_migration_setting, true);
    if affected_rows = 0 then raise exception 'Approved custom card is missing its owner card'; end if;
  end if;
  return new;
end
$function$;

revoke all on function public.bf_apply_custom_card_complex_ability() from public, anon, authenticated;
drop trigger if exists bf_custom_card_apply_complex_ability on public.bf_ranked_custom_requests;
create trigger bf_custom_card_apply_complex_ability
  after update of status on public.bf_ranked_custom_requests
  for each row
  when (old.status is distinct from new.status and new.status = 'approved')
  execute function public.bf_apply_custom_card_complex_ability();

create or replace function public.bf_custom_card_complex_ability_state(p_card_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  request_row public.bf_ranked_custom_requests;
begin
  if uid is null then raise exception 'Sign in to manage custom-card abilities'; end if;
  select request.* into request_row
  from public.bf_ranked_custom_requests request
  join public.cards card on card.id = request.card_id and card.owner_id = uid
  where card.id = p_card_id
    and request.user_id = uid
    and request.status = 'approved';
  if not found then
    return jsonb_build_object(
      'can_manage', false,
      'complex_ability_id', null,
      'change_used', false
    );
  end if;
  return jsonb_build_object(
    'can_manage', true,
    'complex_ability_id', request_row.complex_ability_id,
    'change_used', request_row.ability_change_used
  );
end
$function$;

create or replace function public.bf_set_custom_card_complex_ability(
  p_card_id uuid,
  p_complex_ability_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  card_row public.cards;
  request_row public.bf_ranked_custom_requests;
  previous_migration_setting text := coalesce(current_setting('bf.complex_ability_migration', true), '');
  previous_custom_ability_setting text := coalesce(current_setting('bf.custom_card_ability_write', true), '');
begin
  if uid is null then raise exception 'Sign in to manage custom-card abilities'; end if;
  if p_card_id is null or p_complex_ability_id is null then
    raise exception 'Choose a Complex Mode ability';
  end if;
  if not exists (
    select 1 from public.bf_complex_ability_catalog ability
    where ability.id = p_complex_ability_id and not ability.fakimal_only
  ) then
    raise exception 'Choose an implemented regular Complex Mode ability';
  end if;

  select * into card_row
  from public.cards card
  where card.id = p_card_id and card.owner_id = uid
  for update;
  if not found then raise exception 'This custom card is not in your collection'; end if;

  select request.* into request_row
  from public.bf_ranked_custom_requests request
  where request.card_id = card_row.id
    and request.user_id = uid
    and request.status = 'approved'
  for update;
  if not found then raise exception 'Only the creator of an approved custom card can change its ability'; end if;
  if request_row.ability_change_used then
    raise exception 'This custom card has already used its one ability change';
  end if;
  if card_row.complex_ability_id is not distinct from p_complex_ability_id then
    raise exception 'Choose a different ability';
  end if;

  perform set_config('bf.complex_ability_migration', 'on', true);
  perform set_config('bf.custom_card_ability_write', 'on', true);
  update public.cards
  set complex_ability_id = p_complex_ability_id
  where id = card_row.id and owner_id = uid;
  perform set_config('bf.custom_card_ability_write', previous_custom_ability_setting, true);
  perform set_config('bf.complex_ability_migration', previous_migration_setting, true);
  update public.bf_ranked_custom_requests
  set complex_ability_id = p_complex_ability_id,
      ability_change_used = true
  where id = request_row.id;

  return jsonb_build_object(
    'can_manage', true,
    'complex_ability_id', p_complex_ability_id,
    'change_used', true
  );
end
$function$;

create or replace function public.bf_my_complex_ability_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  result jsonb;
begin
  if uid is null then raise exception 'Sign in to view ability requests'; end if;
  select coalesce(jsonb_agg(to_jsonb(request) order by request.created_at desc), '[]'::jsonb)
  into result
  from public.bf_complex_ability_requests request
  where request.user_id = uid;
  return result;
end
$function$;

create or replace function public.bf_submit_complex_ability_request(
  p_name text,
  p_description text,
  p_request_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  request_row public.bf_complex_ability_requests;
  submitter_name text;
  notice_id uuid := gen_random_uuid();
begin
  if uid is null then raise exception 'Sign in to request an ability'; end if;
  if length(btrim(coalesce(p_name, ''))) not between 2 and 60
    or length(btrim(coalesce(p_description, ''))) not between 10 and 800 then
    raise exception 'Enter an ability name and a description between 10 and 800 characters';
  end if;

  if p_request_id is null then
    insert into public.bf_complex_ability_requests(user_id, name, description)
    values(uid, btrim(p_name), btrim(p_description))
    returning * into request_row;
  else
    update public.bf_complex_ability_requests
    set name = btrim(p_name),
        description = btrim(p_description),
        status = 'pending',
        admin_note = null,
        updated_at = clock_timestamp(),
        reviewed_at = null,
        reviewed_by = null
    where id = p_request_id
      and user_id = uid
      and status = 'changes_requested'
    returning * into request_row;
    if not found then raise exception 'Only a request needing changes can be resubmitted'; end if;
  end if;

  select coalesce(nullif(btrim(profile.username), ''), 'Player')
  into submitter_name
  from public.profiles profile where profile.id = uid;

  insert into public.bf_inbox_messages(
    sender_id, sender_name, request_id, audience, target_id, title, body, gifts, request_payload
  ) values (
    uid,
    coalesce(submitter_name, 'Player'),
    notice_id,
    'player',
    null,
    'Complex Mode ability request',
    format('%s submitted “%s” for review.', coalesce(submitter_name, 'A player'), request_row.name),
    '[]'::jsonb,
    jsonb_build_object('type', 'complex_ability_request', 'ability_request_id', request_row.id)
  )
  on conflict(sender_id, request_id) do nothing;

  insert into public.bf_inbox_recipients(user_id, message_id)
  select admin.user_id, message.id
  from public.bf_admin_users admin
  join public.bf_inbox_messages message
    on message.sender_id = uid and message.request_id = notice_id
  on conflict(user_id, message_id) do nothing;

  return to_jsonb(request_row);
end
$function$;

create or replace function public.bf_admin_complex_ability_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  result jsonb;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  select coalesce(jsonb_agg(
    to_jsonb(request) || jsonb_build_object(
      'username', coalesce(nullif(btrim(profile.username), ''), request.user_id::text)
    ) order by request.created_at
  ), '[]'::jsonb)
  into result
  from public.bf_complex_ability_requests request
  left join public.profiles profile on profile.id = request.user_id
  where request.status = 'pending';
  return result;
end
$function$;

create or replace function public.bf_review_complex_ability_request(
  p_id uuid,
  p_decision text,
  p_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if p_decision not in ('approved', 'changes_requested', 'declined') then
    raise exception 'Choose approve, request changes, or decline';
  end if;
  if p_decision <> 'approved' and length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'Add feedback for the player';
  end if;

  update public.bf_complex_ability_requests request
  set status = p_decision,
      admin_note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''),
      updated_at = clock_timestamp(),
      reviewed_at = clock_timestamp(),
      reviewed_by = auth.uid()
  where request.id = p_id and request.status = 'pending';
  if not found then raise exception 'Only pending ability requests can be reviewed'; end if;
end
$function$;

create or replace function public.bf_notify_complex_ability_request_result()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  inbox_message_id uuid;
  message_title text;
  message_body text;
begin
  if old.status is distinct from 'pending'
    or new.status not in ('approved', 'changes_requested', 'declined') then
    return new;
  end if;

  if new.status = 'approved' then
    message_title := 'Complex Mode ability approved';
    message_body := format(
      'Your ability design “%s” was approved for implementation. It will become selectable after its game mechanics are added.%s',
      new.name,
      case when nullif(btrim(new.admin_note), '') is null then ''
        else format(' Admin note: %s', btrim(new.admin_note)) end
    );
  elsif new.status = 'changes_requested' then
    message_title := 'Changes requested for your ability';
    message_body := format(
      'An admin requested changes to “%s”: %s You can revise and resubmit it in Collection → Custom-card vouchers.',
      new.name,
      coalesce(nullif(btrim(new.admin_note), ''), 'Please review the design.')
    );
  else
    message_title := 'Complex Mode ability request declined';
    message_body := format(
      'Your ability request “%s” was declined: %s',
      new.name,
      coalesce(nullif(btrim(new.admin_note), ''), 'No additional feedback was provided.')
    );
  end if;

  insert into public.bf_inbox_messages(
    sender_name, request_id, audience, target_id, title, body, gifts, request_payload
  ) values (
    'Beast Fusion',
    gen_random_uuid(),
    'player',
    new.user_id,
    message_title,
    message_body,
    '[]'::jsonb,
    jsonb_build_object(
      'type', 'complex_ability_request_review',
      'ability_request_id', new.id,
      'status', new.status
    )
  ) returning id into inbox_message_id;

  insert into public.bf_inbox_recipients(user_id, message_id)
  values(new.user_id, inbox_message_id)
  on conflict(user_id, message_id) do nothing;
  return new;
end
$function$;

revoke all on function public.bf_notify_complex_ability_request_result() from public, anon, authenticated;
drop trigger if exists bf_complex_ability_request_inbox_notice on public.bf_complex_ability_requests;
create trigger bf_complex_ability_request_inbox_notice
  after update of status on public.bf_complex_ability_requests
  for each row
  when (old.status is distinct from new.status)
  execute function public.bf_notify_complex_ability_request_result();

revoke all on function public.bf_custom_card_complex_ability_state(uuid) from public, anon;
grant execute on function public.bf_custom_card_complex_ability_state(uuid) to authenticated;
revoke all on function public.bf_set_custom_card_complex_ability(uuid, text) from public, anon;
grant execute on function public.bf_set_custom_card_complex_ability(uuid, text) to authenticated;
revoke all on function public.bf_my_complex_ability_requests() from public, anon;
grant execute on function public.bf_my_complex_ability_requests() to authenticated;
revoke all on function public.bf_submit_complex_ability_request(text, text, uuid) from public, anon;
grant execute on function public.bf_submit_complex_ability_request(text, text, uuid) to authenticated;
revoke all on function public.bf_admin_complex_ability_requests() from public, anon;
grant execute on function public.bf_admin_complex_ability_requests() to authenticated;
revoke all on function public.bf_review_complex_ability_request(uuid, text, text) from public, anon;
grant execute on function public.bf_review_complex_ability_request(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
