begin;

do $test$
declare
  prepare_definition text;
  action_definition text;
  boss_count integer;
begin
  prepare_definition:=lower(pg_get_functiondef('public.bf_roguelite_prepare_battle(uuid)'::regprocedure));
  action_definition:=lower(pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure));

  if position('is_boss:=r.level%10=0;' in prepare_definition)=0 then
    raise exception 'Mandatory Roguelite Bosses are not scheduled every 10 levels.';
  end if;
  if position('v_boss_number:=((r.level/10-1)%20)+1;' in prepare_definition)=0 then
    raise exception 'Roguelite Boss rotation is not based on 10-level milestones.';
  end if;
  if position('limit greatest(1,least(50,r.level/10))' in prepare_definition)=0
    or position('limit greatest(1,least(50,r.level/10))' in action_definition)=0 then
    raise exception 'Roguelite Boss curses are not scaled to the new cadence.';
  end if;
  if position('is_boss:=r.level%50=0;' in prepare_definition)>0
    or position('r.level/50' in prepare_definition)>0
    or position('r.level/50' in action_definition)>0 then
    raise exception 'An obsolete 50-level Roguelite Boss interval remains.';
  end if;

  select count(*) into boss_count from generate_series(1,210) level where level%10=0;
  if boss_count<>21 then
    raise exception 'Expected 21 Boss milestones from levels 1 through 210, found %.',boss_count;
  end if;
end
$test$;

rollback;
