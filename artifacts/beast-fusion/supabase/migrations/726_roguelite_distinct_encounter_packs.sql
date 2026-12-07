begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $roguelite_distinct_packs_726$
declare
  v_definition text;
  v_search text:='select offer into v_pack from jsonb_array_elements(v_run.shop) offer';
  v_order text:='order by random() limit 1;';
  v_selection_block text;
  v_order_pos integer;
  v_start integer;
  v_new text;
begin
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite encounter generator was not found.';
  end if;

  if strpos(v_definition,'roguelite_distinct_packs_726')=0 then
    v_start:=position(v_search in v_definition);
    if v_start=0 then
      raise exception 'The eligible Roguelite pack selection was not found.';
    end if;
    v_selection_block:=substr(v_definition,v_start);
    v_selection_block:=substr(v_selection_block,1,position('end if;' in v_selection_block)-1);
    if v_selection_block is null or v_selection_block='' then
      raise exception 'The Roguelite pack-selection block was not found.';
    end if;
    v_order_pos:=position(v_order in v_selection_block);
    if v_order_pos=0 then
      raise exception 'The Roguelite pack-selection order clause was not found.';
    end if;

    v_new:='-- roguelite_distinct_packs_726: prefer packs not already offered this floor.'
      ||chr(10)||'          order by exists ('
      ||chr(10)||'            select 1 from jsonb_array_elements(v_choices) previous_choice'
      ||chr(10)||'            where previous_choice->''pack_reward''->>''id''=offer->>''id'''
      ||chr(10)||'          ), random() limit 1;';
    v_definition:=overlay(v_definition placing v_new
      from v_start+v_order_pos-1 for length(v_order));
    execute v_definition;
  end if;
end
$roguelite_distinct_packs_726$;

-- Preserve each first offer, and replace repeated offers in still-unselected
-- encounter sets when an unused eligible pack remains in the run shop.
do $roguelite_update_existing_pack_sets_726$
declare
  v_set record;
  v_choice jsonb;
  v_choices jsonb;
  v_replacement jsonb;
  v_used_ids text[];
  v_pack_id text;
begin
  for v_set in
    select s.run_id,s.level,s.choices,r.shop
    from public.bf_roguelite_encounter_sets s
    join public.bf_complex_roguelite_runs r on r.id=s.run_id
    where r.status='active' and s.level=r.level and s.selected_id is null
    for update of s
  loop
    v_choices:='[]'::jsonb;
    v_used_ids:='{}'::text[];
    for v_choice in
      select choice from jsonb_array_elements(v_set.choices) with ordinality as entries(choice,ordinal)
      order by ordinal
    loop
      v_pack_id:=v_choice->'pack_reward'->>'id';
      if not coalesce((v_choice->>'boss')::boolean,false)
        and nullif(v_choice->'event','null'::jsonb) is null
        and nullif(v_choice->'pack_reward','null'::jsonb) is not null
        and v_pack_id=any(v_used_ids) then
        v_replacement:=null;
        select offer into v_replacement
        from jsonb_array_elements(v_set.shop) offer
        where offer->>'kind' in ('pack','ability_pack')
          and offer->>'id' not in ('fusion_pack','mythic_pack')
          and not (offer->>'id'=any(v_used_ids))
        order by random()
        limit 1;
        if v_replacement is not null then
          v_choice:=jsonb_set(v_choice,'{pack_reward}',v_replacement,true);
        end if;
      end if;

      v_choices:=v_choices||jsonb_build_array(v_choice);
      v_pack_id:=v_choice->'pack_reward'->>'id';
      if nullif(v_choice->'pack_reward','null'::jsonb) is not null and v_pack_id is not null then
        v_used_ids:=array_append(v_used_ids,v_pack_id);
      end if;
    end loop;
    if v_choices is distinct from v_set.choices then
      update public.bf_roguelite_encounter_sets
      set choices=v_choices
      where run_id=v_set.run_id and level=v_set.level and selected_id is null;
    end if;
  end loop;
end
$roguelite_update_existing_pack_sets_726$;

notify pgrst,'reload schema';
commit;
