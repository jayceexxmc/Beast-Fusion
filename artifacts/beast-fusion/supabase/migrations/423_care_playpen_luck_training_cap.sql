begin;

do $migration$
declare
  current_definition text;
  anchor text := 'if available_points<1 then raise exception ''Earn another pet level to get a training point'';end if;';
  replacement text := anchor
    || ' if requested_stat=''luck'' and training.luck_points >= '
    || '(training.strength_points + training.beauty_points + training.speed_points + training.endurance_points) '
    || 'then raise exception ''Train another stat before increasing Luck'';end if;';
begin
  select pg_get_functiondef('public.bf_care_playpen_training(text,jsonb)'::regprocedure)
  into current_definition;

  if position('Train another stat before increasing Luck' in current_definition)=0 then
    if position(anchor in current_definition)=0 then
      raise exception 'Could not find the current Playpen training validation clause';
    end if;
    current_definition:=replace(current_definition,anchor,replacement);
    execute current_definition;
  end if;
end
$migration$;

notify pgrst,'reload schema';
commit;
