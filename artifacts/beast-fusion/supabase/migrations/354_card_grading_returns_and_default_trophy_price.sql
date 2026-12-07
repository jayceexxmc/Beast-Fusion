alter table public.bf_card_grades
  alter column grade drop not null,
  add column if not exists grade_status text not null default 'graded',
  add column if not exists result_due_at timestamptz,
  add column if not exists pending_regrade boolean not null default false,
  add column if not exists regrade_count smallint not null default 0;

alter table public.bf_card_grading_requests
  alter column grade drop not null,
  add column if not exists status text not null default 'complete',
  add column if not exists result_due_at timestamptz,
  add column if not exists is_regrade boolean not null default false,
  add column if not exists expedited boolean not null default false,
  add column if not exists coins_spent integer not null default 5000;

alter table public.bf_card_grades
  add constraint bf_card_grades_status_check
    check (grade_status in ('pending','graded')),
  add constraint bf_card_grades_regrade_count_check
    check (regrade_count between 0 and 1),
  add constraint bf_card_grades_pending_state_check
    check (
      (grade_status='pending' and result_due_at is not null)
      or (grade_status='graded' and result_due_at is null)
    ),
  add constraint bf_card_grades_pending_regrade_check
    check (not pending_regrade or (grade_status='pending' and grade is not null and regrade_count=1));

alter table public.bf_card_grading_requests
  add constraint bf_card_grading_requests_status_check
    check (status in ('pending','complete')),
  add constraint bf_card_grading_requests_due_check
    check (
      (status='pending' and result_due_at is not null)
      or (status='complete' and result_due_at is null)
    ),
  add constraint bf_card_grading_requests_coins_check
    check (coins_spent in (1000,2000,5000));

create index if not exists bf_card_grading_requests_due
  on public.bf_card_grading_requests(result_due_at)
  where status='pending';

create or replace function public.bf_card_grading_settle_due(p_user uuid)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  pending_request public.bf_card_grading_requests;
  result_grade smallint;
  settled_count integer := 0;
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
      settled_count:=settled_count+1;
    end if;
  end loop;
  return settled_count;
end
$function$;

create or replace function public.bf_card_grading_state()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid:=auth.uid();
  result jsonb;
begin
  if uid is null then raise exception 'Sign in to view graded cards'; end if;
  perform public.bf_card_grading_settle_due(uid);
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',grade_copy.id,
    'card_id',grade_copy.card_id,
    'grade',grade_copy.grade,
    'grade_status',grade_copy.grade_status,
    'result_due_at',grade_copy.result_due_at,
    'pending_regrade',grade_copy.pending_regrade,
    'regrade_count',grade_copy.regrade_count,
    'created_at',grade_copy.created_at,
    'in_trade',grade_copy.trade_escrow_id is not null
  ) order by grade_copy.created_at desc,grade_copy.id),'[]'::jsonb)
  into result
  from public.bf_card_grades grade_copy
  join public.cards card on card.id=grade_copy.card_id and card.owner_id=uid
  where grade_copy.owner_id=uid;
  return result;
end
$function$;

create or replace function public.bf_card_grade_submit(
  p_card uuid,
  p_request uuid,
  p_regrade_copy uuid default null,
  p_expedite boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid:=auth.uid();
  card public.cards;
  prior public.bf_card_grading_requests;
  target public.bf_card_grades;
  saved public.bf_card_grading_requests;
  grade_copy_id uuid;
  charge integer;
  due_at timestamptz;
  result_status text;
begin
  if uid is null or p_card is null or p_request is null then
    raise exception 'Sign in and try grading this card again';
  end if;
  p_expedite:=coalesce(p_expedite,false);

  perform pg_advisory_xact_lock(hashtextextended('card-grade:'||uid::text||':'||p_request::text,0));
  perform public.bf_card_grading_settle_due(uid);
  select * into prior
  from public.bf_card_grading_requests
  where user_id=uid and request_id=p_request;
  if found then
    if prior.card_id<>p_card then
      raise exception 'This grading request was already used for another card';
    end if;
    if prior.is_regrade is distinct from (p_regrade_copy is not null)
      or (prior.is_regrade and prior.grade_copy_id is distinct from p_regrade_copy)
      or prior.expedited is distinct from p_expedite then
      raise exception 'This grading request was already used for a different action';
    end if;
    return jsonb_build_object(
      'card_id',prior.card_id,
      'grade_copy_id',prior.grade_copy_id,
      'grade',prior.grade,
      'status',prior.status,
      'result_due_at',prior.result_due_at,
      'regrade',prior.is_regrade,
      'expedited',prior.expedited,
      'coins_spent',prior.coins_spent,
      'already_applied',true
    );
  end if;

  perform 1 from public.profiles where id=uid for update;
  if not found then raise exception 'Player account not found'; end if;
  select * into card from public.cards where id=p_card and owner_id=uid for update;
  if card.id is null then raise exception 'You no longer own this card'; end if;

  if p_regrade_copy is null then
    if card.copies-(
      select count(*)::integer
      from public.bf_card_grades grade_copy
      where grade_copy.card_id=card.id and grade_copy.owner_id=uid
    )<1 then
      raise exception 'There are no ungraded copies of this card left';
    end if;
  else
    select * into target
    from public.bf_card_grades
    where id=p_regrade_copy and card_id=card.id and owner_id=uid
    for update;
    if target.id is null then raise exception 'This graded copy is no longer available'; end if;
    if target.trade_escrow_id is not null then raise exception 'A card in a trade cannot be regraded'; end if;
    if target.grade_status='pending' then raise exception 'BFA is already working on this copy'; end if;
    if target.grade is null then raise exception 'This copy does not have a completed BFA grade'; end if;
    if target.regrade_count>=1 then raise exception 'This copy has already used its one regrade attempt'; end if;
  end if;

  charge:=1000+case when p_expedite then 1000 else 0 end;
  due_at:=case when p_expedite then clock_timestamp() else clock_timestamp()+interval '24 hours' end;
  update public.bf_wallets
  set balance=balance-charge,updated_at=clock_timestamp()
  where user_id=uid and balance>=charge;
  if not found then
    if not exists(select 1 from public.bf_wallets where user_id=uid) then
      raise exception 'Your coin wallet is unavailable. Refresh and try again.';
    end if;
    if p_expedite then
      raise exception 'Grading with an immediate result costs 2,000 coins. Your balance is too low.';
    end if;
    raise exception 'BFA grading costs 1,000 coins. Your balance is too low.';
  end if;

  if p_regrade_copy is null then
    insert into public.bf_card_grades(card_id,owner_id,grade,grade_status,result_due_at,pending_regrade,regrade_count)
    values(card.id,uid,null,'pending',due_at,false,0)
    returning id into grade_copy_id;
  else
    grade_copy_id:=target.id;
    update public.bf_card_grades
    set grade_status='pending',
        result_due_at=due_at,
        pending_regrade=true,
        regrade_count=regrade_count+1
    where id=target.id and grade_status='graded' and regrade_count=0 and trade_escrow_id is null;
    if not found then raise exception 'This copy is not available for its one-time regrade'; end if;
  end if;

  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
  values(uid,'card-grade:'||p_request::text,'market',-charge,jsonb_build_object(
    'activity',case when p_regrade_copy is null then 'card_grading' else 'card_regrading' end,
    'card_id',card.id,
    'grade_copy_id',grade_copy_id,
    'regrade',p_regrade_copy is not null,
    'expedited',p_expedite,
    'coins_spent',charge
  ));

  insert into public.bf_card_grading_requests(
    user_id,request_id,card_id,grade_copy_id,grade,status,result_due_at,is_regrade,expedited,coins_spent
  )
  values(uid,p_request,card.id,grade_copy_id,null,'pending',due_at,p_regrade_copy is not null,p_expedite,charge);

  if p_expedite then perform public.bf_card_grading_settle_due(uid); end if;
  select * into saved from public.bf_card_grading_requests
  where user_id=uid and request_id=p_request;
  result_status:=saved.status;
  return jsonb_build_object(
    'card_id',saved.card_id,
    'grade_copy_id',saved.grade_copy_id,
    'grade',saved.grade,
    'status',result_status,
    'result_due_at',saved.result_due_at,
    'regrade',saved.is_regrade,
    'expedited',saved.expedited,
    'coins_spent',saved.coins_spent,
    'already_applied',false
  );
end
$function$;

create or replace function public.bf_card_grade(p_card uuid,p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  return public.bf_card_grade_submit(p_card,p_request,null,false);
end
$function$;

revoke all on function public.bf_card_grading_settle_due(uuid) from public,anon,authenticated;
revoke all on function public.bf_card_grading_state() from public,anon;
revoke all on function public.bf_card_grade_submit(uuid,uuid,uuid,boolean) from public,anon;
revoke all on function public.bf_card_grade(uuid,uuid) from public,anon;
grant execute on function public.bf_card_grading_state() to authenticated;
grant execute on function public.bf_card_grade_submit(uuid,uuid,uuid,boolean) to authenticated;
grant execute on function public.bf_card_grade(uuid,uuid) to authenticated;

do $migration$
declare
  definition text;
  original text;
  replacement text;
begin
  definition:=pg_get_functiondef('public.bf_trade_market_state_unchecked()'::regprocedure);
  original:='where grade_copy.owner_id=uid and grade_copy.trade_escrow_id is null';
  replacement:='where grade_copy.owner_id=uid and grade_copy.trade_escrow_id is null and grade_copy.grade_status=''graded''';
  if position(original in definition)=0 then
    raise exception 'BFA grading update: market graded-card filter changed';
  end if;
  definition:=replace(definition,original,replacement);
  execute definition;

  definition:=pg_get_functiondef('public.bf_trade_hold_bundle(uuid,jsonb,uuid,uuid,boolean)'::regprocedure);
  original:='where id=v_id and owner_id=uid and trade_escrow_id is null for update;';
  replacement:='where id=v_id and owner_id=uid and trade_escrow_id is null and grade_status=''graded'' for update;';
  if position(original in definition)=0 then
    raise exception 'BFA grading update: trade hold grade-copy lookup changed';
  end if;
  definition:=replace(definition,original,replacement);
  execute definition;
end
$migration$;

update public.bf_trophy_machines
set roll_cost=2000,updated_at=clock_timestamp()
where lower(name)='trophy machine' and roll_cost=10000;
