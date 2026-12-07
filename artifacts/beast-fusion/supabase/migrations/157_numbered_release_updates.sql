-- Numbered release updates are a separate track from ordinary announcements.
begin;

alter table public.bf_announcements
  add column if not exists update_number integer;

do $constraint$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.bf_announcements'::regclass
      and conname = 'bf_announcements_update_number_positive'
  ) then
    alter table public.bf_announcements
      add constraint bf_announcements_update_number_positive
      check (update_number is null or update_number > 0);
  end if;
end
$constraint$;

create unique index if not exists bf_announcements_update_number_unique
  on public.bf_announcements(update_number)
  where update_number is not null;

create sequence if not exists public.bf_announcement_update_number_seq start with 1;
revoke all on sequence public.bf_announcement_update_number_seq from public, anon, authenticated;

do $sequence_grant$
declare
  function_owner name;
begin
  select r.rolname into function_owner
  from pg_proc p
  join pg_roles r on r.oid = p.proowner
  where p.oid = 'public.bf_announcement_save(jsonb)'::regprocedure;
  if function_owner is null then
    raise exception 'Announcement save function owner is missing';
  end if;
  execute format('grant usage, select on sequence public.bf_announcement_update_number_seq to %I', function_owner);
end
$sequence_grant$;

do $migration$
declare
  definition text;
  anchor text;
  replacement text;
begin
  definition := pg_get_functiondef('public.bf_announcement_json(uuid)'::regprocedure);
  anchor := '''author_name'',coalesce(p.username,a.author_name),''created_at'',a.created_at,''updated_at'',a.updated_at,''version'',a.version,';
  replacement := '''author_name'',coalesce(p.username,a.author_name),''created_at'',a.created_at,''updated_at'',a.updated_at,''version'',a.version,''update_number'',a.update_number,';
  if position(anchor in definition) = 0
    or length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'Announcement JSON changed; inspect bf_announcement_json before applying';
  end if;
  execute replace(definition, anchor, replacement);

  definition := pg_get_functiondef('public.bf_announcement_save(jsonb)'::regprocedure);
  anchor := 'raise exception ''Enter announcement text'';end if;';
  replacement := anchor || chr(10) ||
    '  if p_payload ? ''is_release_update'' and jsonb_typeof(p_payload->''is_release_update'')<>''boolean'' then raise exception ''Choose whether this post is a numbered site update'';end if;';
  if position(anchor in definition) = 0
    or length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'Announcement save validation changed; inspect bf_announcement_save before applying';
  end if;
  definition := replace(definition, anchor, replacement);

  anchor := 'insert into public.bf_announcements(id,author_id,author_name,title,body,image_path)';
  replacement := 'insert into public.bf_announcements(id,author_id,author_name,title,body,image_path,update_number)';
  if position(anchor in definition) = 0
    or length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'Announcement creation changed; inspect bf_announcement_save before applying';
  end if;
  definition := replace(definition, anchor, replacement);

  anchor := 'values(pid,uid,(select username from public.profiles where id=uid),v_title,v_body,image);';
  replacement := 'values(pid,uid,(select username from public.profiles where id=uid),v_title,v_body,image,' ||
    'case when coalesce((p_payload->>''is_release_update'')::boolean,false) then nextval(''public.bf_announcement_update_number_seq'')::integer else null end);';
  if position(anchor in definition) = 0
    or length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'Announcement creation values changed; inspect bf_announcement_save before applying';
  end if;
  execute replace(definition, anchor, replacement);

  definition := pg_get_functiondef('public.bf_announcement_delete(uuid,integer)'::regprocedure);
  anchor := 'declare actual integer;';
  replacement := 'declare actual integer;numbered integer;';
  if position(anchor in definition) = 0
    or length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'Announcement deletion declaration changed; inspect bf_announcement_delete before applying';
  end if;
  definition := replace(definition, anchor, replacement);

  anchor := 'select version into actual from public.bf_announcements where id=p_id for update;';
  replacement := 'select version,update_number into actual,numbered from public.bf_announcements where id=p_id for update;';
  if position(anchor in definition) = 0
    or length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'Announcement deletion lookup changed; inspect bf_announcement_delete before applying';
  end if;
  definition := replace(definition, anchor, replacement);

  anchor := 'if actual is null then return jsonb_build_object(''ok'',true);end if;';
  replacement := anchor || chr(10) ||
    '  if numbered is not null then raise exception ''Numbered site updates stay in the public history; edit the post instead of deleting it'';end if;';
  if position(anchor in definition) = 0
    or length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'Announcement deletion guard changed; inspect bf_announcement_delete before applying';
  end if;
  execute replace(definition, anchor, replacement);

  if not exists (select 1 from public.bf_announcements where update_number is not null) then
    insert into public.bf_announcements
      (id, author_id, author_name, title, body, update_number)
    values
      (gen_random_uuid(), null, 'Beast Fusion Team', 'Raid system updates',
       'Room Raids now increase coin rewards by 0.5× for each additional player. Each player can participate in a given raid boss only once, across rooms. Raid variant prizes can use animated GIF artwork; boss portraits and room backgrounds remain still images.',
       nextval('public.bf_announcement_update_number_seq')::integer);
  end if;
end
$migration$;

create or replace function public.bf_announcement_latest_update()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $latest$
  select jsonb_build_object('update_number', a.update_number, 'title', a.title)
  from public.bf_announcements a
  where a.update_number is not null
  order by a.update_number desc
  limit 1
$latest$;
revoke all on function public.bf_announcement_latest_update() from public, anon, authenticated;
grant execute on function public.bf_announcement_latest_update() to authenticated;

notify pgrst, 'reload schema';
commit;
