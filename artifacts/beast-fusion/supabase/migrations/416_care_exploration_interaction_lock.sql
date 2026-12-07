begin;

-- Serialize the eligibility check with exploration start/finish before
-- delegating to the established Care Den action wrappers.
create or replace function public.bf_care_action(p_action text,p_payload jsonb default '{}')
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  target_card uuid;
begin
  if uid is not null and p_action in('feed','feed_slot','clean','battle') then
    perform 1 from public.profiles where id=uid for update;

    if coalesce(p_payload->>'card_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      target_card:=(p_payload->>'card_id')::uuid;
    else
      select card_id into target_card from public.bf_care_active where user_id=uid;
    end if;

    if target_card is not null and exists(
      select 1 from public.bf_care_pet_slots slot
      where slot.user_id=uid and slot.card_id=target_card and slot.exploration is not null
    ) then
      raise exception 'This pet is away exploring and cannot be fed, cleaned, or sparred until it returns';
    end if;
  end if;

  if p_action in('prepare_golden_breed','start_golden_breed','claim_golden_breed') then
    return public.bf_care_golden_breed_action(p_action,p_payload);
  end if;
  return public.bf_care_action_before_golden(p_action,p_payload);
end
$$;

revoke all on function public.bf_care_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_care_action(text,jsonb) to authenticated;

-- A Play button also cannot award a fetch bonus while that session's pet is away.
do $patch$
declare
  body text;
  anchor text:='select * into companion';
  inserted text;
  occurrences integer;
begin
  body:=pg_get_functiondef('public.bf_care_playpen_ball_catch(jsonb)'::regprocedure);
  occurrences:=(length(body)-length(replace(body,anchor,'')))/length(anchor);
  if occurrences<>1 then raise exception 'Unexpected Playpen ball-catch function shape';end if;
  inserted:=$guard$
  if exists(
    select 1 from public.bf_care_pet_slots slot
    where slot.user_id=uid and slot.card_id=session_row.card_id and slot.exploration is not null
  ) then
    raise exception 'This pet is away exploring and cannot play until it returns';
  end if;

  $guard$||anchor;
  execute replace(body,anchor,inserted);
end
$patch$;

notify pgrst,'reload schema';
commit;
