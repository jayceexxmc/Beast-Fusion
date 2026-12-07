begin;
set local lock_timeout='5s';

alter table public.bf_care_decathlon_medal_ledger
  add column if not exists pet_xp_awarded bigint not null default 0
  check (pet_xp_awarded >= 0);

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
  previous_pet_xp bigint;
  updated_pet_xp bigint;
  actual_pet_xp bigint;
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
    select r.user_id,r.card_id,r.id as racer_id,r.place,r.medals_awarded,
      greatest(100,(11-r.place)*100)::integer as pet_xp_base
    from public.bf_care_decathlon_racers r
    where r.event_id=p_event_id and not r.is_bot
    order by r.user_id,r.id
  loop
    insert into public.bf_care_decathlon_medals(user_id,balance)
    values(payout.user_id,0)
    on conflict(user_id) do nothing;

    insert into public.bf_care_decathlon_medal_ledger(
      user_id,event_id,racer_id,placement,medals,pet_xp_awarded
    )
    values(payout.user_id,p_event_id,payout.racer_id,payout.place,payout.medals_awarded,0)
    on conflict(racer_id) do nothing;
    get diagnostics inserted_rows = row_count;
    if inserted_rows>0 then
      update public.bf_care_decathlon_medals
      set balance=balance+payout.medals_awarded,updated_at=clock_timestamp()
      where user_id=payout.user_id;

      select cp.xp into previous_pet_xp
      from public.bf_companions cp
      where cp.user_id=payout.user_id and cp.card_id=payout.card_id
      for update;
      if found then
        update public.bf_companions
        set xp=xp+payout.pet_xp_base
        where user_id=payout.user_id and card_id=payout.card_id
        returning xp into updated_pet_xp;
        actual_pet_xp:=greatest(0,updated_pet_xp-previous_pet_xp);
      else
        actual_pet_xp:=0;
      end if;

      update public.bf_care_decathlon_medal_ledger
      set pet_xp_awarded=actual_pet_xp
      where racer_id=payout.racer_id;
    end if;
  end loop;

  for payout in
    select r.user_id,
      sum(r.medals_awarded)::integer as total_medals,
      sum(coalesce(l.pet_xp_awarded,0))::bigint as total_pet_xp,
      string_agg(
        format('%s placed #%s and earned %s medals and %s Pet XP.',
          coalesce(nullif(trim(cp.nickname),''),nullif(trim(r.runner_name),''),'Your pet'),
          r.place,r.medals_awarded,coalesce(l.pet_xp_awarded,0)),
        E'\n' order by r.lane_number
      ) as result_lines
    from public.bf_care_decathlon_racers r
    left join public.bf_companions cp
      on cp.user_id=r.user_id and cp.card_id=r.card_id
    left join public.bf_care_decathlon_medal_ledger l
      on l.racer_id=r.id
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
        format('Your %s Decathlon results are in:%s%s%sTotal medals earned: %s.%sTotal Pet XP earned: %s.',
          event_row.sport,E'\n',payout.result_lines,E'\n',payout.total_medals,E'\n',payout.total_pet_xp),
        '[]'::jsonb,
        jsonb_build_object(
          'kind','care_decathlon_results',
          'notice_id','decathlon:'||p_event_id::text,
          'event_id',p_event_id,
          'sport',event_row.sport,
          'medal_total',payout.total_medals,
          'pet_xp_total',payout.total_pet_xp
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

do $patch$
declare
  body text;
  anchor text;
  replacement text;
begin
  body:=pg_get_functiondef('public.bf_care_decathlon(text,jsonb)'::regprocedure);

  anchor:=$anchor$'place',scored.place,$anchor$;
  if position(anchor in body)=0
    or length(body)-length(replace(body,anchor,''))<>length(anchor) then
    raise exception 'Could not uniquely locate the Decathlon place field';
  end if;
  replacement:=$replacement$'place',case
        when event_row.status='finished' then scored.place
        else (1+(
          select count(*)
          from scored ahead
          where ahead.progress_value>scored.progress_value
            or (ahead.progress_value=scored.progress_value and ahead.performance_score>scored.performance_score)
            or (ahead.progress_value=scored.progress_value and ahead.performance_score=scored.performance_score and ahead.lane_number<scored.lane_number)
        ))::smallint
      end,$replacement$;
  body:=replace(body,anchor,replacement);

  anchor:=$anchor$'medals_awarded',scored.medals_awarded$anchor$;
  if position(anchor in body)=0
    or length(body)-length(replace(body,anchor,''))<>length(anchor) then
    raise exception 'Could not uniquely locate the Decathlon medal field';
  end if;
  replacement:=$replacement$'medals_awarded',scored.medals_awarded,
      'pet_xp_awarded',coalesce((
        select l.pet_xp_awarded
        from public.bf_care_decathlon_medal_ledger l
        where l.racer_id=scored.id
      ),0)$replacement$;
  body:=replace(body,anchor,replacement);

  execute body||';';
end
$patch$;

notify pgrst,'reload schema';
commit;
