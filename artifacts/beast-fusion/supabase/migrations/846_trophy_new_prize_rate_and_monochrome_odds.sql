begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

create or replace function public.bf_trophy_new_rate_roll()
returns boolean
language sql
volatile
security definer
set search_path=public,pg_temp
as $$ select random()<0.70 $$;

create or replace function public.bf_trophy_form_random()
returns double precision
language sql
volatile
security definer
set search_path=public,pg_temp
as $$ select random() $$;

revoke all on function public.bf_trophy_new_rate_roll() from public,anon,authenticated;
revoke all on function public.bf_trophy_form_random() from public,anon,authenticated;

create or replace function public.bf_trophy_pick_unowned(
  p_user uuid,
  p_machine uuid,
  p_exclude_id uuid default null
)
returns public.bf_trophy_catalog
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare chosen public.bf_trophy_catalog;
begin
  if p_user is distinct from auth.uid() then
    raise exception 'Trophy selection is not available';
  end if;
  select * into chosen
  from public.bf_trophy_catalog t
  where t.machine_id=p_machine and t.active and t.is_public
    and (p_exclude_id is null or t.id<>p_exclude_id)
    and not exists(
      select 1 from public.bf_player_trophies owned
      where owned.user_id=p_user and owned.trophy_id=t.id and owned.quantity>0
    )
  order by random(),t.id
  limit 1;
  return chosen;
end
$$;
revoke all on function public.bf_trophy_pick_unowned(uuid,uuid,uuid) from public,anon,authenticated;

do $patch_trophy_roll_rates$
declare
  signature text;
  definition text;
  original text;
  old text;
  replacement text;
  occurrences integer;
begin
  foreach signature in array array[
    'public.bf_trophy_buy(uuid,uuid)',
    'public.bf_trophy_free_roll(uuid,uuid)',
    'public.bf_trophy_buy_retired(uuid,uuid,text)'
  ] loop
    definition:=pg_get_functiondef(signature::regprocedure);
    if position('trophy_new_rate_846' in definition)>0 then
      continue;
    end if;
    original:=definition;

    old:='form_roll < 0.15';
    replacement:='form_roll < 0.10';
    definition:=replace(definition,old,replacement);
    old:='form_roll<0.15';
    replacement:='form_roll<0.10';
    definition:=replace(definition,old,replacement);
    if position('form_roll < 0.10' in definition)=0
      and position('form_roll<0.10' in definition)=0 then
      raise exception 'Could not lower Monochrome rate for %',signature;
    end if;

    old:='  if spotlight_id is not null and random() < 0.33 then';
    if position(old in definition)=0 then
      old:='  if spotlight_id is not null and random()<0.33 then';
    end if;
    occurrences:=(length(definition)-length(replace(definition,old,'')))/length(old);
    if occurrences<>1 then
      raise exception 'Could not locate the Trophy Machine selection block for %',signature;
    end if;
    replacement:=$new$  -- trophy_new_rate_846
  if public.bf_trophy_new_rate_roll() then
    if spotlight_id is not null and random()<0.33 then
      select * into prize
      from public.bf_trophy_catalog t
      where t.id=spotlight_id and t.machine_id=machine.id and t.active and t.is_public
        and not exists(
          select 1 from public.bf_player_trophies owned
          where owned.user_id=uid and owned.trophy_id=t.id and owned.quantity>0
        );
    end if;
    if prize.id is null then
      select * into prize from public.bf_trophy_pick_unowned(uid,machine.id,spotlight_id);
    end if;
    if prize.id is null then
      select * into prize from public.bf_trophy_pick_unowned(uid,machine.id,null);
    end if;
  end if;
  if prize.id is null then
$new$||old;
    definition:=replace(definition,old,replacement);

    old:='  if prize.id is null then raise exception';
    occurrences:=(length(definition)-length(replace(definition,old,'')))/length(old);
    if occurrences<>1 then
      raise exception 'Could not close the fallback selection block for %',signature;
    end if;
    definition:=replace(definition,old,'  end if;'||E'\n'||old);

    old:='  form_roll := random();';
    replacement:='  form_roll := public.bf_trophy_form_random();';
    occurrences:=(length(definition)-length(replace(definition,old,'')))/length(old);
    if occurrences<>1 then
      raise exception 'Could not update form selection for %',signature;
    end if;
    definition:=replace(definition,old,replacement);

    if definition=original
      or position('trophy_new_rate_846' in definition)=0
      or position('bf_trophy_pick_unowned(uid,machine.id' in definition)=0
      or position('bf_trophy_form_random()' in definition)=0 then
      raise exception 'Trophy odds update was incomplete for %',signature;
    end if;
    execute definition;
  end loop;
end
$patch_trophy_roll_rates$;

notify pgrst,'reload schema';
commit;
