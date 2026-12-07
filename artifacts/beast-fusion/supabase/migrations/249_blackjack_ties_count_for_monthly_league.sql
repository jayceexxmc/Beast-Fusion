begin;

-- Keep the match outcome as a draw (and keep its returned wager). Count only
-- Blackjack draws as wins for monthly league progression and milestones.
do $patch$
declare
  definition text;
  old text;
  new text;
begin
  definition := pg_get_functiondef('public.bf_minigame_league_record()'::regprocedure);
  old := $old$or new.outcome<>'win' then return new;end if;$old$;
  new := $new$or (new.outcome<>'win' and not (new.game='blackjack' and new.outcome='draw')) then return new;end if;$new$;
  if position(old in definition) = 0 then
    raise exception 'Unexpected minigame league outcome rule; refusing to change it';
  end if;
  execute replace(definition, old, new);
end
$patch$;

-- Replay this UTC month's already-recorded Blackjack pushes through the same
-- league trigger, in chronological order, so any newly reached milestones
-- use the normal exactly-once reward path.
create temp table blackjack_league_draw_backfill on commit drop as
select user_id,game,mode,match_id,outcome,completed_at
from public.bf_minigame_records
with no data;

create trigger bf_minigame_league_draw_backfill
after insert on blackjack_league_draw_backfill
for each row execute function public.bf_minigame_league_record();

do $backfill$
declare
  enabled_at timestamptz;
  month_start date;
  draw_row record;
begin
  select config.enabled_at into enabled_at
  from public.bf_minigame_league_config config
  where config.singleton;
  month_start := date_trunc('month',clock_timestamp() at time zone 'UTC')::date;

  if enabled_at is not null then
    for draw_row in
      select entry.user_id,entry.game,entry.mode,entry.match_id,
        entry.outcome,entry.completed_at
      from public.bf_minigame_records entry
      where entry.game='blackjack'
        and entry.outcome='draw'
        and entry.completed_at>=enabled_at
        and entry.completed_at>=month_start::timestamp at time zone 'UTC'
        and entry.completed_at<(month_start+interval '1 month') at time zone 'UTC'
      order by entry.completed_at,entry.match_id
    loop
      insert into blackjack_league_draw_backfill(
        user_id,game,mode,match_id,outcome,completed_at
      ) values (
        draw_row.user_id,draw_row.game,draw_row.mode,draw_row.match_id,
        draw_row.outcome,draw_row.completed_at
      );
    end loop;
  end if;
end
$backfill$;

notify pgrst, 'reload schema';
commit;
