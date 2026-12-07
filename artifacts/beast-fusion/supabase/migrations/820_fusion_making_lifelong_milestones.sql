begin;
set local lock_timeout='5s';

do $patch_fusion_targets$
declare
  definition text;
  old_tail text:=$old$
  elsif p_quest_id='bible_reading_minutes' then
    return case when p_step=0 then 10 when p_step=1 then 30 when p_step=2 then 60
      else 60+((p_step-2)*60) end;
  end if;
  return null;$old$;
  new_tail text:=$new$
  elsif p_quest_id='bible_reading_minutes' then
    return case when p_step=0 then 10 when p_step=1 then 30 when p_step=2 then 60
      else 60+((p_step-2)*60) end;
  elsif p_quest_id='fusions_created' then
    return (p_step+1)*5;
  end if;
  return null;$new$;
begin
  select pg_get_functiondef(
    'public.bf_quest_milestone_target(text,integer)'::regprocedure
  ) into definition;
  if position('p_quest_id=''fusions_created''' in definition)>0 then
    raise exception 'Fusion milestone target is already installed';
  end if;
  if position(old_tail in definition)=0 then
    raise exception 'Could not find the last existing lifetime milestone target';
  end if;
  execute replace(definition,old_tail,new_tail);
end
$patch_fusion_targets$;

create or replace function public.bf_quest_fusion_lifelong_state(p_user uuid)
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  step_value integer;
  target_value integer;
  progress_value bigint;
begin
  select count(*)::integer into step_value
  from public.bf_quest_claims c
  where c.user_id=p_user and c.period='lifetime' and c.quest_id='fusions_created';

  target_value:=public.bf_quest_milestone_target('fusions_created',step_value);
  progress_value:=public.bf_quest_progress(p_user,'fusion',null,null,null);

  return jsonb_build_array(jsonb_build_object(
    'id','fusions_created',
    'period','lifetime',
    'title','Create Fusions',
    'description','Make Fusions in the Fusion Lab. Each milestone marks five successful creations.',
    'progress',progress_value,
    'target',target_value,
    'completed',progress_value>=target_value,
    'claimed',false,
    'rewards',jsonb_build_object(
      'coins',500,
      'accountXp',500,
      'randomCrates',1,
      'fusionCells',public.bf_quest_milestone_fusion_cells(p_user,'fusions_created')
    )
  ));
end
$$;
revoke all on function public.bf_quest_fusion_lifelong_state(uuid)
  from public,anon,authenticated;

do $patch_fusion_state$
declare
  definition text;
  old_call text:='public.bf_quest_engagement_lifelong_state(uid)';
  new_call text:='public.bf_quest_engagement_lifelong_state(uid)||public.bf_quest_fusion_lifelong_state(uid)';
begin
  select pg_get_functiondef('public.bf_quest_state()'::regprocedure) into definition;
  if position('bf_quest_fusion_lifelong_state(uid)' in definition)>0 then
    raise exception 'Fusion milestone state is already attached to the quest board';
  end if;
  if position(old_call in definition)=0 then
    raise exception 'Could not find the existing lifelong quest state assembly';
  end if;
  execute replace(definition,old_call,new_call);
end
$patch_fusion_state$;

do $patch_fusion_claim$
declare
  definition text;
  updated_definition text;
  old_allowlist text:=$old$and left(p_quest_id,13)<>'cards_rarity:' then$old$;
  new_allowlist text:=$new$and left(p_quest_id,13)<>'cards_rarity:' and p_quest_id<>'fusions_created' then$new$;
  old_progress text:=$old$    else
      progress_value:=public.bf_quest_progress(uid,'minigame_mode',dimension_value,null,null);
    end if;$old$;
  new_progress text:=$new$    elsif p_quest_id='fusions_created' then
      progress_value:=public.bf_quest_progress(uid,'fusion',null,null,null);
    else
      progress_value:=public.bf_quest_progress(uid,'minigame_mode',dimension_value,null,null);
    end if;$new$;
begin
  select pg_get_functiondef('public.bf_quest_claim(text,text)'::regprocedure) into definition;
  if position('p_quest_id=''fusions_created''' in definition)>0 then
    raise exception 'Fusion milestone claims are already enabled';
  end if;

  updated_definition:=replace(definition,old_allowlist,new_allowlist);
  if updated_definition=definition then
    raise exception 'Could not find the lifelong quest claim allowlist';
  end if;
  definition:=updated_definition;

  updated_definition:=replace(definition,old_progress,new_progress);
  if updated_definition=definition then
    raise exception 'Could not find the lifelong quest claim progress selection';
  end if;
  execute updated_definition;
end
$patch_fusion_claim$;

do $assert_fusion_milestones$
declare
  state_value jsonb;
begin
  if array[
    public.bf_quest_milestone_target('fusions_created',0),
    public.bf_quest_milestone_target('fusions_created',1),
    public.bf_quest_milestone_target('fusions_created',2),
    public.bf_quest_milestone_target('fusions_created',3)
  ] is distinct from array[5,10,15,20] then
    raise exception 'Fusion milestone thresholds are incorrect';
  end if;

  state_value:=public.bf_quest_fusion_lifelong_state('00000000-0000-0000-0000-000000000000'::uuid);
  if jsonb_array_length(state_value)<>1
    or state_value->0->>'id'<>'fusions_created'
    or state_value->0->>'period'<>'lifetime' then
    raise exception 'Fusion milestone preview is not a lifelong quest';
  end if;
end
$assert_fusion_milestones$;

notify pgrst,'reload schema';
commit;
