begin;
set local lock_timeout='5s';
-- A standalone raid stores its own authoritative card snapshot, not a fake
-- catalog parent. Existing linked bosses and room snapshots are unchanged.
alter table public.bf_room_raid_catalog alter column parent_identity drop not null;

do $patch$
declare d text:=pg_get_functiondef('public.bf_admin_room_raid_save(jsonb)'::regprocedure);
 anchor text;replacement text;
begin
 if strpos(d,'Parentless standalone raid stats')>0 then return;end if;
 anchor:=$old$parent text:=p_payload->>'parent_identity';$old$;
 if strpos(d,anchor)=0 then raise exception 'Unexpected raid parent declaration';end if;
 d:=replace(d,anchor,$new$parent text:=nullif(trim(p_payload->>'parent_identity'),'');$new$);
 anchor:=$old$if public.bf_catalog_retired(parent) then raise exception 'Choose an available parent card';end if;$old$;
 if strpos(d,anchor)=0 then raise exception 'Unexpected raid parent validation';end if;
 d:=replace(d,anchor,$new$if parent is null and not standalone then raise exception 'Choose the variant parent card';end if;
 if parent is not null and public.bf_catalog_retired(parent) then raise exception 'Choose an available parent card';end if;$new$);
 anchor:=$old$if standalone then stats_payload:=public.bf_raid_base_snapshot(parent);end if;$old$;
 replacement:=$new$-- Parentless standalone raid stats are explicit and validated.
 if standalone then
  if parent is null then
   stats_payload:=coalesce(nullif(p_payload->'standalone_stats','null'::jsonb),v.standalone_stats);
   if not public.bf_variant_stats_valid(stats_payload) then raise exception 'Standalone card stats require power 0–10, a valid rarity and distinct elements';end if;
   stats_payload:=jsonb_build_object('name',label_value,'element',stats_payload->>'element',
    'secondary_element',stats_payload->>'secondary_element','tertiary_element',stats_payload->>'tertiary_element',
    'power',(stats_payload->>'power')::integer,'rarity',stats_payload->>'rarity','category','Fusion','recipe','[]'::jsonb);
  else stats_payload:=public.bf_raid_base_snapshot(parent);end if;
 end if;$new$;
 if strpos(d,anchor)=0 then raise exception 'Unexpected raid stats snapshot';end if;
 d:=replace(d,anchor,replacement);
 anchor:=$old$parent,public.bf_raid_template(parent),public.bf_raid_base_snapshot(parent),rewards_value,uid$old$;
 replacement:=$new$parent,case when parent is null then jsonb_build_object('identity',null,'name',label_value,'image_path','shared:'||art) else public.bf_raid_template(parent) end,
    case when parent is null then stats_payload else public.bf_raid_base_snapshot(parent) end,rewards_value,uid$new$;
 if strpos(d,anchor)=0 then raise exception 'Unexpected raid insert snapshot';end if;
 d:=replace(d,anchor,replacement);
 anchor:=$old$base_snapshot=public.bf_raid_base_snapshot(parent),$old$;
 if strpos(d,anchor)=0 then raise exception 'Unexpected raid update snapshot';end if;
 d:=replace(d,anchor,$new$base_snapshot=case when parent is null then stats_payload else public.bf_raid_base_snapshot(parent) end,$new$);
 execute d;
end $patch$;
do $catalog$
declare d text:=pg_get_functiondef('public.bf_admin_room_raid_catalog()'::regprocedure);
begin
 if strpos(d,'parentless_standalone_variants')>0 then return;end if;
 if strpos(d,'''standalone_variants'',true,')=0 then raise exception 'Unexpected admin raid catalog capability metadata';end if;
 execute replace(d,'''standalone_variants'',true,','''parentless_standalone_variants'',true,''standalone_variants'',true,');
end $catalog$;
notify pgrst,'reload schema';
commit;
