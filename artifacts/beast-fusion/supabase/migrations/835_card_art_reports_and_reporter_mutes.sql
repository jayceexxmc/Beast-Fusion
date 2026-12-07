begin;

create table public.bf_card_art_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references auth.users(id) on delete set null,
  request_id uuid not null,
  card_key text not null check (length(card_key) between 1 and 300),
  card_id text not null check (length(card_id) between 1 and 160),
  card_name text not null check (length(card_name) between 1 and 120),
  card_category text,
  card_rarity text,
  card_element text,
  card_power integer,
  art_path text,
  reason text not null default '' check (length(reason) <= 500),
  status text not null default 'pending' check (status in ('pending', 'resolved', 'dismissed')),
  created_at timestamptz not null default clock_timestamp(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  unique (reporter_id, request_id)
);

create index bf_card_art_reports_queue_idx
  on public.bf_card_art_reports(status, created_at desc);
create index bf_card_art_reports_reporter_idx
  on public.bf_card_art_reports(reporter_id, created_at desc);

create table public.bf_card_art_report_mutes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  muted_by uuid not null references auth.users(id) on delete restrict,
  reason text not null check (length(reason) between 1 and 240),
  created_at timestamptz not null default clock_timestamp()
);

alter table public.bf_card_art_reports enable row level security;
alter table public.bf_card_art_report_mutes enable row level security;
revoke all on public.bf_card_art_reports, public.bf_card_art_report_mutes from public, anon, authenticated;

alter table public.bf_inbox_messages
  drop constraint if exists bf_inbox_messages_action_path_check;
alter table public.bf_inbox_messages
  add constraint bf_inbox_messages_action_path_check check (
    action_path is null
    or action_path in ('/collection', '/care', '/minigames/care', '/friends', '/ranked#custom-card', '/fusion')
    or action_path ~ '^/admin[?]review=[0-9a-f-]{36}$'
    or action_path ~ '^/admin[?]art-report=[0-9a-f-]{36}$'
    or action_path ~ '^/raid[?]event=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]room=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]code=[A-F0-9]{16}$'
    or action_path ~ '^/minigames/join[?]token=[a-f0-9]{64}$'
    or action_path ~ '^/minigames/gladiator-pit[?]bet=[0-9a-f-]{36}$'
    or action_path ~ '^/online/join[?]token=[a-f0-9]{64}$'
    or action_path ~ '^/minigames/trophy-wars[?]invite=[0-9a-f-]{36}$'
  );

create or replace function public.bf_card_art_report_create(
  p_request_id uuid,
  p_card jsonb,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_user_id uuid := auth.uid();
  v_existing public.bf_card_art_reports;
  v_report public.bf_card_art_reports;
  v_card_key text;
  v_card_id text;
  v_card_name text;
  v_art_path text;
  v_reason text := left(btrim(coalesce(p_reason, '')), 500);
  v_username text;
  v_message_id uuid;
  v_admin_count integer;
begin
  if v_user_id is null then raise exception 'Sign in to report card artwork'; end if;
  if p_request_id is null or jsonb_typeof(p_card) is distinct from 'object' then
    raise exception 'Card report details are invalid';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('card-art-report:' || v_user_id::text, 0));

  select * into v_existing
  from public.bf_card_art_reports r
  where r.reporter_id = v_user_id and r.request_id = p_request_id;
  if found then
    return jsonb_build_object('id', v_existing.id, 'already_applied', true);
  end if;

  if exists (
    select 1 from public.bf_card_art_report_mutes mute
    where mute.user_id = v_user_id
  ) then
    raise exception 'You can no longer submit art reports';
  end if;

  v_card_key := btrim(coalesce(p_card->>'card_key', ''));
  v_card_id := btrim(coalesce(p_card->>'id', ''));
  v_card_name := btrim(coalesce(p_card->>'name', ''));
  if length(v_card_key) not between 1 and 300
    or length(v_card_id) not between 1 and 160
    or length(v_card_name) not between 1 and 120
    or length(coalesce(p_card->>'category', '')) > 40
    or length(coalesce(p_card->>'rarity', '')) > 40
    or length(coalesce(p_card->>'element', '')) > 40
  then
    raise exception 'Card report details are invalid';
  end if;
  if p_card ? 'power' and p_card->>'power' is not null and p_card->>'power' !~ '^-?[0-9]{1,3}$' then
    raise exception 'Card Power is invalid';
  end if;

  if exists (
    select 1 from public.bf_card_art_reports r
    where r.reporter_id = v_user_id and r.card_key = v_card_key and r.status = 'pending'
  ) then
    raise exception 'You already reported this artwork; admins can review the existing report';
  end if;
  if (
    select count(*) from public.bf_card_art_reports r
    where r.reporter_id = v_user_id and r.created_at > clock_timestamp() - interval '24 hours'
  ) >= 5 then
    raise exception 'You have reached the daily art-report limit';
  end if;

  v_art_path := coalesce(
    nullif(btrim(p_card->>'shared_image_path'), ''),
    nullif(btrim(p_card->>'image_path'), '')
  );
  if v_art_path is not null and (
    length(v_art_path) > 500
    or v_art_path !~ '^(shared:)?[A-Za-z0-9_./ -]+$'
  ) then
    v_art_path := null;
  elsif v_art_path is not null and v_art_path not like 'shared:%' and nullif(p_card->>'shared_image_path', '') is not null then
    v_art_path := 'shared:' || v_art_path;
  end if;

  insert into public.bf_card_art_reports(
    reporter_id, request_id, card_key, card_id, card_name, card_category,
    card_rarity, card_element, card_power, art_path, reason
  ) values (
    v_user_id, p_request_id, v_card_key, v_card_id, v_card_name,
    nullif(btrim(p_card->>'category'), ''),
    nullif(btrim(p_card->>'rarity'), ''),
    nullif(btrim(p_card->>'element'), ''),
    case when p_card->>'power' ~ '^-?[0-9]{1,3}$' then (p_card->>'power')::integer else null end,
    v_art_path,
    v_reason
  ) returning * into v_report;

  select coalesce(nullif(btrim(profile.username), ''), 'A player')
  into v_username
  from public.profiles profile
  where profile.id = v_user_id;

  insert into public.bf_inbox_messages(
    sender_name, request_id, audience, title, body, gifts, request_payload, action_path
  ) values (
    'Report Art',
    v_report.id,
    'player',
    'Card artwork reported',
    format('%s reported art for “%s”.%s', coalesce(v_username, 'A player'), v_report.card_name,
      case when v_reason <> '' then format(E'\n\nPlayer note: %s', v_reason) else '' end),
    '[]'::jsonb,
    jsonb_build_object('kind', 'card_art_report', 'report_id', v_report.id),
    '/admin?art-report=' || v_report.id::text
  ) returning id into v_message_id;

  insert into public.bf_inbox_recipients(user_id, message_id)
  select admin.user_id, v_message_id
  from public.bf_admin_users admin
  on conflict (user_id, message_id) do nothing;
  get diagnostics v_admin_count = row_count;
  if v_admin_count = 0 then
    raise exception 'No admin Inbox is available right now; try again later';
  end if;

  return jsonb_build_object('id', v_report.id, 'already_applied', false);
end
$function$;

create or replace function public.bf_card_art_reports_admin(p_report_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
begin
  if not public.bf_is_admin() then raise exception 'Admin access required'; end if;

  return jsonb_build_object(
    'reports', (
      select coalesce(jsonb_agg(to_jsonb(row_data) order by row_data.status_rank, row_data.created_at desc), '[]'::jsonb)
      from (
        select
          report.id,
          report.card_key,
          report.card_id,
          report.card_name,
          report.card_category,
          report.card_rarity,
          report.card_element,
          report.card_power,
          report.art_path,
          report.reason,
          report.status,
          report.reporter_id,
          coalesce(nullif(btrim(profile.username), ''), 'Deleted player') as reporter_name,
          report.created_at,
          exists (
            select 1 from public.bf_card_art_report_mutes mute
            where mute.user_id = report.reporter_id
          ) as muted,
          case when report.status = 'pending' then 0 else 1 end as status_rank
        from public.bf_card_art_reports report
        left join public.profiles profile on profile.id = report.reporter_id
        where p_report_id is null or report.id = p_report_id
        order by case when report.status = 'pending' then 0 else 1 end, report.created_at desc
        limit case when p_report_id is null then 100 else 1 end
      ) row_data
    ),
    'muted_users', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', mute.user_id,
        'username', coalesce(nullif(btrim(profile.username), ''), 'Deleted player'),
        'reason', mute.reason,
        'created_at', mute.created_at
      ) order by mute.created_at desc), '[]'::jsonb)
      from public.bf_card_art_report_mutes mute
      left join public.profiles profile on profile.id = mute.user_id
    )
  );
end
$function$;

create or replace function public.bf_card_art_report_review(
  p_report_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_report public.bf_card_art_reports;
begin
  if not public.bf_is_admin() then raise exception 'Admin access required'; end if;
  if p_report_id is null or p_status is null or p_status not in ('resolved', 'dismissed') then
    raise exception 'Choose a valid report outcome';
  end if;

  select * into v_report
  from public.bf_card_art_reports report
  where report.id = p_report_id
  for update;
  if not found then raise exception 'Art report not found'; end if;
  if v_report.status = p_status then
    return jsonb_build_object('id', v_report.id, 'status', v_report.status, 'already_applied', true);
  end if;
  if v_report.status <> 'pending' then
    raise exception 'This report has already been reviewed';
  end if;

  update public.bf_card_art_reports
  set status = p_status, reviewed_at = clock_timestamp(), reviewed_by = auth.uid()
  where id = p_report_id
  returning * into v_report;
  return jsonb_build_object('id', v_report.id, 'status', v_report.status, 'already_applied', false);
end
$function$;

create or replace function public.bf_card_art_report_mute(
  p_user_id uuid,
  p_muted boolean,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_reason text := left(btrim(coalesce(p_reason, '')), 240);
begin
  if not public.bf_is_admin() then raise exception 'Admin access required'; end if;
  if p_user_id is null or not exists (select 1 from auth.users account where account.id = p_user_id) then
    raise exception 'Player account not found';
  end if;

  if coalesce(p_muted, false) then
    if v_reason = '' then v_reason := 'Abusive or repeated art reports'; end if;
    insert into public.bf_card_art_report_mutes(user_id, muted_by, reason)
    values (p_user_id, auth.uid(), v_reason)
    on conflict (user_id) do update
      set muted_by = excluded.muted_by, reason = excluded.reason, created_at = clock_timestamp();
  else
    delete from public.bf_card_art_report_mutes mute
    where mute.user_id = p_user_id;
  end if;
  return jsonb_build_object('muted', coalesce(p_muted, false));
end
$function$;

revoke all on function public.bf_card_art_report_create(uuid, jsonb, text),
  public.bf_card_art_reports_admin(uuid),
  public.bf_card_art_report_review(uuid, text),
  public.bf_card_art_report_mute(uuid, boolean, text)
from public, anon, authenticated;
grant execute on function public.bf_card_art_report_create(uuid, jsonb, text),
  public.bf_card_art_reports_admin(uuid),
  public.bf_card_art_report_review(uuid, text),
  public.bf_card_art_report_mute(uuid, boolean, text)
to authenticated;

notify pgrst, 'reload schema';
commit;
