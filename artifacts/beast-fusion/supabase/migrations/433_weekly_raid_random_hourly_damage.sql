begin;

-- Roll a fresh 1–12x level multiplier for each participant's hourly strike.
-- Existing pet snapshots still determine the level, elements, and rarity.
do $patch$
declare
  body text;
  old_text text;
begin
  body:=pg_get_functiondef('public.bf_raid_advance()'::regprocedure);
  if position('floor(random()*12)' in body)>0 then
    return;
  end if;

  old_text:=$old$(h.pet->>'rate')::integer,h.pet$old$;
  if position(old_text in body)=0 then
    raise exception 'Unexpected weekly raid strike calculation';
  end if;

  body:=replace(body,old_text,$new$public.bf_raid_damage(
      (h.pet->>'level')::bigint*(floor(random()*12)::bigint+1)*
      case when h.pet->'elements' ? e.boosted_element then 2 else 1 end,
      h.pet
    )::integer,h.pet$new$);
  execute body;
end
$patch$;

notify pgrst,'reload schema';
commit;
