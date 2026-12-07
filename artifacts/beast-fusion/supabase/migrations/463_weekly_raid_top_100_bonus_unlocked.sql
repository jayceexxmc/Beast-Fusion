begin;

do $patch$
declare
  body text;
  old_text text;
  new_text text;
begin
  body := pg_get_functiondef('public.bf_raid_advance()'::regprocedure);

  old_text := 'v_weekly_rewards_active:=registered_players>=100;';
  new_text := 'v_weekly_rewards_active:=true;';
  if position(old_text in body) > 0 then
    body := replace(body, old_text, new_text);
  elsif position(new_text in body) = 0 then
    raise exception 'Weekly raid settlement activation rule changed';
  end if;

  old_text := 'bonus:=case when v_weekly_rewards_active and entry.place<=100 then 5000 else 0 end;';
  new_text := 'bonus:=case when entry.place<=100 then 5000 else 0 end;';
  if position(old_text in body) > 0 then
    body := replace(body, old_text, new_text);
  elsif position(new_text in body) = 0 then
    raise exception 'Weekly raid top-100 bonus rule changed';
  end if;

  old_text := $old$case when v_weekly_rewards_active then '.' else ' (locked because fewer than 100 players were registered).' end||$old$;
  new_text := $new$'.'||$new$;
  if position(old_text in body) > 0 then
    body := replace(body, old_text, new_text);
  elsif position('locked because fewer than 100 players were registered.' in body) > 0 then
    raise exception 'Weekly raid reward message changed';
  end if;

  execute body;

  body := pg_get_functiondef('public.bf_raid_state(uuid,integer)'::regprocedure);
  old_text := 'weekly_rewards_active:=registered_players>=100;';
  new_text := 'weekly_rewards_active:=true;';
  if position(old_text in body) > 0 then
    body := replace(body, old_text, new_text);
  elsif position(new_text in body) = 0 then
    raise exception 'Weekly raid state activation rule changed';
  end if;
  execute body;
end;
$patch$;

notify pgrst, 'reload schema';
commit;
