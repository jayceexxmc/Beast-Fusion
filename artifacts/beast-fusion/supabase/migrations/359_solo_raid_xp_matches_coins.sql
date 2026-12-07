begin;

do $migration$
declare
  body text;
  old_text text;
  new_text text;
  occurrences integer;
begin
  body := pg_get_functiondef('public.bf_solo_raid_advance(uuid)'::regprocedure);
  old_text := '(d.enemy_count::integer*d.enemy_level*100),(d.enemy_count::integer*d.enemy_level*100))';
  new_text := '((d.max_hp*d.coin_percent)/100)::integer,((d.max_hp*d.coin_percent)/100)::integer)';
  occurrences := (length(body) - length(replace(body, old_text, ''))) / length(old_text);
  if occurrences <> 1 then
    raise exception 'Unexpected Solo Raid hourly XP reward expression: % matches', occurrences;
  end if;
  body := replace(body, old_text, new_text);
  execute body;

  body := pg_get_functiondef('public.bf_solo_raid_manual_tap(jsonb)'::regprocedure);
  old_text := '(den.enemy_count::integer*den.enemy_level*100),(den.enemy_count::integer*den.enemy_level*100))';
  new_text := '((den.max_hp*den.coin_percent)/100)::integer,((den.max_hp*den.coin_percent)/100)::integer)';
  occurrences := (length(body) - length(replace(body, old_text, ''))) / length(old_text);
  if occurrences <> 1 then
    raise exception 'Unexpected Solo Raid manual-tap XP reward expression: % matches', occurrences;
  end if;
  body := replace(body, old_text, new_text);
  execute body;
end
$migration$;

update public.bf_solo_raid_awards
set account_xp = coin_reward,
    pet_xp = coin_reward
where claimed_at is null
  and (account_xp <> coin_reward or pet_xp <> coin_reward);

notify pgrst, 'reload schema';
commit;
