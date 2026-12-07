begin;

alter table public.bf_peggle_levels
  add column if not exists bucket_phase_updated_at timestamptz not null default clock_timestamp();

comment on column public.bf_peggle_levels.bucket_phase_updated_at
  is 'Timestamp anchor for the continuously moving Beast Peggle save bucket.';

do $state$
declare
  definition text;
  anchor text;
  replacement text;
begin
  definition := pg_get_functiondef('public.bf_peggle_state(uuid)'::regprocedure);
  if position('bucket_phase_at' in definition) > 0 then
    return;
  end if;

  anchor := $anchor$'bucket_phase',l.bucket_phase,$anchor$;
  if position(anchor in definition) = 0 then
    raise exception 'Unexpected Beast Peggle state definition; live bucket phase was not added';
  end if;

  replacement := $replacement$'bucket_phase',l.bucket_phase,
      'bucket_phase_at',l.bucket_phase_updated_at,$replacement$;
  execute replace(definition, anchor, replacement);
end
$state$;

do $shot$
declare
  definition text;
  anchor text;
  replacement text;
begin
  definition := pg_get_functiondef(
    'public.bf_peggle_apply_shot(uuid,uuid,text,integer,double precision,jsonb)'::regprocedure
  );
  if position('bucket_phase_updated_at=clock_timestamp()' in definition) > 0 then
    return;
  end if;

  anchor := $anchor$bucket_phase=mod((p_result->>'bucket_phase')::numeric,6.283185307179586::numeric)::double precision,$anchor$;
  if position(anchor in definition) = 0 then
    raise exception 'Unexpected Beast Peggle shot definition; live bucket timestamp was not added';
  end if;

  replacement := $replacement$bucket_phase=mod((p_result->>'bucket_phase')::numeric,6.283185307179586::numeric)::double precision,
      bucket_phase_updated_at=clock_timestamp(),$replacement$;
  execute replace(definition, anchor, replacement);
end
$shot$;

notify pgrst, 'reload schema';

commit;
