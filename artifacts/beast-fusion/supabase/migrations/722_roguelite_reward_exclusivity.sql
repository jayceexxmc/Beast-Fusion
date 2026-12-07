create or replace function public.bf_roguelite_rp_only_chance(p_tier integer)
returns double precision
language sql immutable parallel safe
set search_path=public,pg_temp
as $$
  select case p_tier
    when 1 then 0.70::double precision
    when 2 then 0.50::double precision
    when 3 then 0.25::double precision
    when 4 then 0.10::double precision
    else 0::double precision
  end
$$;

revoke all on function public.bf_roguelite_rp_only_chance(integer) from public,anon,authenticated;

do $encounter_reward_exclusivity_722$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite encounter generator was not found.';
  end if;

  if strpos(v_definition,'rogue_rp_only_choice_722')=0 then
    v_old:='v_role text; v_theme integer; v_preview jsonb; v_fusion_available boolean;';
    v_new:=v_old||' v_rp_only boolean;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely add the RP-only reward flag.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='v_pack:=null; v_event:=null;';
    v_new:=v_old||chr(10)
      ||'-- rogue_rp_only_choice_722: easier bots more often award RP as the sole reward.'
      ||chr(10)||'v_rp_only:=not v_is_boss and random()<public.bf_roguelite_rp_only_chance(v_tier);'
      ||chr(10)||'v_boost:=case when v_rp_only then v_tier*5 else 0 end;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely insert the RP-only reward roll.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='elsif random()<0.45 then';
    v_new:='elsif not v_rp_only and random()<0.45 then';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely gate pack rewards.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='if v_pack is null then';
    v_new:='if v_pack is null and not v_rp_only then';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely gate event rewards.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='v_boost:=v_tier*5;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>2 then raise exception 'The encounter RP boost assignments changed.'; end if;
    v_definition:=replace(v_definition,v_old,'v_boost:=0;');

    execute v_definition;
  end if;
end
$encounter_reward_exclusivity_722$;

do $settlement_reward_exclusivity_722$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite settlement function was not found.';
  end if;

  if strpos(v_definition,'rogue_rp_only_settlement_722')=0 then
    v_old:=$old$v_encounter_rp:=greatest(5,least(25,coalesce((v_encounter->>'rp_boost')::integer,5)));$old$;
    v_new:=$new$v_encounter_rp:=greatest(0,least(25,coalesce((v_encounter->>'rp_boost')::integer,0)));$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely update the encounter RP amount.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$perform public.bf_roguelite_award_points(r.id,v_encounter_rp,'encounter:'||p_match::text);$old$;
    v_new:=$new$-- rogue_rp_only_settlement_722: award RP only when the encounter explicitly offers it.
if v_encounter_rp>0 then
  perform public.bf_roguelite_award_points(r.id,v_encounter_rp,'encounter:'||p_match::text);
end if;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely make encounter RP awards optional.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$else event_result:=public.bf_roguelite_roll_event(r.id,b.id); end if;$old$;
    v_new:=$new$elsif nullif(v_encounter->'event','null'::jsonb) is not null then
  event_result:=public.bf_roguelite_roll_event(r.id,b.id);
else
  update public.bf_complex_roguelite_battles set event_rolled_at=clock_timestamp(),event_id=null,event_payload=null where id=b.id;
  update public.bf_complex_roguelite_runs set event=null where id=r.id;
end if;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely suppress random events for RP-only opponents.'; end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$settlement_reward_exclusivity_722$;

-- Refresh only unselected offers. A battle already chosen keeps the rewards
-- that were shown when the player committed to it.
update public.bf_roguelite_encounter_sets s
set choices=(
  select coalesce(jsonb_agg(
    case
      when nullif(choice->'pack_reward','null'::jsonb) is not null
        or nullif(choice->'event','null'::jsonb) is not null
      then jsonb_set(choice,'{rp_boost}','0'::jsonb,true)
      else choice
    end order by ordinal
  ),'[]'::jsonb)
  from jsonb_array_elements(s.choices) with ordinality as offer(choice,ordinal)
)
where s.selected_id is null
  and exists(
    select 1 from public.bf_complex_roguelite_runs r
    where r.id=s.run_id and r.status='active' and r.level=s.level
  );
