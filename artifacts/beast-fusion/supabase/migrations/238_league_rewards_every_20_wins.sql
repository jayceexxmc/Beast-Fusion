begin;

lock table public.bf_ranked_wins in share row exclusive mode;
lock table public.bf_ranked_inventory in share row exclusive mode;
lock table public.bf_minigame_league_progress in share row exclusive mode;

-- Keep legacy 30-win award rows intact while accepting the new 20-win cadence.
alter table public.bf_minigame_league_awards
  drop constraint if exists bf_minigame_league_awards_win_count_check;
alter table public.bf_minigame_league_awards
  add constraint bf_minigame_league_awards_win_count_check
  check (win_count >= 20 and (win_count % 20 = 0 or win_count % 30 = 0)) not valid;
alter table public.bf_minigame_league_awards
  validate constraint bf_minigame_league_awards_win_count_check;

do $$
declare
  definition text;
  old_reward text;
  new_reward text;
begin
  definition := pg_get_functiondef(
    'public.bf_ranked_state_before_temporary_effects()'::regprocedure
  );
  if strpos(definition, 'if wins/30>inv.milestones then') = 0
    or strpos(definition, 'wins/30-milestones') = 0
    or strpos(definition, 'milestones=wins/30') = 0
    or strpos(definition, '''progress'',mod(wins,30)') = 0
    or strpos(definition, '''next_reward_at'',(wins/30+1)*30') = 0
    or strpos(definition, '''wins_to_reward'',30-mod(wins,30)') = 0 then
    raise exception 'Unexpected Ranked reward definition; refusing to change crate cadence';
  end if;
  definition := replace(definition, 'if wins/30>inv.milestones then', 'if wins/20>inv.milestones then');
  definition := replace(definition, 'wins/30-milestones', 'wins/20-milestones');
  definition := replace(definition, 'milestones=wins/30', 'milestones=wins/20');
  definition := replace(definition, '''progress'',mod(wins,30)', '''progress'',mod(wins,20)');
  definition := replace(definition, '''next_reward_at'',(wins/30+1)*30', '''next_reward_at'',(wins/20+1)*20');
  definition := replace(definition, '''wins_to_reward'',30-mod(wins,30)', '''wins_to_reward'',20-mod(wins,20)');
  execute definition;

  definition := pg_get_functiondef(
    'public.bf_minigame_league_state()'::regprocedure
  );
  if strpos(definition, '''next_milestone'',((coalesce(p.wins,0)/30)+1)*30') = 0
    or strpos(definition, '''wins_to_next'',30-(coalesce(p.wins,0)%30)') = 0 then
    raise exception 'Unexpected minigame state definition; refusing to change milestone display';
  end if;
  definition := replace(
    definition,
    '''next_milestone'',((coalesce(p.wins,0)/30)+1)*30',
    '''next_milestone'',((coalesce(p.wins,0)/20)+1)*20'
  );
  definition := replace(
    definition,
    '''wins_to_next'',30-(coalesce(p.wins,0)%30)',
    '''wins_to_next'',20-(coalesce(p.wins,0)%20)'
  );
  old_reward := $old$'next_reward',case when coalesce(p.wins,0)<30 then 'Rare card + 1 Mythic Crate'
      when coalesce(p.wins,0)<60 then 'Epic card + 2 Mythic Crates'
      when coalesce(p.wins,0)<90 then 'Legendary card + 3 Mythic Crates'
      when coalesce(p.wins,0)<120 then 'Mythic card + 4 Mythic Crates'
      else 'Random variant + 1,000 coins + cosmetic' end,$old$;
  new_reward := $new$'next_reward',case when coalesce(p.wins,0)<20 then 'Rare card + 1 Mythic Crate'
      when coalesce(p.wins,0)<40 then 'Epic card + 2 Mythic Crates'
      when coalesce(p.wins,0)<60 then 'Legendary card + 3 Mythic Crates'
      when coalesce(p.wins,0)<80 then 'Mythic card + 4 Mythic Crates'
      else 'Random variant + 1,000 coins + cosmetic' end,$new$;
  if strpos(definition, old_reward) = 0 then
    raise exception 'Unexpected minigame reward ladder; refusing to change milestone rewards';
  end if;
  definition := replace(definition, old_reward, new_reward);
  execute definition;

  definition := pg_get_functiondef(
    'public.bf_minigame_league_record()'::regprocedure
  );
  if strpos(definition, 'if wins_value<30 or wins_value%30<>0 then return new;end if;') = 0
    or strpos(definition, 'when 30 then ''rare'' when 60 then ''epic''') = 0
    or strpos(definition, 'crate_count:=wins_value/30;') = 0 then
    raise exception 'Unexpected minigame reward function; refusing to change award cadence';
  end if;
  definition := replace(
    definition,
    'if wins_value<30 or wins_value%30<>0 then return new;end if;',
    'if wins_value<20 or wins_value%20<>0 then return new;end if;'
  );
  definition := replace(
    definition,
    'reward_value:=case wins_value when 30 then ''rare'' when 60 then ''epic''
  when 90 then ''legendary'' when 120 then ''mythical'' else ''variant'' end;',
    'reward_value:=case wins_value when 20 then ''rare'' when 40 then ''epic''
  when 60 then ''legendary'' when 80 then ''mythical'' else ''variant'' end;'
  );
  definition := replace(definition, 'crate_count:=wins_value/30;', 'crate_count:=wins_value/20;');
  execute definition;
end $$;

-- Bring permanent Ranked inventories up to the new lifetime cadence. The
-- milestone counter makes this safe to repeat and prevents a later state read
-- from paying the same backfill a second time.
insert into public.bf_ranked_inventory(user_id)
select distinct user_id from public.bf_ranked_wins
on conflict (user_id) do nothing;

with wins as (
  select user_id, count(*)::integer as total_wins
  from public.bf_ranked_wins
  group by user_id
)
update public.bf_ranked_inventory inventory
set mythic_plus = inventory.mythic_plus
      + greatest(0, wins.total_wins / 20 - inventory.milestones),
    milestones = greatest(inventory.milestones, wins.total_wins / 20)
from wins
where wins.user_id = inventory.user_id
  and wins.total_wins / 20 > inventory.milestones;

-- Backfill only unissued 20-win milestones in the current Eastern month.
-- Previously sent 30-win awards and closed months remain unchanged.
do $$
declare
  current_month date := date_trunc('month', now() at time zone 'America/New_York')::date;
  progress_row record;
  milestone integer;
  reward_value text;
  rank_name text;
  game_name text;
  crate_count integer;
  message_value uuid;
  gifts_value jsonb;
  cosmetic public.bf_cosmetic_catalog;
begin
  for progress_row in
    select p.user_id, p.game, p.month_start, p.wins
    from public.bf_minigame_league_progress p
    where p.month_start = current_month and p.wins >= 20
    order by p.user_id, p.game
  loop
    for milestone in
      select generate_series(20, (progress_row.wins / 20) * 20, 20)
    loop
      if exists (
        select 1 from public.bf_minigame_league_awards a
        where a.user_id = progress_row.user_id
          and a.game = progress_row.game
          and a.month_start = progress_row.month_start
          and a.win_count = milestone
      ) then
        continue;
      end if;

      reward_value := case milestone
        when 20 then 'rare'
        when 40 then 'epic'
        when 60 then 'legendary'
        when 80 then 'mythical'
        else 'variant'
      end;
      rank_name := case
        when milestone >= 80 then 'Eternal'
        when milestone >= 60 then 'Master'
        when milestone >= 40 then 'Pro'
        when milestone >= 20 then 'Novice'
        else 'Rookie'
      end;
      game_name := case progress_row.game
        when 'youknow' then 'YouKnow'
        when 'blackjack' then 'Blackjack'
        when 'chess' then 'Chess'
        when 'checkers' then 'Checkers'
        when 'connect_four' then 'Connect Four'
        else 'Beastdoku'
      end;
      message_value := md5(
        'minigame-monthly-league:' || progress_row.user_id || ':' ||
        progress_row.game || ':' || progress_row.month_start || ':' || milestone
      )::uuid;

      if milestone <= 80 then
        crate_count := milestone / 20;
        gifts_value := jsonb_build_array(
          jsonb_build_object(
            'kind', 'minigame_league_card', 'key', reward_value, 'quantity', 1,
            'name', 'Random ' || initcap(reward_value) || ' card'
          ),
          jsonb_build_object(
            'kind', 'crate', 'key', 'mythic', 'quantity', crate_count,
            'name', 'Mythic Crate'
          )
        );
      else
        select * into cosmetic from public.bf_cosmetic_catalog order by random() limit 1;
        gifts_value := jsonb_build_array(
          jsonb_build_object('kind', 'minigame_league_variant', 'key', 'random',
            'quantity', 1, 'name', 'Random variant'),
          jsonb_build_object('kind', 'coins', 'quantity', 1000, 'name', 'Coins'),
          jsonb_build_object('kind', 'cosmetic', 'key', cosmetic.key,
            'quantity', 1, 'name', cosmetic.name, 'template', to_jsonb(cosmetic))
        );
      end if;

      insert into public.bf_inbox_messages(
        id, sender_name, request_id, audience, target_id, title, body, gifts, request_payload
      ) values (
        message_value, 'Minigame League', message_value, 'player', progress_row.user_id,
        game_name || ' monthly league · ' || milestone || ' wins',
        case when milestone <= 80 then
          'You reached ' || rank_name || ' in ' || game_name ||
          ' during the Eastern month beginning ' || progress_row.month_start ||
          '. Your milestone reward is ready to claim: a random ' || initcap(reward_value) ||
          ' card and ' || crate_count || ' regular Mythic Crate' ||
          case when crate_count = 1 then '' else 's' end ||
          '. Card duplicates are possible. Ranks reset at the next Eastern month.'
        else
          'You passed Eternal in ' || game_name || ' with ' || milestone ||
          ' wins this Eastern month. Claim a random eligible variant, 1,000 coins and a random card cosmetic. If no eligible variant remains, you receive a Variant Token.'
        end,
        gifts_value,
        jsonb_build_object(
          'source', 'monthly_minigame_league', 'game', progress_row.game,
          'month_start', progress_row.month_start, 'wins', milestone,
          'reward_type', reward_value
        )
      ) on conflict (id) do nothing;

      insert into public.bf_minigame_league_awards(
        user_id, game, month_start, win_count, reward_type, message_id
      ) values (
        progress_row.user_id, progress_row.game, progress_row.month_start,
        milestone, reward_value, message_value
      ) on conflict (user_id, game, month_start, win_count) do nothing;
      if found then
        insert into public.bf_inbox_recipients(user_id, message_id)
        values (progress_row.user_id, message_value)
        on conflict (user_id, message_id) do nothing;
      end if;
    end loop;
  end loop;
end $$;

commit;
