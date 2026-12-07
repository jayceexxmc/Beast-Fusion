begin;
set local lock_timeout='5s';

do $patch_hourly_stipends$
declare
  definition text;
  state_anchor text:=$state_anchor$'hourly',jsonb_build_object('amount',r.hourly,'available',w.hourly_claimed_at is null or w.hourly_claimed_at+interval '1 hour'<=t,'next_at',w.hourly_claimed_at+interval '1 hour'),$state_anchor$;
begin
  definition:=pg_get_functiondef('public.bf_economy_state_base()'::regprocedure);
  if position('date_trunc(''hour'',w.hourly_claimed_at,''America/New_York'')' in definition)=0 then
    if position(state_anchor in definition)=0 then
      raise exception 'Could not locate hourly availability in the economy state';
    end if;
    definition:=replace(definition,state_anchor,
      $state_replacement$'hourly',jsonb_build_object('amount',r.hourly,
        'available',w.hourly_claimed_at is null or date_trunc('hour',w.hourly_claimed_at,'America/New_York')<date_trunc('hour',t,'America/New_York'),
        'next_at',date_trunc('hour',t,'America/New_York')+interval '1 hour'),$state_replacement$);
    execute definition;
  end if;

  definition:=pg_get_functiondef('public.bf_economy_action_base(text,jsonb)'::regprocedure);
  if position('date_trunc(''hour'',w.hourly_claimed_at,''America/New_York'')' in definition)=0 then
    if position('if w.hourly_claimed_at is not null and w.hourly_claimed_at+interval ''1 hour''>t then' in definition)=0 then
      raise exception 'Could not locate the hourly claim cooldown check';
    end if;
    definition:=replace(definition,
      'if w.hourly_claimed_at is not null and w.hourly_claimed_at+interval ''1 hour''>t then',
      'if w.hourly_claimed_at is not null and date_trunc(''hour'',w.hourly_claimed_at,''America/New_York'')>=date_trunc(''hour'',t,''America/New_York'') then');
    execute definition;
  end if;
end
$patch_hourly_stipends$;

notify pgrst,'reload schema';
commit;
