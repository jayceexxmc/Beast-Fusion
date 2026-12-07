alter table public.cards
  add column if not exists custom_rarity_change_used boolean not null default false;

alter table public.bf_card_grading_requests
  add column if not exists requested_rarity text;

do $migration$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid='public.bf_card_grading_requests'::regclass
      and conname='bf_card_grading_requests_requested_rarity_check'
  ) then
    alter table public.bf_card_grading_requests
      add constraint bf_card_grading_requests_requested_rarity_check
      check (
        requested_rarity is null
        or requested_rarity in ('common','uncommon','rare','epic','legendary','mythical')
      );
  end if;
end
$migration$;

create or replace function public.bf_card_grade_submit_with_rarity(
  p_card uuid,
  p_request uuid,
  p_regrade_copy uuid,
  p_expedite boolean,
  p_new_rarity text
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
  result jsonb;
begin
  if uid is null or p_card is null or p_request is null then
    raise exception 'Sign in and try grading this card again';
  end if;
  p_expedite:=coalesce(p_expedite,false);

  perform pg_advisory_xact_lock(hashtextextended('card-grade:'||uid::text||':'||p_request::text,0));

  select * into prior
  from public.bf_card_grading_requests
  where user_id=uid and request_id=p_request;
  if found then
    if prior.card_id<>p_card then
      raise exception 'This grading request was already used for another card';
    end if;
    if prior.requested_rarity is distinct from p_new_rarity then
      raise exception 'This grading request was already used with a different rarity choice';
    end if;
    result:=public.bf_card_grade_submit(p_card,p_request,p_regrade_copy,p_expedite);
    return result||jsonb_build_object(
      'rarity_changed',prior.requested_rarity is not null,
      'new_rarity',prior.requested_rarity
    );
  end if;

  if p_new_rarity is not null then
    if p_regrade_copy is not null then
      raise exception 'A custom card rarity can only be changed before its first grading';
    end if;
    if p_new_rarity not in ('common','uncommon','rare','epic','legendary','mythical') then
      raise exception 'Choose a standard rarity for this custom card';
    end if;

    -- Keep the same profile-before-card lock order as the grading RPC. The
    -- rarity change and grading submission then succeed or roll back together.
    perform 1 from public.profiles where id=uid for update;
    if not found then raise exception 'Player account not found'; end if;
    select * into card
    from public.cards
    where id=p_card and owner_id=uid
    for update;
    if card.id is null then raise exception 'You no longer own this card'; end if;

    if not exists (
      select 1
      from unnest(public.bf_custom_card_owned_ids()) as owned(card_id)
      where owned.card_id=p_card
    ) then
      raise exception 'Only your own custom cards can use this one-time rarity change';
    end if;
    if card.custom_rarity_change_used then
      raise exception 'This custom card has already used its one-time rarity change';
    end if;
    if exists (
      select 1
      from public.bf_card_grades grade_copy
      where grade_copy.card_id=p_card and grade_copy.owner_id=uid
    ) then
      raise exception 'A custom card rarity can only be changed before grading starts';
    end if;
    if card.rarity=p_new_rarity then
      raise exception 'Choose a rarity different from the card’s current rarity';
    end if;

    update public.cards
    set rarity=p_new_rarity,
        custom_rarity_change_used=true
    where id=p_card and owner_id=uid and custom_rarity_change_used=false
    returning * into card;
    if not found then
      raise exception 'This custom card has already used its one-time rarity change';
    end if;
    if card.rarity is distinct from p_new_rarity then
      raise exception 'This card cannot use the selected rarity';
    end if;
  end if;

  result:=public.bf_card_grade_submit(p_card,p_request,p_regrade_copy,p_expedite);
  update public.bf_card_grading_requests
  set requested_rarity=p_new_rarity
  where user_id=uid and request_id=p_request and card_id=p_card;
  if not found then raise exception 'The grading request could not be saved'; end if;

  return result||jsonb_build_object(
    'rarity_changed',p_new_rarity is not null,
    'new_rarity',p_new_rarity
  );
end
$function$;

revoke all on function public.bf_card_grade_submit_with_rarity(uuid,uuid,uuid,boolean,text) from public,anon;
grant execute on function public.bf_card_grade_submit_with_rarity(uuid,uuid,uuid,boolean,text) to authenticated;
