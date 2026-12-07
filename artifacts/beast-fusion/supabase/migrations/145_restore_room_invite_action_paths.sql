begin;

-- Migration 143 replaced the Inbox destination check but omitted the two room
-- invite paths added in migration 142. Restore those exact, app-owned routes.
alter table public.bf_inbox_messages
  drop constraint if exists bf_inbox_messages_action_path_check;

alter table public.bf_inbox_messages
  add constraint bf_inbox_messages_action_path_check check (
    action_path is null
    or action_path in (
      '/collection',
      '/care',
      '/minigames/care',
      '/friends',
      '/ranked#custom-card'
    )
    or action_path ~ '^/admin[?]review=[0-9a-f-]{36}$'
    or action_path ~ '^/raid[?]event=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]room=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]code=[A-F0-9]{16}$'
    or action_path ~ '^/minigames/join[?]token=[a-f0-9]{64}$'
  );

notify pgrst, 'reload schema';
commit;
