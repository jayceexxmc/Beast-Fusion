begin;
set local lock_timeout='5s';

create unique index if not exists bf_inbox_care_completion_notice_once
on public.bf_inbox_messages(target_id,(request_payload->>'notice_id'))
where audience='player'
  and request_payload->>'kind' in('care_decathlon_results','care_exploration_return')
  and request_payload->>'notice_id' is not null;

create or replace function public.bf_care_decathlon_finish_event(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  event_row public.bf_care_decathlon_events;
  payout record;
  inserted_rows integer;
begin
  select * into event_row
  from public.bf_care_decathlon_events
  where id=p_event_id
  for update;
  if not found or event_row.status<>'running' or event_row.ends_at>clock_timestamp() then
    return;
  end if;

  with ranked as (
    select r.id,row_number() over(order by r.performance_score desc,r.lane_number asc)::smallint as placement
    from public.bf_care_decathlon_racers r
    where r.event_id=p_event_id
  )
  update public.bf_care_decathlon_racers r
  set place=ranked.placement,
      medals_awarded=case when r.is_bot then 0 else greatest(10,(11-ranked.placement)*10) end
  from ranked
  where r.id=ranked.id;

  for payout in
    select r.user_id,r.id as racer_id,r.place,r.medals_awarded
    from public.bf_care_decathlon_racers r
    where r.event_id=p_event_id and not r.is_bot
    order by r.user_id,r.id
  loop
    insert into public.bf_care_decathlon_medals(user_id,balance)
    values(payout.user_id,0)
    on conflict(user_id) do nothing;

    insert into public.bf_care_decathlon_medal_ledger(user_id,event_id,racer_id,placement,medals)
    values(payout.user_id,p_event_id,payout.racer_id,payout.place,payout.medals_awarded)
    on conflict(racer_id) do nothing;
    get diagnostics inserted_rows = row_count;
    if inserted_rows>0 then
      update public.bf_care_decathlon_medals
      set balance=balance+payout.medals_awarded,updated_at=clock_timestamp()
      where user_id=payout.user_id;
    end if;
  end loop;

  for payout in
    select r.user_id,
      sum(r.medals_awarded)::integer as total_medals,
      string_agg(
        format('%s placed #%s and earned %s medals.',
          coalesce(nullif(trim(cp.nickname),''),nullif(trim(r.runner_name),''),'Your pet'),
          r.place,r.medals_awarded),
        E'\n' order by r.lane_number
      ) as result_lines
    from public.bf_care_decathlon_racers r
    left join public.bf_companions cp
      on cp.user_id=r.user_id and cp.card_id=r.card_id
    where r.event_id=p_event_id and not r.is_bot
    group by r.user_id
    order by r.user_id
  loop
    with inserted_message as (
      insert into public.bf_inbox_messages(
        request_id,sender_name,audience,target_id,title,body,gifts,request_payload,action_path
      )
      values(
        gen_random_uuid(),'Care Den','player',payout.user_id,'Decathlon results are in',
        format('Your %s Decathlon results are in:%s%s%sTotal medals earned: %s.',
          event_row.sport,E'\n',payout.result_lines,E'\n',payout.total_medals),
        '[]'::jsonb,
        jsonb_build_object(
          'kind','care_decathlon_results',
          'notice_id','decathlon:'||p_event_id::text,
          'event_id',p_event_id,
          'sport',event_row.sport,
          'medal_total',payout.total_medals
        ),
        '/minigames/care'
      )
      on conflict do nothing
      returning id
    )
    insert into public.bf_inbox_recipients(user_id,message_id)
    select payout.user_id,id from inserted_message
    on conflict(user_id,message_id) do nothing;
  end loop;

  update public.bf_care_decathlon_events
  set status='finished',finished_at=clock_timestamp()
  where id=p_event_id and status='running';
end
$function$;

revoke all on function public.bf_care_decathlon_finish_event(uuid) from public, anon, authenticated;

create or replace function public.bf_care_decathlon_process_due_events(p_event_id uuid default null)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  due_event record;
  settled integer:=0;
begin
  for due_event in
    select id
    from public.bf_care_decathlon_events
    where status='running'
      and ends_at<=clock_timestamp()
      and (p_event_id is null or id=p_event_id)
    order by ends_at,id
    limit 50
    for update skip locked
  loop
    perform public.bf_care_decathlon_finish_event(due_event.id);
    if exists(
      select 1 from public.bf_care_decathlon_events
      where id=due_event.id and status='finished'
    ) then
      settled:=settled+1;
    end if;
  end loop;
  return settled;
end
$function$;

revoke all on function public.bf_care_decathlon_process_due_events(uuid) from public, anon, authenticated;
grant execute on function public.bf_care_decathlon_process_due_events(uuid) to service_role;

do $migration$
declare
  body text;
  anchor text:='return jsonb_build_object(''state'',public.bf_care_state(),''event'',event);';
  replacement text:=$replacement$
if p_action='finish_explore' then
  with inserted_message as (
    insert into public.bf_inbox_messages(
      request_id,sender_name,audience,target_id,title,body,gifts,request_payload,action_path
    )
    values(
      req,'Care Den','player',uid,'Your pet is back from exploring',
      format('%s is back from exploring. %s',
        coalesce(
          nullif(trim(pet_state.nickname),''),
          (select coalesce(nullif(trim(c.shared_name),''),nullif(trim(c.name),'')) from public.cards c where c.id=target),
          'Your pet'
        ),
        coalesce(nullif(trim(event->>'message'),''),'Check the Care Den for the trip results.')
      ),
      '[]'::jsonb,
      jsonb_build_object(
        'kind','care_exploration_return',
        'notice_id','exploration:'||task_value
      ),
      '/minigames/care'
    )
    on conflict do nothing
    returning id
  )
  insert into public.bf_inbox_recipients(user_id,message_id)
  select uid,id from inserted_message
  on conflict(user_id,message_id) do nothing;
end if;
return jsonb_build_object('state',public.bf_care_state(),'event',event);
$replacement$;
begin
  body:=pg_get_functiondef('public.bf_care_exploration_action(text,jsonb)'::regprocedure);
  if position('care_exploration_return' in body)>0 then
    if position('Your pet is back from exploring' in body)=0 then
      raise exception 'Care exploration Inbox alert patch is incomplete; inspect the live action before applying';
    end if;
    return;
  end if;
  if (length(body)-length(replace(body,anchor,'')))<>length(anchor) then
    raise exception 'Could not uniquely locate the Care exploration return point; inspect the live action before applying';
  end if;
  body:=replace(body,anchor,replacement);
  execute body||';';
end
$migration$;

notify pgrst,'reload schema';
commit;
