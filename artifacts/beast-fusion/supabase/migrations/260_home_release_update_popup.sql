begin;

create table if not exists public.bf_announcement_home_update_state (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_update_number integer not null default 0 check (last_update_number >= 0),
  updated_at timestamptz not null default now()
);
alter table public.bf_announcement_home_update_state enable row level security;
revoke all on table public.bf_announcement_home_update_state from public, anon, authenticated;

create or replace function public.bf_announcement_claim_home_update()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $claim$
declare
  uid uuid := auth.uid();
  latest record;
  claimed integer;
begin
  if uid is null then return null; end if;

  select a.update_number, a.title, a.body, a.created_at
  into latest
  from public.bf_announcements a
  where a.update_number is not null
  order by a.update_number desc
  limit 1;

  if latest.update_number is null then return null; end if;

  insert into public.bf_announcement_home_update_state(user_id, last_update_number, updated_at)
  values (uid, latest.update_number, clock_timestamp())
  on conflict (user_id) do update
    set last_update_number = excluded.last_update_number,
        updated_at = excluded.updated_at
    where public.bf_announcement_home_update_state.last_update_number < excluded.last_update_number
  returning last_update_number into claimed;

  if claimed is null then return null; end if;

  return jsonb_build_object(
    'update_number', latest.update_number,
    'title', latest.title,
    'body', latest.body,
    'created_at', latest.created_at
  );
end
$claim$;
revoke all on function public.bf_announcement_claim_home_update() from public, anon, authenticated;
grant execute on function public.bf_announcement_claim_home_update() to authenticated;

do $release$
declare
  highest_number integer;
  sequence_value bigint;
  sequence_called boolean;
begin
  if exists (
    select 1 from public.bf_announcements
    where update_number is not null and title = 'Connect Four difficulty modes'
  ) then
    return;
  end if;

  select max(update_number) into highest_number
  from public.bf_announcements
  where update_number is not null;
  select last_value, is_called into sequence_value, sequence_called
  from public.bf_announcement_update_number_seq;

  if highest_number is not null and highest_number > 0
    and (not sequence_called or sequence_value < highest_number) then
    perform setval('public.bf_announcement_update_number_seq', highest_number, true);
  end if;

  insert into public.bf_announcements
    (id, author_id, author_name, title, body, update_number)
  values
    (
      gen_random_uuid(),
      null,
      'Beast Fusion Team',
      'Connect Four difficulty modes',
      $body$Connect Four now offers Easy, Normal, and Hard solo bot modes. Choose a difficulty before starting. All three modes can be played offline; completed games sync their regular rewards and league credit after reconnecting.

Rewards match Checkers (XP / coins), shown as win / draw / loss:
Easy: 50/25, 25/12, 25/5.
Normal: 100/50, 50/25, 25/5.
Hard: 800/400, 400/200, 50/10.

New numbered updates now appear once on each player's Home screen. Editing an existing numbered update does not show it again.$body$,
      nextval('public.bf_announcement_update_number_seq')::integer
    );
end
$release$;

notify pgrst, 'reload schema';
commit;
