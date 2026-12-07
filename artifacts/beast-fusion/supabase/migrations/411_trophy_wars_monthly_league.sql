begin;

-- Trophy Wars joins the shared Eastern-month league. Existing matches are not
-- backfilled; only valid match results recorded after this migration count.
alter table public.bf_minigame_records
  drop constraint if exists bf_minigame_records_game_check;
alter table public.bf_minigame_records
  add constraint bf_minigame_records_game_check
  check (game in ('youknow', 'blackjack', 'chess', 'checkers', 'beastdoku', 'connect_four', 'trophy_wars'));

alter table public.bf_minigame_league_progress
  drop constraint if exists bf_minigame_league_progress_game_check;
alter table public.bf_minigame_league_progress
  add constraint bf_minigame_league_progress_game_check
  check (game in ('youknow', 'blackjack', 'chess', 'checkers', 'beastdoku', 'connect_four', 'trophy_wars'));

alter table public.bf_minigame_league_awards
  drop constraint if exists bf_minigame_league_awards_game_check;
alter table public.bf_minigame_league_awards
  add constraint bf_minigame_league_awards_game_check
  check (game in ('youknow', 'blackjack', 'chess', 'checkers', 'beastdoku', 'connect_four', 'trophy_wars'));

do $migration$
declare
  state_definition text;
  record_definition text;
  finish_definition text;
  coop_reward_definition text;
  old_game_list text := $old$array['youknow','blackjack','chess','checkers','beastdoku','connect_four']::text[]$old$;
  new_game_list text := $new$array['youknow','blackjack','chess','checkers','beastdoku','connect_four','trophy_wars']::text[]$new$;
  old_game_gate text := 'new.game not in(''youknow'',''blackjack'',''chess'',''checkers'',''beastdoku'',''connect_four'')';
  new_game_gate text := 'new.game not in(''youknow'',''blackjack'',''chess'',''checkers'',''beastdoku'',''connect_four'',''trophy_wars'')';
  old_game_label text := 'when ''connect_four'' then ''Connect Four'' else ''Beastdoku'' end';
  new_game_label text := 'when ''connect_four'' then ''Connect Four'' when ''trophy_wars'' then ''Trophy Wars'' else ''Beastdoku'' end';
  needle text;
  replacement text;
begin
  state_definition := pg_get_functiondef('public.bf_minigame_league_state()'::regprocedure);
  if position(new_game_list in state_definition) = 0 then
    if position(old_game_list in state_definition) = 0 then
      raise exception 'Could not find the current monthly league game list';
    end if;
    state_definition := replace(state_definition, old_game_list, new_game_list);
    execute state_definition;
  end if;

  record_definition := pg_get_functiondef('public.bf_minigame_league_record()'::regprocedure);
  if position(new_game_gate in record_definition) = 0 then
    if position(old_game_gate in record_definition) = 0 then
      raise exception 'Could not find the current monthly league record allowlist';
    end if;
    record_definition := replace(record_definition, old_game_gate, new_game_gate);
  end if;
  if position(new_game_label in record_definition) = 0 then
    if position(old_game_label in record_definition) = 0 then
      raise exception 'Could not find the current monthly league game labels';
    end if;
    record_definition := replace(record_definition, old_game_label, new_game_label);
  end if;
  execute record_definition;

  finish_definition := pg_get_functiondef('public.bf_trophy_wars_finish(uuid,jsonb,text,boolean)'::regprocedure);
  if position('insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)' in finish_definition) = 0 then
    needle := '  if not unearned_forfeit then' || chr(10) || '    insert into public.bf_trophy_wars_weekly_scores';
    if position(needle in finish_definition) = 0 then
      raise exception 'Could not find the solo Trophy Wars result insertion point';
    end if;
    replacement := '  if not unearned_forfeit then' || chr(10)
      || '    insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)' || chr(10)
      || '      values(uid,''trophy_wars'',''solo'',p_match_id,case when won then ''win'' else ''loss'' end,clock_timestamp())' || chr(10)
      || '      on conflict(user_id,game,match_id) do nothing;' || chr(10)
      || '    insert into public.bf_trophy_wars_weekly_scores';
    finish_definition := replace(finish_definition, needle, replacement);
    execute finish_definition;
  end if;

  coop_reward_definition := pg_get_functiondef('public.bf_trophy_wars_reward_coop_player(uuid,uuid,boolean,jsonb,boolean)'::regprocedure);
  if position('insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)' in coop_reward_definition) = 0 then
    needle := '  if not unearned_forfeit then' || chr(10) || '    insert into public.bf_trophy_wars_weekly_scores';
    if position(needle in coop_reward_definition) = 0 then
      raise exception 'Could not find the co-op Trophy Wars result insertion point';
    end if;
    replacement := '  if not unearned_forfeit then' || chr(10)
      || '    insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)' || chr(10)
      || '      values(p_user_id,''trophy_wars'',''coop'',p_match_id,case when p_won then ''win'' else ''loss'' end,clock_timestamp())' || chr(10)
      || '      on conflict(user_id,game,match_id) do nothing;' || chr(10)
      || '    insert into public.bf_trophy_wars_weekly_scores';
    coop_reward_definition := replace(coop_reward_definition, needle, replacement);
    execute coop_reward_definition;
  end if;
end
$migration$;

commit;
