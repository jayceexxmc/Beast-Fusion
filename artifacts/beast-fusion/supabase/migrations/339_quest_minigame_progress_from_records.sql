begin;

create or replace function public.bf_quest_progress(
  p_user uuid,
  p_kind text,
  p_dimension text,
  p_start timestamptz,
  p_end timestamptz
) returns bigint
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  amount bigint;
begin
  if p_kind='minigame_any' then
    if p_start is null and p_end is null then
      select coalesce(sum(e.amount),0) into amount
      from public.bf_quest_events e
      where e.user_id=p_user and e.event_kind='minigame_win'
        and (p_start is null or e.occurred_at>=p_start)
        and (p_end is null or e.occurred_at<p_end);
    else
      select count(*) into amount
      from public.bf_minigame_records r
      where r.user_id=p_user and r.outcome='win'
        and (p_start is null or r.completed_at>=p_start)
        and (p_end is null or r.completed_at<p_end);
    end if;
  elsif p_kind='minigame_game' then
    if p_start is null and p_end is null then
      select coalesce(sum(e.amount),0) into amount
      from public.bf_quest_events e
      where e.user_id=p_user and e.event_kind='minigame_win'
        and split_part(e.dimension,':',1)=p_dimension
        and (p_start is null or e.occurred_at>=p_start)
        and (p_end is null or e.occurred_at<p_end);
    else
      select count(*) into amount
      from public.bf_minigame_records r
      where r.user_id=p_user and r.game=p_dimension and r.outcome='win'
        and (p_start is null or r.completed_at>=p_start)
        and (p_end is null or r.completed_at<p_end);
    end if;
  elsif p_kind='minigame_mode' then
    if p_start is null and p_end is null then
      select coalesce(sum(e.amount),0) into amount
      from public.bf_quest_events e
      where e.user_id=p_user and e.event_kind='minigame_win'
        and e.dimension=p_dimension
        and (p_start is null or e.occurred_at>=p_start)
        and (p_end is null or e.occurred_at<p_end);
    else
      select count(*) into amount
      from public.bf_minigame_records r
      where r.user_id=p_user and r.outcome='win'
        and (r.game || ':' || r.mode)=p_dimension
        and (p_start is null or r.completed_at>=p_start)
        and (p_end is null or r.completed_at<p_end);
    end if;
  elsif p_kind='card_rarity_gain' then
    select coalesce(sum(e.amount),0) into amount
    from public.bf_quest_events e
    where e.user_id=p_user and e.event_kind='card_rarity_collected'
      and e.dimension=p_dimension
      and (p_start is null or e.occurred_at>=p_start)
      and (p_end is null or e.occurred_at<p_end);
  elsif p_kind='gladiator_correct' then
    select count(*) into amount
    from public.bf_gladiator_bets b
    where b.user_id=p_user and b.status='won'
      and (p_start is null or b.settled_at>=p_start)
      and (p_end is null or b.settled_at<p_end);
  elsif p_kind='gladiator_incorrect' then
    select count(*) into amount
    from public.bf_gladiator_bets b
    where b.user_id=p_user and b.status='lost'
      and (p_start is null or b.settled_at>=p_start)
      and (p_end is null or b.settled_at<p_end);
  elsif p_kind='animal_quiz_correct' then
    select count(*) into amount
    from public.bf_animal_quiz_questions q
    join public.bf_animal_quiz_runs r on r.id=q.run_id
    where r.user_id=p_user and q.is_correct is true and q.answered_at is not null
      and (p_start is null or q.answered_at>=p_start)
      and (p_end is null or q.answered_at<p_end);
  elsif p_kind='bible_trivia_correct' then
    select count(*) into amount
    from public.bf_bible_trivia_answers a
    where a.user_id=p_user and a.is_correct is true
      and (p_start is null or a.answered_at>=p_start)
      and (p_end is null or a.answered_at<p_end);
  elsif p_kind='devotional_complete' then
    select count(*) into amount
    from public.bf_devotional_completions c
    where c.user_id=p_user
      and (p_start is null or c.completed_at>=p_start)
      and (p_end is null or c.completed_at<p_end);
  elsif p_kind='bible_reading_minutes' then
    select coalesce(floor(b.reading_total_seconds/60),0)::bigint into amount
    from public.bf_bible_progress b
    where b.user_id=p_user;
  else
    select coalesce(sum(e.amount),0) into amount
    from public.bf_quest_events e
    where e.user_id=p_user
      and e.event_kind=case p_kind
        when 'coin_gain' then 'coins_gained'
        when 'card_gain' then 'cards_collected'
        when 'crate_purchase' then 'crates_purchased'
        when 'crate_open' then 'crates_opened'
        when 'fusion' then 'fusions_created'
        when 'quiz_streak' then 'animal_quiz_streak5'
        when 'bible_visit' then 'bible_visit'
        when 'spinner' then 'spinner_spin'
        when 'trophy_gain' then 'trophies_collected'
        else '' end
      and (p_start is null or e.occurred_at>=p_start)
      and (p_end is null or e.occurred_at<p_end);
  end if;
  return coalesce(amount,0);
end $$;

commit;
