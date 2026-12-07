begin;
create or replace function public.bf_pet_pills_use(p_card uuid,p_quantity integer,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();cp public.bf_companions;receipt public.bf_pet_pill_receipts;r jsonb;n integer;
begin
  if uid is null then raise exception 'Sign in required';end if;
  if p_request is null then raise exception 'Request identity required';end if;
  if p_quantity is null or p_quantity<1 or p_quantity>100000 then raise exception 'Choose a whole quantity between 1 and 100000';end if;
  perform 1 from public.profiles where id=uid for update;
  select * into receipt from public.bf_pet_pill_receipts where user_id=uid and request_id=p_request;
  if found then
    if receipt.card_id<>p_card or coalesce((receipt.result->>'quantity')::integer,1)<>p_quantity then
      raise exception 'Pill retry must use the same pet and quantity';
    end if;
    return receipt.result||'{"already_applied":true}';
  end if;
  perform public.bf_care_tick();
  select p.* into cp from public.bf_companions p join public.cards c on c.id=p.card_id and c.owner_id=uid and c.copies>0
    where p.card_id=p_card and p.user_id=uid for update of p;
  if cp.card_id is null then raise exception 'Choose an owned Care Den pet';end if;
  if cp.level+p_quantity>100000 then raise exception 'This quantity would exceed the pet level limit';end if;
  update public.bf_care_wallets set pet_pills=pet_pills-p_quantity
    where user_id=uid and pet_pills>=p_quantity returning pet_pills into n;
  if not found then raise exception 'Not enough Pet Pills available';end if;
  update public.bf_companions set level=level+p_quantity where card_id=p_card;
  r:=jsonb_build_object('level',cp.level+p_quantity,'xp',cp.xp,'pet_pills',n,'quantity',p_quantity);
  insert into public.bf_pet_pill_receipts values(uid,p_request,p_card,r);
  return r;
end $$;
-- Preserve the existing one-pill API for older clients.
create or replace function public.bf_pet_pill_use(p_card uuid,p_request uuid) returns jsonb
language sql security definer set search_path=public,pg_temp as $$
  select public.bf_pet_pills_use(p_card,1,p_request);
$$;
revoke all on function public.bf_pet_pills_use(uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.bf_pet_pills_use(uuid,integer,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
