begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $patch$
declare
  v_definition text;
  v_old text:=$old$'title',selected.title,'description',reward_text,$old$;
  v_new text:=$new$'title',selected.title,'description',reward_text,
      'cosmetic_reward',case when selected.event_id='cosmetic' and cosmetic_key is not null then
        jsonb_build_object('type',category,'key',cosmetic_key,'name',item_name)
        else null end,$new$;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure);
  if v_definition is null then
    raise exception 'The Roguelite event function was not found.';
  end if;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then
    raise exception 'The Roguelite cosmetic event payload anchor was not found exactly once.';
  end if;
  execute replace(v_definition,v_old,v_new);
end
$patch$;

update public.bf_complex_roguelite_runs r
set event=jsonb_set(
  r.event,
  '{cosmetic_reward}',
  jsonb_build_object('type',c.cosmetic_type,'key',c.cosmetic_key,'name',c.display_name),
  true
)
from public.bf_avatar_cosmetic_catalog c
where r.event->>'type'='cosmetic'
  and r.event->>'description'='Unlocked the '||c.display_name||' cosmetic.';

update public.bf_complex_roguelite_battles b
set event_payload=jsonb_set(
  b.event_payload,
  '{cosmetic_reward}',
  jsonb_build_object('type',c.cosmetic_type,'key',c.cosmetic_key,'name',c.display_name),
  true
)
from public.bf_avatar_cosmetic_catalog c
where b.event_id='cosmetic'
  and b.event_payload->>'description'='Unlocked the '||c.display_name||' cosmetic.';

notify pgrst, 'reload schema';
commit;
