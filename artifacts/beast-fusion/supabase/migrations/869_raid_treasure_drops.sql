begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter table public.bf_minigame_treasure_drops
  drop constraint if exists bf_minigame_treasure_drops_game_check;
alter table public.bf_minigame_treasure_drops
  add constraint bf_minigame_treasure_drops_game_check
  check (game in (
    'mini_room','chess','checkers','beastdoku','beast_peggle',
    'trophy_wars','word_rush','animal_quiz','bible_trivia','gladiator_pit',
    'weekly_raid','room_raid','solo_raid'
  ));

create or replace function public.bf_record_raid_treasure_drop(
  p_user uuid,
  p_raid text,
  p_id uuid
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  treasure_value integer;
begin
  if p_user is null or p_id is null then return; end if;
  if p_raid not in ('weekly_raid','room_raid','solo_raid') then
    raise exception 'Unsupported raid treasure source';
  end if;

  treasure_value := floor(random() * 100)::integer;
  insert into public.bf_minigame_treasure_drops(
    user_id, game, source_id, treasure_roll, treasure_status,
    one_of_one_roll, one_of_one_status
  )
  values (
    p_user, p_raid, p_id, treasure_value,
    case when treasure_value < 5 then 'pending' else 'miss' end,
    1, 'miss'
  )
  on conflict (user_id, game, source_id) do nothing;
end
$function$;

create or replace function public.bf_raid_treasure_drop_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  if tg_table_name = 'bf_raid_awards' then
    perform public.bf_record_raid_treasure_drop(new.user_id, 'weekly_raid', new.event_id);
  elsif tg_table_name = 'bf_room_raid_awards' then
    perform public.bf_record_raid_treasure_drop(new.user_id, 'room_raid', new.room_id);
  elsif tg_table_name = 'bf_solo_raid_awards' then
    perform public.bf_record_raid_treasure_drop(new.user_id, 'solo_raid', new.den_id);
  else
    raise exception 'Unsupported raid treasure award table';
  end if;
  return new;
end
$function$;

drop trigger if exists bf_weekly_raid_treasure_drop on public.bf_raid_awards;
create trigger bf_weekly_raid_treasure_drop
  after insert on public.bf_raid_awards
  for each row execute function public.bf_raid_treasure_drop_trigger();

drop trigger if exists bf_room_raid_treasure_drop on public.bf_room_raid_awards;
create trigger bf_room_raid_treasure_drop
  after insert on public.bf_room_raid_awards
  for each row execute function public.bf_raid_treasure_drop_trigger();

drop trigger if exists bf_solo_raid_treasure_drop on public.bf_solo_raid_awards;
create trigger bf_solo_raid_treasure_drop
  after insert on public.bf_solo_raid_awards
  for each row execute function public.bf_raid_treasure_drop_trigger();

do $extend_raid_treasure_lookup$
declare
  definition text;
  old_list text := $old$    'mini_room','chess','checkers','beastdoku','beast_peggle',
    'trophy_wars','word_rush','animal_quiz','bible_trivia','gladiator_pit'$old$;
  new_list text := $new$    'mini_room','chess','checkers','beastdoku','beast_peggle',
    'trophy_wars','word_rush','animal_quiz','bible_trivia','gladiator_pit',
    'weekly_raid','room_raid','solo_raid'$new$;
  occurrence_count integer;
begin
  select pg_get_functiondef('public.bf_minigame_treasure_bonus(text,uuid)'::regprocedure)
    into definition;
  if definition is null then
    raise exception 'Minigame treasure lookup is unavailable';
  end if;
  occurrence_count := (length(definition) - length(replace(definition,old_list,''))) / length(old_list);
  if occurrence_count = 0 then
    if position('weekly_raid' in definition) = 0
      or position('room_raid' in definition) = 0
      or position('solo_raid' in definition) = 0 then
      raise exception 'Unexpected minigame treasure source validation';
    end if;
  elsif occurrence_count = 1 then
    execute replace(definition,old_list,new_list);
  else
    raise exception 'Unexpected number of minigame treasure source checks: %', occurrence_count;
  end if;
end
$extend_raid_treasure_lookup$;

revoke all on function public.bf_record_raid_treasure_drop(uuid,text,uuid),
  public.bf_raid_treasure_drop_trigger()
  from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
