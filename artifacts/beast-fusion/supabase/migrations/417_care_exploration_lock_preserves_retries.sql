begin;

-- Let established action receipts replay before enforcing the new exploration
-- lock, so a response lost before a pet left cannot turn into a false failure.
create or replace function public.bf_care_action(p_action text,p_payload jsonb default '{}')
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  target_card uuid;
  request_uuid uuid;
  receipt_exists boolean:=false;
begin
  if uid is not null and p_action in('feed','feed_slot','clean','battle') then
    if coalesce(p_payload->>'request_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      request_uuid:=(p_payload->>'request_id')::uuid;
      select exists(
        select 1 from public.bf_care_receipts receipt
        where receipt.user_id=uid and receipt.request_id=request_uuid
      ) into receipt_exists;
      if receipt_exists then
        return public.bf_care_action_before_golden(p_action,p_payload);
      end if;
    end if;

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

notify pgrst,'reload schema';
commit;
