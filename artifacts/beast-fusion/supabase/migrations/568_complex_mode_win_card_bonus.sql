begin;
set local lock_timeout = '5s';

alter table public.bf_completion_card_drops
  drop constraint if exists bf_completion_card_drops_source_check;
alter table public.bf_completion_card_drops
  add constraint bf_completion_card_drops_source_check
  check (source in ('solo', 'online', 'youknow', 'blackjack', 'chess', 'beastdoku', 'raid', 'checkers', 'complex'));

create or replace function public.bf_complex_match_completion_card_drop()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.outcome = 'win' then
    perform public.bf_record_completion_drop(new.user_id, 'complex', new.match_id);
  end if;
  return new;
end;
$$;

revoke all on function public.bf_complex_match_completion_card_drop() from public, anon, authenticated;
drop trigger if exists bf_complex_match_win_completion_card_drop on public.bf_complex_match_rewards;
create trigger bf_complex_match_win_completion_card_drop
after insert on public.bf_complex_match_rewards
for each row
when (new.outcome = 'win')
execute function public.bf_complex_match_completion_card_drop();

do $rename_previous_odds$
begin
  if to_regprocedure('public.bf_reward_odds_pre_complex()') is null then
    alter function public.bf_reward_odds() rename to bf_reward_odds_pre_complex;
  end if;
end
$rename_previous_odds$;

create or replace function public.bf_reward_odds()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  result jsonb;
begin
  result := public.bf_reward_odds_pre_complex();
  result := jsonb_set(
    result,
    '{completion_card,note}',
    to_jsonb(coalesce(result #>> '{completion_card,note}', '')
      || ' Complex Mode wins also have a separate 5% card roll; losses, draws and forfeits do not qualify.'),
    true
  );
  return result;
end;
$$;
revoke all on function public.bf_reward_odds() from public, anon;
grant execute on function public.bf_reward_odds() to authenticated;

notify pgrst, 'reload schema';
commit;
