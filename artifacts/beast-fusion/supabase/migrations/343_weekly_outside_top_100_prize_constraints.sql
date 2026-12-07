begin;

alter table public.bf_minigame_weekly_prizes
  drop constraint if exists bf_minigame_weekly_prizes_check,
  drop constraint if exists bf_minigame_weekly_prizes_check1,
  drop constraint if exists bf_minigame_weekly_prizes_position_check,
  add constraint bf_minigame_weekly_prizes_reward_shape_check
    check (
      (
        position between 1 and 100
        and coins=case when position<=10 then 21000-(position*1000) else 10000 end
        and mythics=case when position<=10 then 3 else 1 end
      )
      or
      (
        position>100 and coins=5000 and mythics=0
      )
    );

commit;
