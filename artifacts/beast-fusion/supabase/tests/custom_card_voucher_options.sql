begin;

do $test$
declare
  action_definition text := pg_get_functiondef('public.bf_ranked_action(text,jsonb)'::regprocedure);
  review_definition text := pg_get_functiondef('public.bf_ranked_custom_review(uuid,boolean,text)'::regprocedure);
  secondary_constraint text;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='bf_ranked_custom_requests'
      and column_name in ('rarity','secondary_element','tertiary_element','crop_x','crop_y')
    group by table_schema,table_name
    having count(*)=5
  ) then
    raise exception 'Custom-card voucher options are missing from the request table';
  end if;

  if position('Choose a valid rarity, up to three distinct elements' in action_definition)=0
    or position('secondary_element=nullif(p_payload' in action_definition)=0
    or position('crop_x=coalesce(nullif(p_payload' in action_definition)=0 then
    raise exception 'Ranked custom-card submissions do not validate or save all voucher options';
  end if;

  if position('r.rarity' in review_definition)=0
    or position('r.secondary_element' in review_definition)=0
    or position('r.tertiary_element' in review_definition)=0
    or position('r.crop_x' in review_definition)=0
    or position('r.crop_y' in review_definition)=0 then
    raise exception 'Custom-card approvals do not apply the submitted options';
  end if;

  select pg_get_constraintdef(oid) into secondary_constraint
  from pg_constraint
  where conrelid='public.cards'::regclass and conname='bf_secondary_element_valid';
  if secondary_constraint is null or position('shared:custom-cards/%' in secondary_constraint)=0 then
    raise exception 'The card element rule does not recognize approved custom-card art';
  end if;
end
$test$;

rollback;
