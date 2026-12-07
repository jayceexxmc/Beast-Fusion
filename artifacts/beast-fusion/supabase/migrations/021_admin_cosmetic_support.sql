begin;
alter table public.bf_admin_adjustments drop constraint bf_admin_adjustments_action_check;
alter table public.bf_admin_adjustments add constraint bf_admin_adjustments_action_check
 check(action in('grant_resources','grant_card','grant_cosmetic','rename'));

-- Support copies have a real audit source, not a fabricated exploration.
alter table public.bf_cosmetic_items alter column source_exploration drop not null;
alter table public.bf_cosmetic_items add column source_adjustment uuid references public.bf_admin_adjustments(id);
alter table public.bf_cosmetic_items add constraint bf_cosmetic_items_source_check
 check(num_nonnulls(source_exploration,source_adjustment)=1);
create index bf_cosmetic_items_adjustment on public.bf_cosmetic_items(source_adjustment) where source_adjustment is not null;

alter function public.bf_admin_player_adjust(text,jsonb) rename to bf_admin_player_adjust_base;
revoke all on function public.bf_admin_player_adjust_base(text,jsonb) from public,anon,authenticated;
create function public.bf_admin_player_adjust(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare actor uuid:=auth.uid();target uuid;req uuid;why text;qty integer;
 receipt public.bf_admin_adjustments;cosmetic public.bf_cosmetic_catalog;
 old_state jsonb;new_state jsonb;owned_count integer;item_ids jsonb;
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 if p_action is distinct from 'grant_cosmetic' then
  return public.bf_admin_player_adjust_base(p_action,p_payload);
 end if;
 target:=(p_payload->>'target_id')::uuid;req:=(p_payload->>'request_id')::uuid;
 why:=trim(coalesce(p_payload->>'reason',''));
 if target is null or req is null or length(why) not between 3 and 240 then
  raise exception 'Player, receipt and a 3–240 character reason are required';end if;
 perform pg_advisory_xact_lock(hashtextextended('admin-receipt:'||actor||':'||req,0));
 select * into receipt from public.bf_admin_adjustments where actor_id=actor and request_id=req;
 if receipt.id is not null then
  if receipt.action<>p_action or receipt.payload<>(p_payload-'request_id') then
   raise exception 'This receipt belongs to a different adjustment';end if;
  return jsonb_build_object('player',public.bf_admin_player_summary(target),'adjustment',to_jsonb(receipt),'already_applied',true);
 end if;
 -- Same recipient lock as cosmetic moves. No card assignment is accepted from callers.
 perform 1 from public.profiles where id=target for update;
 if not found then raise exception 'Player not found';end if;
 if coalesce(p_payload->>'quantity','')!~'^[0-9]{1,2}$' then raise exception 'Choose 1 to 99 cosmetic copies';end if;
 qty:=(p_payload->>'quantity')::integer;
 if qty not between 1 and 99 then raise exception 'Choose 1 to 99 cosmetic copies';end if;
 select * into cosmetic from public.bf_cosmetic_catalog where key=p_payload->>'cosmetic_key';
 if cosmetic.key is null then raise exception 'Cosmetic catalog item not found';end if;
 select count(*) into owned_count from public.bf_cosmetic_items where user_id=target and key=cosmetic.key;
 old_state:=jsonb_build_object('cosmetic_key',cosmetic.key,'kind',cosmetic.kind,'name',cosmetic.name,'owned_copies',owned_count);
 insert into public.bf_admin_adjustments(actor_id,actor_username,target_id,request_id,action,reason,payload,"before","after")
 values(actor,(select username from public.profiles where id=actor),target,req,p_action,why,p_payload-'request_id',old_state,'{}')
 returning * into receipt;
 with inserted as (
  insert into public.bf_cosmetic_items(user_id,key,kind,source_adjustment)
  select target,cosmetic.key,cosmetic.kind,receipt.id from generate_series(1,qty)
  returning id
 ) select jsonb_agg(id order by id) into item_ids from inserted;
 new_state:=old_state||jsonb_build_object('owned_copies',owned_count+qty,'granted_item_ids',item_ids);
 update public.bf_admin_adjustments set "after"=new_state where id=receipt.id returning * into receipt;
 return jsonb_build_object('player',public.bf_admin_player_summary(target),'adjustment',to_jsonb(receipt),'already_applied',false);
end $$;
revoke all on function public.bf_admin_player_adjust(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_admin_player_adjust(text,jsonb) to authenticated;

-- Keep the established detail pagination and authorization, adding cosmetic counts.
do $patch$
declare body text;anchor text;
begin
 body:=pg_get_functiondef('public.bf_admin_player_detail(uuid,text,integer)'::regprocedure);
 anchor:=$a$'audit',history);$a$;
 if position(anchor in body)=0 then raise exception 'Unexpected admin detail implementation';end if;
 execute replace(body,anchor,$b$'audit',history,
  'cosmetic_catalog',(select coalesce(jsonb_agg(to_jsonb(c) order by c.kind,c.name),'[]') from public.bf_cosmetic_catalog c),
  'cosmetics',(select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('copies',i.copies,'equipped',i.equipped) order by c.kind,c.name),'[]')
   from (select key,count(*) as copies,count(card_id) as equipped from public.bf_cosmetic_items where user_id=p_uid group by key) i
   join public.bf_cosmetic_catalog c on c.key=i.key));$b$);
end $patch$;
notify pgrst,'reload schema';
commit;
