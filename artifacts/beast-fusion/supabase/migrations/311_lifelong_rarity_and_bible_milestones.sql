begin;

alter table public.bf_quest_events
  drop constraint if exists bf_quest_events_event_kind_check;
alter table public.bf_quest_events
  add constraint bf_quest_events_event_kind_check
  check (event_kind in (
    'minigame_win',
    'coins_gained',
    'cards_collected',
    'card_rarity_collected',
    'crates_purchased',
    'crates_opened',
    'fusions_created',
    'animal_quiz_streak5',
    'bible_visit',
    'spinner_spin',
    'trophies_collected'
  ));

create index if not exists bf_quest_events_user_rarity_time
  on public.bf_quest_events(user_id, dimension, occurred_at)
  where event_kind = 'card_rarity_collected';

-- Freeze card writes while seeding existing copies and installing the new
-- capture path so a concurrent acquisition cannot be counted twice or missed.
lock table public.cards in share row exclusive mode;

insert into public.bf_quest_events(user_id,event_key,event_kind,dimension,amount,occurred_at)
select
  c.owner_id,
  'card-rarity-baseline:'||c.id::text,
  'card_rarity_collected',
  lower(c.rarity),
  c.copies,
  c.created_at
from public.cards c
join public.profiles p on p.id=c.owner_id
where lower(c.rarity)=any(array['common','uncommon','rare','epic','legendary','mythical']::text[])
on conflict(user_id,event_key) do nothing;

create or replace function public.bf_quest_capture_card_changes()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  gained integer;
  rarity_value text;
begin
  if tg_op='INSERT' then
    gained:=new.copies;
  else
    gained:=greatest(new.copies-old.copies,0);
  end if;

  if gained>0 then
    perform public.bf_quest_record_event(
      new.owner_id,
      'card-copy:'||gen_random_uuid()::text,
      'cards_collected',
      new.category,
      gained,
      clock_timestamp()
    );

    rarity_value:=lower(coalesce(new.rarity,''));
    if rarity_value=any(array['common','uncommon','rare','epic','legendary','mythical']::text[]) then
      perform public.bf_quest_record_event(
        new.owner_id,
        'card-rarity-copy:'||gen_random_uuid()::text,
        'card_rarity_collected',
        rarity_value,
        gained,
        clock_timestamp()
      );
    end if;
  end if;
  if tg_op='INSERT' and new.category='Fusion'
    and jsonb_typeof(new.recipe->'parents')='array' then
    perform public.bf_quest_record_event(
      new.owner_id,
      'fusion-created:'||new.id::text,
      'fusions_created',
      'fusion_lab',
      1,
      clock_timestamp()
    );
  end if;
  return new;
end;
$$;

create or replace function public.bf_quest_progress(
  p_user uuid,
  p_kind text,
  p_dimension text,
  p_start timestamptz,
  p_end timestamptz
)
returns bigint
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
declare
  amount bigint;
begin
  if p_kind='minigame_game' then
    select coalesce(sum(e.amount),0) into amount
    from public.bf_quest_events e
    where e.user_id=p_user
      and e.event_kind='minigame_win'
      and split_part(e.dimension,':',1)=p_dimension
      and (p_start is null or e.occurred_at>=p_start)
      and (p_end is null or e.occurred_at<p_end);
  elsif p_kind='minigame_mode' then
    select coalesce(sum(e.amount),0) into amount
    from public.bf_quest_events e
    where e.user_id=p_user
      and e.event_kind='minigame_win'
      and e.dimension=p_dimension
      and (p_start is null or e.occurred_at>=p_start)
      and (p_end is null or e.occurred_at<p_end);
  elsif p_kind='card_rarity_gain' then
    select coalesce(sum(e.amount),0) into amount
    from public.bf_quest_events e
    where e.user_id=p_user
      and e.event_kind='card_rarity_collected'
      and e.dimension=p_dimension
      and (p_start is null or e.occurred_at>=p_start)
      and (p_end is null or e.occurred_at<p_end);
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
end;
$$;

create or replace function public.bf_quest_milestone_target(p_quest_id text,p_step integer)
returns integer
language plpgsql
immutable
set search_path=public,pg_temp
as $$
begin
  if p_step<0 then return null;end if;

  if p_quest_id='cards_collected' then
    return 50+(p_step*50);
  elsif p_quest_id='trophies_collected' then
    return case
      when p_step=0 then 10
      when p_step=1 then 25
      when p_step=2 then 50
      when p_step=3 then 100
      else 100+((p_step-3)*50)
    end;
  elsif p_quest_id='cards_rarity:common' then
    return 50+(p_step*50);
  elsif p_quest_id='cards_rarity:uncommon' then
    return case when p_step=0 then 25 when p_step=1 then 50 when p_step=2 then 100 else 100+((p_step-2)*50) end;
  elsif p_quest_id='cards_rarity:rare' then
    return case when p_step=0 then 10 when p_step=1 then 25 when p_step=2 then 50 when p_step=3 then 100 else 100+((p_step-3)*50) end;
  elsif p_quest_id='cards_rarity:epic' then
    return case when p_step=0 then 5 when p_step=1 then 10 when p_step=2 then 25 when p_step=3 then 50 else 50+((p_step-3)*25) end;
  elsif p_quest_id='cards_rarity:legendary' then
    return case when p_step=0 then 3 when p_step=1 then 5 when p_step=2 then 10 when p_step=3 then 20 else 20+((p_step-3)*10) end;
  elsif p_quest_id='cards_rarity:mythical' then
    return case when p_step=0 then 1 when p_step=1 then 3 when p_step=2 then 5 when p_step=3 then 10 else 10+((p_step-3)*5) end;
  elsif p_quest_id='devotionals_completed' then
    return case
      when p_step=0 then 1
      when p_step=1 then 5
      when p_step=2 then 10
      when p_step=3 then 25
      else 25+((p_step-3)*25)
    end;
  elsif p_quest_id='bible_reading_minutes' then
    return case
      when p_step=0 then 10
      when p_step=1 then 30
      when p_step=2 then 60
      else 60+((p_step-2)*60)
    end;
  elsif p_quest_id like 'wins:%' then
    return case
      when p_step=0 then 10
      when p_step=1 then 20
      when p_step=2 then 40
      else 40+((p_step-2)*20)
    end;
  end if;

  return null;
end;
$$;

create or replace function public.bf_quest_extended_lifelong_state(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
declare
  result jsonb;
begin
  with rarity_goals as (
    select
      'cards_rarity:'||r.rarity as id,
      'Collect '||initcap(r.rarity)||' cards' as title,
      'Collect copies of '||initcap(r.rarity)||' cards. This milestone continues as your collection grows.' as description,
      public.bf_quest_progress(p_user,'card_rarity_gain',r.rarity,null,null) as progress,
      public.bf_quest_milestone_target(
        'cards_rarity:'||r.rarity,
        coalesce((
          select count(*)::integer
          from public.bf_quest_claims c
          where c.user_id=p_user
            and c.period='lifetime'
            and c.quest_id='cards_rarity:'||r.rarity
        ),0)
      ) as target,
      1000 as reward_coins,
      1000 as reward_xp,
      1 as reward_random_crates,
      1 as reward_fusion_cells
    from unnest(array['common','uncommon','rare','epic','legendary','mythical']::text[]) as r(rarity)
  ), reading_goals as (
    select
      'devotionals_completed'::text as id,
      'Read devotionals'::text as title,
      'Complete published or generated devotionals you have not completed before.'::text as description,
      public.bf_quest_progress(p_user,'devotional_complete',null,null,null) as progress,
      public.bf_quest_milestone_target(
        'devotionals_completed',
        coalesce((
          select count(*)::integer
          from public.bf_quest_claims c
          where c.user_id=p_user and c.period='lifetime' and c.quest_id='devotionals_completed'
        ),0)
      ) as target,
      1000 as reward_coins,
      1000 as reward_xp,
      1 as reward_random_crates,
      1 as reward_fusion_cells
    union all
    select
      'bible_reading_minutes',
      'Bible reading time',
      'Spend eligible reading time in the Bible Hub. Each point is one full minute.',
      public.bf_quest_progress(p_user,'bible_reading_minutes',null,null,null),
      public.bf_quest_milestone_target(
        'bible_reading_minutes',
        coalesce((
          select count(*)::integer
          from public.bf_quest_claims c
          where c.user_id=p_user and c.period='lifetime' and c.quest_id='bible_reading_minutes'
        ),0)
      ),
      1000,
      1000,
      1,
      1
  ), goals as (
    select * from rarity_goals
    union all
    select * from reading_goals
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id',g.id,
        'period','lifetime',
        'title',g.title,
        'description',g.description,
        'progress',g.progress,
        'target',g.target,
        'completed',g.progress>=g.target,
        'claimed',false,
        'rewards',jsonb_build_object(
          'coins',g.reward_coins,
          'accountXp',g.reward_xp,
          'randomCrates',g.reward_random_crates,
          'fusionCells',g.reward_fusion_cells
        )
      )
      order by g.id
    ),
    '[]'::jsonb
  )
  into result
  from goals g;

  return result;
end;
$$;

revoke all on function public.bf_quest_extended_lifelong_state(uuid) from public,anon,authenticated;

do $patch_state$
declare
  definition text;
  updated_definition text;
  old_return text:='coalesce(regular,''[]''::jsonb)||coalesce(lifelong,''[]''::jsonb)';
  new_return text:='coalesce(regular,''[]''::jsonb)||coalesce(lifelong,''[]''::jsonb)||public.bf_quest_extended_lifelong_state(uid)';
begin
  definition:=pg_get_functiondef('public.bf_quest_state()'::regprocedure);
  if position('bf_quest_extended_lifelong_state(uid)' in definition)>0 then
    raise exception 'Extended lifelong quest state is already installed';
  end if;
  updated_definition:=replace(definition,old_return,new_return);
  if updated_definition=definition then
    raise exception 'Could not locate the lifelong quest state return value';
  end if;
  execute updated_definition;
end
$patch_state$;

do $patch_claim$
declare
  definition text;
  updated_definition text;
  old_allowlist text:='if p_quest_id not in (''cards_collected'',''trophies_collected'') and left(p_quest_id,5)<>''wins:'' then';
  new_allowlist text:='if p_quest_id not in (''cards_collected'',''trophies_collected'',''devotionals_completed'',''bible_reading_minutes'') and left(p_quest_id,5)<>''wins:'' and left(p_quest_id,13)<>''cards_rarity:'' then';
  old_progress text:=$old$
    if p_quest_id='cards_collected' then
      progress_value:=public.bf_quest_progress(uid,'card_gain',null,null,null);
    elsif p_quest_id='trophies_collected' then
      progress_value:=public.bf_quest_progress(uid,'trophy_gain',null,null,null);
    else
      progress_value:=public.bf_quest_progress(uid,'minigame_mode',dimension_value,null,null);
    end if;
  $old$;
  new_progress text:=$new$
    if p_quest_id='cards_collected' then
      progress_value:=public.bf_quest_progress(uid,'card_gain',null,null,null);
    elsif p_quest_id='trophies_collected' then
      progress_value:=public.bf_quest_progress(uid,'trophy_gain',null,null,null);
    elsif left(p_quest_id,13)='cards_rarity:' then
      progress_value:=public.bf_quest_progress(uid,'card_rarity_gain',split_part(p_quest_id,':',2),null,null);
    elsif p_quest_id='devotionals_completed' then
      progress_value:=public.bf_quest_progress(uid,'devotional_complete',null,null,null);
    elsif p_quest_id='bible_reading_minutes' then
      progress_value:=public.bf_quest_progress(uid,'bible_reading_minutes',null,null,null);
    else
      progress_value:=public.bf_quest_progress(uid,'minigame_mode',dimension_value,null,null);
    end if;
  $new$;
begin
  definition:=pg_get_functiondef('public.bf_quest_claim(text,text)'::regprocedure);
  if position('variant_reward' in definition)=0 then
    raise exception 'Expected the existing lifelong variant reward logic before extending quest claims';
  end if;

  updated_definition:=replace(definition,old_allowlist,new_allowlist);
  if updated_definition=definition then
    raise exception 'Could not locate the lifelong quest claim allowlist';
  end if;
  definition:=updated_definition;

  updated_definition:=replace(definition,old_progress,new_progress);
  if updated_definition=definition then
    raise exception 'Could not locate the lifelong quest claim progress selection';
  end if;
  execute updated_definition;
end
$patch_claim$;

notify pgrst,'reload schema';
commit;
