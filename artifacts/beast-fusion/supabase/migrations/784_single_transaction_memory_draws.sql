begin;
-- Keep the successful existing receipt/bonus settlement. Mint each selected card
-- on one pinned transaction, then let that settlement consume the saved batch.
do $$
declare definition text:=pg_get_functiondef('public.bf_grant_crate_cards(uuid,text)'::regprocedure);
  anchor text:=' cfg:=public.bf_crate_config(p_key);';
  replacement text:=$patch$ if nullif(current_setting('bf.catalog_memory',true),'')::jsonb->>'mode'='commit' then
  if nullif(current_setting('bf.catalog_memory',true),'')::jsonb->>'user_id'<>p_user::text
    or nullif(current_setting('bf.catalog_memory',true),'')::jsonb->>'key'<>p_key
    or current_setting('bf.catalog_batch_consumed',true)='true' then
    raise exception 'Invalid preselected reward batch';
  end if;
  perform set_config('bf.catalog_batch_consumed','true',true);
  perform set_config('bf.crate_preload_seed',current_setting('bf.catalog_batch_seed',true),true);
  perform set_config('bf.crate_preload_rng_counter',current_setting('bf.catalog_batch_counter',true),true);
  return current_setting('bf.catalog_batch_cards',true)::jsonb;
 end if;
 cfg:=public.bf_crate_config(p_key);$patch$;
begin
  if position(replacement in definition)>0 then null;
  elsif position(anchor in definition)>0 then execute replace(definition,anchor,replacement);
  else raise exception 'Unexpected grant definition';end if;
end $$;

create or replace function public.bf_catalog_memory_begin_mint(
  p_user uuid,p_request uuid,p_key text,p_offer jsonb,p_default_seed text,p_first_intent jsonb
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare before_xp bigint; first_counter bigint;
begin
  if p_user is distinct from auth.uid() or p_first_intent->>'key' is distinct from p_key then
    raise exception 'Invalid catalog mint context';
  end if;
  select total_xp into before_xp from public.profiles where id=p_user for update;
  first_counter:=(p_first_intent->>'counter')::bigint-
    case when (p_offer->>'guaranteed_duplicate_cards')::integer+
      (p_offer->>'guaranteed_new_cards')::integer<1 then 1 else 0 end;
  if first_counter<0 then raise exception 'Invalid catalog random stream';end if;
  perform set_config('bf.catalog_memory',jsonb_build_object('user_id',p_user,'request',p_request,
    'key',p_key,'offer',p_offer,'full_offer',p_offer,'choices','[]'::jsonb,
    'seed',p_default_seed,'mode','mint')::text,true);
  perform set_config('bf.catalog_batch_cards','[]',true);
  perform set_config('bf.catalog_batch_before_xp',coalesce(before_xp,0)::text,true);
  perform set_config('bf.catalog_batch_consumed','false',true);
  perform set_config('bf.crate_preload_seed',p_first_intent->>'seed',true);
  perform set_config('bf.crate_preload_rng_counter',first_counter::text,true);
end $$;
revoke all on function public.bf_catalog_memory_begin_mint(uuid,uuid,text,jsonb,text,jsonb)
  from public,anon,authenticated;
grant execute on function public.bf_catalog_memory_begin_mint(uuid,uuid,text,jsonb,text,jsonb) to service_role;

create or replace function public.bf_catalog_memory_next_intent(p_index integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare context jsonb:=current_setting('bf.catalog_memory',true)::jsonb;
  offer jsonb:=context->'full_offer'; duplicate boolean; use_rarity boolean;
  before_counter text:=current_setting('bf.crate_preload_rng_counter',true);
  detail text;
begin
  perform set_config('bf.catalog_draw_slot','0',true);
  perform set_config('bf.catalog_memory',jsonb_set(context,'{choices}','[]'::jsonb)::text,true);
  duplicate:=p_index<=(offer->>'guaranteed_duplicate_cards')::integer
    or(p_index>(offer->>'guaranteed_duplicate_cards')::integer+(offer->>'guaranteed_new_cards')::integer
      and public.bf_random_int(100)<(offer->>'duplicate_chance')::integer);
  select key=any(array['wild','air','earth','water','enchanted','mythic']) and rarity_weights is not null
    into use_rarity from public.bf_crate_types where key=context->>'key';
  begin
    perform * from public.bf_catalog_memory_pack_pick(
      (context->>'user_id')::uuid,context->>'key',duplicate,use_rarity);
    raise exception 'Expected an unselected catalog draw';
  exception when sqlstate 'PBC01' then
    get stacked diagnostics detail=pg_exception_detail;
  end;
  perform set_config('bf.crate_preload_rng_counter',before_counter,true);
  return detail::jsonb;
end $$;
revoke all on function public.bf_catalog_memory_next_intent(integer) from public,anon,authenticated;

create or replace function public.bf_catalog_memory_mint(p_index integer,p_choice jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare context jsonb:=current_setting('bf.catalog_memory',true)::jsonb;
  offer jsonb:=context->'full_offer'; single_offer jsonb; cards jsonb; batch jsonb;
  next_intent jsonb;
begin
  batch:=current_setting('bf.catalog_batch_cards',true)::jsonb;
  if context->>'mode'<>'mint' or (context->>'user_id')::uuid is distinct from auth.uid()
    or p_index<>jsonb_array_length(batch)+1 or p_index>(offer->>'card_count')::integer then
    raise exception 'Invalid catalog draw sequence';
  end if;
  single_offer:=offer||jsonb_build_object('card_count',1,
    'guaranteed_duplicate_cards',case when p_index<=(offer->>'guaranteed_duplicate_cards')::integer then 1 else 0 end,
    'guaranteed_new_cards',case when p_index>(offer->>'guaranteed_duplicate_cards')::integer
      and p_index<=(offer->>'guaranteed_duplicate_cards')::integer+(offer->>'guaranteed_new_cards')::integer then 1 else 0 end);
  context:=context||jsonb_build_object('offer',single_offer,'choices',jsonb_build_array(p_choice));
  perform set_config('bf.catalog_memory',context::text,true);
  perform set_config('bf.catalog_draw_slot','0',true);
  cards:=public.bf_grant_crate_cards((context->>'user_id')::uuid,context->>'key');
  if jsonb_array_length(cards)<>1 then raise exception 'Invalid selected card count';end if;
  perform set_config('bf.catalog_batch_cards',(batch||cards)::text,true);
  perform set_config('bf.catalog_batch_seed',current_setting('bf.crate_preload_seed',true),true);
  perform set_config('bf.catalog_batch_counter',current_setting('bf.crate_preload_rng_counter',true),true);
  if p_index<(offer->>'card_count')::integer then next_intent:=public.bf_catalog_memory_next_intent(p_index+1);end if;
  return jsonb_build_object('next_intent',next_intent);
end $$;
revoke all on function public.bf_catalog_memory_mint(integer,jsonb) from public,anon,authenticated;
grant execute on function public.bf_catalog_memory_mint(integer,jsonb) to service_role;

create or replace function public.bf_catalog_memory_commit(p_revision bigint)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare context jsonb:=current_setting('bf.catalog_memory',true)::jsonb;
  offer jsonb:=context->'full_offer'; batch jsonb:=current_setting('bf.catalog_batch_cards',true)::jsonb;
  uid uuid:=(context->>'user_id')::uuid; request uuid:=(context->>'request')::uuid;
  result jsonb; account_xp bigint;
begin
  if context->>'mode'<>'mint' or uid is distinct from auth.uid()
    or jsonb_array_length(batch)<>(offer->>'card_count')::integer then
    raise exception 'Incomplete selected reward batch';
  end if;
  if p_revision is distinct from(select revision from public.bf_catalog_memory_revision where singleton) then
    raise sqlstate 'PBC02' using message='Reward catalog changed';
  end if;
  context:=context||jsonb_build_object('offer',offer,'mode','commit');
  perform set_config('bf.catalog_memory',context::text,true);
  perform set_config('bf.crate_preload_seed',context->>'seed',true);
  perform set_config('bf.crate_preload_rng_counter','0',true);
  result:=public.bf_open_crate_inventory_item(request,context->>'key',false);
  if coalesce((result#>>'{change,already_applied}')::boolean,false)
    or current_setting('bf.catalog_batch_consumed',true)<>'true' then
    raise exception 'Selected reward batch was not consumed';
  end if;
  select greatest(total_xp-current_setting('bf.catalog_batch_before_xp',true)::bigint,0)
    into account_xp from public.profiles where id=uid;
  result:=jsonb_set(result,'{opening,account_xp}',to_jsonb(account_xp));
  result:=jsonb_set(result,'{openings,0,account_xp}',to_jsonb(account_xp));
  update public.bf_crate_inventory_opens set openings=jsonb_build_array(result->'opening')
    where user_id=uid and request_id=request;
  return result;
end $$;
revoke all on function public.bf_catalog_memory_commit(bigint) from public,anon,authenticated;
grant execute on function public.bf_catalog_memory_commit(bigint) to service_role;
notify pgrst,'reload schema';
commit;
