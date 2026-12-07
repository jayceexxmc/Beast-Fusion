begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

-- Keep the easier-bot RP bonus and also guarantee a victory pack when no
-- named encounter event was offered.
do $roguelite_pack_with_rp_725$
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

  if strpos(v_definition,'rogue_pack_with_rp_725')=0 then
    v_old:='elsif not v_rp_only and random()<0.45 then';
    v_new:='-- rogue_pack_with_rp_725: RP-bonus opponents also guarantee a victory pack.'
      ||chr(10)||'      elsif v_rp_only or random()<0.45 then';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely guarantee packs for RP opponents.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='      end if;'||chr(10)||'      if v_pack is null and not v_rp_only then';
    v_new:='      end if;'||chr(10)
      ||'      if v_rp_only and v_pack is null then'
      ||' v_pack:=jsonb_build_object(''id'',''wild_pack'',''name'',''Wild Pack'',''kind'',''pack'',''visual_id'',''wild_pack''); end if;'
      ||chr(10)||'      if v_pack is null and not v_rp_only then';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely add a fallback victory pack.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    -- A pack used to clear the RP amount. Preserve the preselected RP boost
    -- when the opponent was specifically rolled as an RP-reward opponent.
    v_old:='v_boost:=0;'||chr(10)||'      end if;'||chr(10)||'      v_my_count:=';
    v_new:='      end if;'||chr(10)||'      v_my_count:=';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely retain the encounter RP boost.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$roguelite_pack_with_rp_725$;

-- Update outstanding, unselected choices too. A choice already committed to a
-- battle keeps the exact reward that was shown when the player selected it.
update public.bf_roguelite_encounter_sets s
set choices=(
  select coalesce(jsonb_agg(
    case
      when not coalesce((choice->>'boss')::boolean,false)
        and nullif(choice->'event','null'::jsonb) is null
        and nullif(choice->'pack_reward','null'::jsonb) is null
      then jsonb_set(choice,'{pack_reward}',coalesce((
        select offer
        from jsonb_array_elements(r.shop) offer
        where offer->>'kind' in ('pack','ability_pack')
          and offer->>'id' not in ('fusion_pack','mythic_pack')
        order by random()
        limit 1
      ),jsonb_build_object('id','wild_pack','name','Wild Pack','kind','pack','visual_id','wild_pack')),true)
      else choice
    end order by ordinal
  ),'[]'::jsonb)
  from jsonb_array_elements(s.choices) with ordinality as offers(choice,ordinal)
)
from public.bf_complex_roguelite_runs r
where r.id=s.run_id and r.status='active' and r.level=s.level
  and s.selected_id is null;

notify pgrst,'reload schema';
commit;
