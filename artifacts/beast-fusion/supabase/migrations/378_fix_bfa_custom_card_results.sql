begin;

-- Cards do not store scientific_name. Resolve it from the source catalog when
-- available; custom cards have no catalog source and correctly use null.
create or replace function public.bf_card_grading_settle_due(p_user uuid)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  pending_request public.bf_card_grading_requests;
  graded_card public.cards;
  result_grade smallint;
  settled_count integer := 0;
  v_message_id uuid;
  card_name text;
  card_snapshot jsonb;
  result_payload jsonb;
begin
  for pending_request in
    select *
    from public.bf_card_grading_requests
    where status='pending'
      and result_due_at<=clock_timestamp()
      and (p_user is null or user_id=p_user)
    order by result_due_at,user_id,request_id
    for update skip locked
  loop
    result_grade:=floor(random()*10)::integer+1;
    update public.bf_card_grades
    set grade=result_grade,
        grade_status='graded',
        result_due_at=null,
        pending_regrade=false
    where id=pending_request.grade_copy_id
      and owner_id=pending_request.user_id
      and grade_status='pending';

    if found then
      update public.bf_card_grading_requests
      set grade=result_grade,status='complete',result_due_at=null
      where user_id=pending_request.user_id and request_id=pending_request.request_id;

      select * into graded_card
      from public.cards
      where id=pending_request.card_id
        and owner_id=pending_request.user_id;

      card_name:=coalesce(nullif(graded_card.shared_name,''),graded_card.name,'your card');
      card_snapshot:=case when graded_card.id is null then null else jsonb_build_object(
        'id',graded_card.id,
        'owner_id',graded_card.owner_id,
        'name',graded_card.name,
        'shared_name',graded_card.shared_name,
        'element',graded_card.element,
        'secondary_element',graded_card.secondary_element,
        'tertiary_element',graded_card.tertiary_element,
        'rarity',graded_card.rarity,
        'category',graded_card.category,
        'description',graded_card.description,
        'species',graded_card.species,
        'scientific_name',(select animal.scientific_name
          from public.bf_animal_catalog animal
          where animal.id=graded_card.source_catalog_id),
        'art_seed',graded_card.art_seed,
        'power',graded_card.power,
        'image_path',graded_card.image_path,
        'shared_image_path',graded_card.shared_image_path,
        'crop_x',graded_card.crop_x,
        'crop_y',graded_card.crop_y,
        'is_golden',graded_card.is_golden,
        'is_monochrome',graded_card.is_monochrome
      ) end;
      result_payload:=jsonb_build_object(
        'kind','bfa_grade_result',
        'bfa_grade_result',jsonb_build_object(
          'card_id',pending_request.card_id,
          'grade_copy_id',pending_request.grade_copy_id,
          'grade',result_grade,
          'is_regrade',pending_request.is_regrade,
          'card',card_snapshot
        )
      );
      v_message_id:=null;
      insert into public.bf_inbox_messages(
        sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path
      )
      values(
        null,
        'Beast Fusion',
        pending_request.request_id,
        'player',
        pending_request.user_id,
        case when pending_request.is_regrade then 'BFA regrade result ready' else 'BFA grading result ready' end,
        format('BFA assigned %s/10 to %s. The grade is saved on this card copy in your Collection.',result_grade,card_name),
        '[]'::jsonb,
        result_payload,
        '/collection'
      )
      on conflict (target_id,request_id)
        where request_payload->>'kind'='bfa_grade_result'
        do nothing
      returning id into v_message_id;

      if v_message_id is null then
        select id into v_message_id
        from public.bf_inbox_messages
        where target_id=pending_request.user_id
          and request_id=pending_request.request_id
          and request_payload->>'kind'='bfa_grade_result';
      end if;

      if v_message_id is not null then
        insert into public.bf_inbox_recipients(user_id,message_id)
        values(pending_request.user_id,v_message_id)
        on conflict(user_id,message_id) do nothing;
      end if;
      settled_count:=settled_count+1;
    end if;
  end loop;
  return settled_count;
end
$function$;

notify pgrst,'reload schema';
commit;
