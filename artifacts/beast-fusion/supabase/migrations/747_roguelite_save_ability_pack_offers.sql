begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_roguelite_rotating_ability_pack_offers(
  p_run uuid,
  p_bargain_discount integer,
  p_mythic_discount integer,
  p_ticket_discount integer
) returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare
  r public.bf_complex_roguelite_runs;
  result jsonb;
begin
  select * into r
  from public.bf_complex_roguelite_runs
  where id=p_run;
  if not found then raise exception 'The Roguelite run is no longer available.'; end if;

  with previous as (
    select offer,ordinal
    from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb))
      with ordinality as offers(offer,ordinal)
    where offer->>'kind' in ('ability_pack','ability_mythic_pack')
  ),
  pinned as (
    select jsonb_set(previous.offer,'{saved}','true'::jsonb,true) as offer,
      previous.ordinal
    from previous
    where previous.offer->>'id'=any(coalesce(r.saved_pack_ids,'{}'::text[]))
      and not coalesce((previous.offer->>'purchased')::boolean,false)
  ),
  eligible_abilities as (
    select ability.id,ability.name
    from public.bf_active_animal_catalog a
    join public.bf_animal_catalog catalog on catalog.id=a.id
    join public.bf_complex_ability_catalog ability on ability.id=catalog.complex_ability_id
    join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
    where not ability.fakimal_only
      and not coalesce(sd.exclusive,false)
      and public.bf_roguelite_card_has_art(a.id)
    group by ability.id,ability.name
    having count(distinct a.id)>=3
      and count(distinct a.id) filter (where a.rarity='mythical')>=1
  ),
  candidates(offer) as (
    select jsonb_build_object(
      'id','ability_pack_'||eligible_abilities.id,
      'name',eligible_abilities.name||' Pack',
      'description','3 random cards with the '||eligible_abilities.name||' ability · 5% Mythic, 10% Legendary chance each',
      'cost',30-p_bargain_discount-p_ticket_discount,
      'base_cost',30-p_bargain_discount,
      'ticket_discount',p_ticket_discount>0,
      'kind','ability_pack',
      'ability_id',eligible_abilities.id,
      'visual_id','wild_pack',
      'purchased',false
    )
    from eligible_abilities
    union all
    select jsonb_build_object(
      'id','ability_mythic_pack_'||eligible_abilities.id,
      'name','Mythic '||eligible_abilities.name||' Pack',
      'description','3 '||eligible_abilities.name||' cards · 1 guaranteed Mythic; other cards use Wild Pack odds',
      'cost',50-p_bargain_discount-p_mythic_discount-p_ticket_discount,
      'base_cost',50-p_bargain_discount-p_mythic_discount,
      'ticket_discount',p_ticket_discount>0,
      'kind','ability_mythic_pack',
      'ability_id',eligible_abilities.id,
      'visual_id','wild_pack',
      'purchased',false
    )
    from eligible_abilities
  ),
  fresh as (
    select candidates.offer
    from candidates
    where not (candidates.offer->>'id'=any(coalesce(r.saved_pack_ids,'{}'::text[])))
    order by
      exists(
        select 1 from previous
        where previous.offer->>'ability_id'=candidates.offer->>'ability_id'
      ),
      exists(
        select 1 from previous
        where previous.offer->>'id'=candidates.offer->>'id'
          and not (previous.offer->>'id'=any(coalesce(r.saved_pack_ids,'{}'::text[])))
      ),
      gen_random_uuid()
    limit greatest(0,6-(select count(*) from pinned))
  ),
  combined as (
    select pinned.offer,0 as group_order,pinned.ordinal as item_order from pinned
    union all
    select fresh.offer,1 as group_order,row_number() over() as item_order from fresh
  )
  select coalesce(jsonb_agg(offer order by group_order,item_order),'[]'::jsonb)
  into result
  from combined;

  return result;
end
$function$;

revoke all on function public.bf_roguelite_rotating_ability_pack_offers(uuid,integer,integer,integer) from public,anon,authenticated;

do $ability_pack_refresh_patch$
declare
  v_definition text;
  v_start integer;
  v_end integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure);
  if strpos(v_definition,'roguelite_ability_pack_rotation_747')=0 then
    v_start:=strpos(v_definition,'  pack_items:=pack_items||(');
    v_end:=strpos(v_definition,'  result:=pack_items||jsonb_build_array(');
    if v_start=0 or v_end<=v_start then
      raise exception 'Could not safely replace the rotating ability-pack selection.';
    end if;
    v_definition:=substring(v_definition from 1 for v_start-1)
      ||'  -- roguelite_ability_pack_rotation_747: preserve saved ability packs and rotate the rest.'
      ||chr(10)
      ||'  pack_items:=pack_items||public.bf_roguelite_rotating_ability_pack_offers(p_run,bargain_discount,mythic_discount,ticket_discount);'
      ||chr(10)||chr(10)
      ||substring(v_definition from v_end);
  end if;
  execute v_definition;
end
$ability_pack_refresh_patch$;

do $save_all_pack_kinds_patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  if strpos(v_definition,'save_all_pack_kinds_747')=0 then
    v_old:=$old$      where value->>'id'=item_id and value->>'kind'='pack';$old$;
    v_new:=$new$      where value->>'id'=item_id and value->>'kind' in ('pack','ability_pack','ability_mythic_pack'); -- save_all_pack_kinds_747$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely allow saving every Rogue Run pack type.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$save_all_pack_kinds_patch$;

notify pgrst,'reload schema';
commit;
