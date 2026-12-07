begin;

alter table public.bf_mini_rooms
  add column if not exists youknow_match_timer_enabled boolean not null default true;

do $$
declare
  definition text;
  anchor text := '  return rid;';
  replacement text := $replacement$
  if p_action = 'start' then
    if p_payload ? 'youknow_match_timer_enabled'
      and jsonb_typeof(p_payload->'youknow_match_timer_enabled') is distinct from 'boolean' then
      raise exception 'Choose whether the four-minute match timer is on';
    end if;

    update public.bf_mini_rooms r
    set youknow_match_timer_enabled = case
      when r.game = 'youknow'
        and (select count(*) from public.bf_mini_seats s
          where s.room_id = rid and s.user_id is not null and not s.is_bot) = 1
      then coalesce((p_payload->>'youknow_match_timer_enabled')::boolean, true)
      else true
    end
    where r.id = rid and r.status = 'preparing';
  end if;
  return rid;
$replacement$;
begin
  definition := pg_get_functiondef('public.bf_mini_lobby(text,jsonb)'::regprocedure);
  if position('youknow_match_timer_enabled' in definition) = 0 then
    if position(anchor in definition) = 0 then
      raise exception 'Unexpected live minigame lobby wrapper; timer option was not installed';
    end if;
    definition := replace(definition, anchor, replacement);
    execute definition;
  end if;
end $$;

commit;
