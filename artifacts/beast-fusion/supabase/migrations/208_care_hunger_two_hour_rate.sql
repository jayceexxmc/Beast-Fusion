begin;

-- Patch only the hunger loop in the CURRENT tick implementation. Do not restore
-- an older XP formula or change hourly passive XP, injuries, feeding or trip costs.
do $migration$
declare
 definition text:=pg_get_functiondef('public.bf_care_tick()'::regprocedure);
 old_clock text:='floor(extract(epoch from(clock_timestamp()-p.hunger_updated_at))/3600)';
 new_clock text:='floor(extract(epoch from(clock_timestamp()-p.hunger_updated_at))/7200)';
 old_step text:='else p.hunger_updated_at+(hours*interval ''1 hour'')';
 new_step text:='else p.hunger_updated_at+(hours*interval ''2 hours'')';
begin
 if strpos(definition,old_clock)>0 and strpos(definition,old_step)>0 then
  execute replace(replace(definition,old_clock,new_clock),old_step,new_step);
 elsif strpos(definition,new_clock)=0 or strpos(definition,new_step)=0 then
  raise exception 'Care Den hunger implementation changed; inspect the current tick before applying this migration.';
 end if;
end $migration$;

-- Append to the current release without overwriting administrator edits,
-- changing its number, or inventing an author.
do $release$
declare
 post uuid;
 marker text:='CARE DEN — ACTIVE PET LABELS & SLOWER HUNGER';
 notes text:=$notes$CARE DEN — ACTIVE PET LABELS & SLOWER HUNGER
• Feed, Explore, Spar, Cleaning and Breeding show the currently active pet, including its nickname. Existing breeding tasks still show the pet they belong to.
• Other occupied pet slots show NOT ACTIVE in red. They still earn passive Pet XP and can explore independently.
• Passive hunger loss is now 10 points every 2 hours, including time away. Partial time carries forward; existing hunger is not reset.
• Exploration still costs 10 hunger. Feeding and the requirement to have more than 20 hunger for exploration or sparring are unchanged.
• The hunger rate is explained in the Care Den. Activity labels and slot indicators appear after the latest site build is published.$notes$;
begin
 select id into post from public.bf_announcements where update_number is not null
  order by update_number desc limit 1 for update;
 if post is null then raise exception 'Publish a numbered site update before appending these Care Den notes.'; end if;
 update public.bf_announcements set body=body||E'\n\n'||notes,
  updated_at=clock_timestamp(),version=version+1
  where id=post and strpos(body,marker)=0;
end $release$;
notify pgrst,'reload schema';
commit;
