begin;

create unique index if not exists bf_inbox_bfa_grade_result_once
  on public.bf_inbox_messages(target_id, request_id)
  where request_payload->>'kind'='bfa_grade_result';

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
  message_id uuid;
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
        'species',graded_card.species,
        'scientific_name',graded_card.scientific_name,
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
      message_id:=null;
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
      returning id into message_id;

      if message_id is null then
        select id into message_id
        from public.bf_inbox_messages
        where target_id=pending_request.user_id
          and request_id=pending_request.request_id
          and request_payload->>'kind'='bfa_grade_result';
      end if;

      if message_id is not null then
        insert into public.bf_inbox_recipients(user_id,message_id)
        values(pending_request.user_id,message_id)
        on conflict(user_id,message_id) do nothing;
      end if;
      settled_count:=settled_count+1;
    end if;
  end loop;
  return settled_count;
end
$function$;

create or replace function public.bf_inbox_list(p_page integer default 0)
returns jsonb
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid:=auth.uid();
  page integer:=greatest(0,least(coalesce(p_page,0),1000000));
begin
  if uid is null then raise exception 'Sign in required'; end if;
  perform public.bf_card_grading_settle_due(uid);
  return jsonb_build_object(
    'page',page,
    'total',(select count(*) from public.bf_inbox_recipients where user_id=uid),
    'unread',(select count(*) from public.bf_inbox_recipients where user_id=uid and read_at is null),
    'unclaimed',(select count(*) from public.bf_inbox_recipients r join public.bf_inbox_messages m on m.id=r.message_id where r.user_id=uid and r.claimed_at is null and jsonb_array_length(m.gifts)>0),
    'messages',(select coalesce(jsonb_agg(x.data order by x.sent_at desc,x.id),'[]') from(
      select m.sent_at,m.id,jsonb_build_object(
        'id',m.id,
        'title',m.title,
        'body',m.body,
        'action_path',m.action_path,
        'sender_name',m.sender_name,
        'gladiator_result',
          case when m.request_payload->>'kind'='gladiator_pit_result'
            and m.request_payload ? 'fighter_a'
            and m.request_payload ? 'fighter_b'
            and m.request_payload ? 'winner_identity'
            then jsonb_build_object(
              'fighter_a',m.request_payload->'fighter_a',
              'fighter_b',m.request_payload->'fighter_b',
              'winner_identity',m.request_payload->>'winner_identity')
            else null end,
        'bfa_grade_result',
          case when m.request_payload->>'kind'='bfa_grade_result'
            and m.request_payload ? 'bfa_grade_result'
            then m.request_payload->'bfa_grade_result'
            else null end,
        'friend_sender_id',case when m.request_payload->>'kind'='friend_message' then m.sender_id else null end,
        'sent_at',m.sent_at,
        'audience',m.audience,
        'read_at',r.read_at,
        'claimed_at',r.claimed_at,
        'rewards',r.rewards,
        'gifts',(select coalesce(jsonb_agg(g.value-'template'),'[]') from jsonb_array_elements(m.gifts)g)
      ) data
      from public.bf_inbox_recipients r
      join public.bf_inbox_messages m on m.id=r.message_id
      where r.user_id=uid
      order by m.sent_at desc,m.id
      limit 20 offset page*20
    )x)
  );
end
$function$;

create or replace function public.bf_inbox_sent(p_page integer default 0)
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  return jsonb_build_object(
    'total',(select count(*) from public.bf_inbox_messages where request_payload->>'kind' is distinct from 'friend_message' and request_payload->>'kind' is distinct from 'bfa_grade_result'),
    'messages',(select coalesce(jsonb_agg(x.data order by x.sent_at desc,x.id),'[]') from(
      select m.sent_at,m.id,jsonb_build_object(
        'id',m.id,
        'title',m.title,
        'body',m.body,
        'sender_name',m.sender_name,
        'audience',m.audience,
        'sent_at',m.sent_at,
        'gifts',(select coalesce(jsonb_agg(g.value-'template'),'[]') from jsonb_array_elements(m.gifts)g),
        'recipients',(select count(*) from public.bf_inbox_recipients where message_id=m.id),
        'read_count',(select count(*) from public.bf_inbox_recipients where message_id=m.id and read_at is not null),
        'claimed_count',(select count(*) from public.bf_inbox_recipients where message_id=m.id and claimed_at is not null)
      ) data
      from public.bf_inbox_messages m
      where m.request_payload->>'kind' is distinct from 'friend_message'
        and m.request_payload->>'kind' is distinct from 'bfa_grade_result'
      order by m.sent_at desc,m.id
      limit 20 offset greatest(0,least(coalesce(p_page,0),1000000))*20
    )x)
  );
end
$function$;

revoke all on function public.bf_card_grading_settle_due(uuid) from public,anon,authenticated;
grant execute on function public.bf_card_grading_settle_due(uuid) to service_role;
revoke all on function public.bf_inbox_list(integer),public.bf_inbox_sent(integer) from public,anon,authenticated;
grant execute on function public.bf_inbox_list(integer),public.bf_inbox_sent(integer) to authenticated;

notify pgrst,'reload schema';
commit;
