begin;

alter table public.bf_admin_adjustments
  drop constraint bf_admin_adjustments_action_check;
alter table public.bf_admin_adjustments
  add constraint bf_admin_adjustments_action_check
  check (action in (
    'grant_resources','remove_resources','grant_card','grant_cosmetic','rename',
    'grant_coin_shields','grant_avatar_cosmetic','grant_username_effect'
  ));

-- Keep every existing support action on the established implementation. Only
-- resource removal uses this narrowly scoped, audited branch.
alter function public.bf_admin_player_adjust(text,jsonb)
  rename to bf_admin_player_adjust_before_resource_removal;
revoke all on function public.bf_admin_player_adjust_before_resource_removal(text,jsonb)
  from public,anon,authenticated;

create function public.bf_admin_player_adjust(p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  actor uuid:=auth.uid();
  target uuid;
  req uuid;
  why text;
  coin_amount integer;
  food_amount integer;
  cell_amount integer;
  old_state jsonb;
  new_state jsonb;
  receipt public.bf_admin_adjustments;
  updated integer;
begin
  if p_action is distinct from 'remove_resources' then
    return public.bf_admin_player_adjust_before_resource_removal(p_action,p_payload);
  end if;
  if not public.bf_is_admin() then raise exception 'Administrator access required';end if;

  target:=(p_payload->>'target_id')::uuid;
  req:=(p_payload->>'request_id')::uuid;
  why:=trim(coalesce(p_payload->>'reason',''));
  if target is null or req is null or length(why) not between 3 and 240 then
    raise exception 'Player, receipt and a 3–240 character reason are required';
  end if;
  if coalesce(p_payload->>'coins','0') !~ '^[0-9]{1,7}$'
    or coalesce(p_payload->>'food','0') !~ '^[0-9]{1,6}$'
    or coalesce(p_payload->>'fusion_cells','0') !~ '^[0-9]{1,6}$' then
    raise exception 'Resource removals must be whole nonnegative numbers';
  end if;
  coin_amount:=coalesce((p_payload->>'coins')::integer,0);
  food_amount:=coalesce((p_payload->>'food')::integer,0);
  cell_amount:=coalesce((p_payload->>'fusion_cells')::integer,0);
  if coin_amount>1000000 or food_amount>100000 or cell_amount>100000 then
    raise exception 'Maximum removal is 1,000,000 coins or 100,000 food/cells per adjustment';
  end if;
  if coin_amount+food_amount+cell_amount=0 then
    raise exception 'Remove at least one resource';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('admin-receipt:'||actor||':'||req,0));
  select * into receipt
    from public.bf_admin_adjustments
    where actor_id=actor and request_id=req;
  if receipt.id is not null then
    if receipt.action<>'remove_resources' or receipt.payload<>(p_payload-'request_id') then
      raise exception 'This receipt belongs to a different adjustment';
    end if;
    return jsonb_build_object(
      'player',public.bf_admin_player_summary(target),
      'adjustment',to_jsonb(receipt),
      'already_applied',true
    );
  end if;
  if not exists(select 1 from public.profiles where id=target) then
    raise exception 'Player not found';
  end if;

  -- Match the wallet lock order used by game economy actions. This serializes
  -- removals against concurrent coin, food and Fusion Cell spending.
  perform pg_advisory_xact_lock(hashtextextended('economy:'||target,0));
  insert into public.bf_wallets(user_id) values(target) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id=target for update;
  insert into public.bf_care_wallets(user_id) values(target) on conflict do nothing;
  perform 1 from public.bf_care_wallets where user_id=target for update;
  old_state:=public.bf_admin_player_summary(target);

  if coin_amount>(old_state->>'coins')::bigint
    or food_amount>(old_state->>'food')::integer
    or cell_amount>(old_state->>'fusion_cells')::integer then
    raise exception 'Cannot remove more than the player''s available balance';
  end if;

  insert into public.bf_admin_adjustments(
    actor_id,actor_username,target_id,request_id,action,reason,payload,"before","after"
  ) values(
    actor,(select username from public.profiles where id=actor),target,req,
    'remove_resources',why,p_payload-'request_id',old_state,'{}'::jsonb
  ) returning * into receipt;

  if coin_amount>0 then
    insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(
      target,'admin-remove:'||actor::text||':'||req::text,'admin',-coin_amount,
      jsonb_build_object('admin_id',actor,'reason',why,'adjustment_id',receipt.id,'resource_removal',true)
    );
    update public.bf_wallets
      set balance=balance-coin_amount,updated_at=clock_timestamp()
      where user_id=target and balance>=coin_amount;
    get diagnostics updated=row_count;
    if updated<>1 then raise exception 'Cannot remove more coins than the player currently owns';end if;
  end if;

  if food_amount>0 or cell_amount>0 then
    update public.bf_care_wallets
      set food=food-food_amount,fusion_cells=fusion_cells-cell_amount
      where user_id=target and food>=food_amount and fusion_cells>=cell_amount;
    get diagnostics updated=row_count;
    if updated<>1 then raise exception 'Cannot remove more food or Fusion Cells than the player currently owns';end if;
  end if;

  new_state:=public.bf_admin_player_summary(target);
  update public.bf_admin_adjustments set "after"=new_state
    where id=receipt.id returning * into receipt;
  return jsonb_build_object(
    'player',new_state,
    'adjustment',to_jsonb(receipt),
    'already_applied',false
  );
end $$;

revoke all on function public.bf_admin_player_adjust(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_admin_player_adjust(text,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
