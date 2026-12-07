begin;
insert into auth.users(id,email,raw_user_meta_data) values
 ('a1000000-0000-0000-0000-000000000001','cosmetic-admin@game.test','{"username":"CosmeticSupportAdmin"}'),
 ('a1000000-0000-0000-0000-000000000002','cosmetic-player@game.test','{"username":"CosmeticSupportPlayer"}'),
 ('a1000000-0000-0000-0000-000000000003','cosmetic-other@game.test','{"username":"CosmeticSupportOther"}');
select public.bf_admin_grant('a1000000-0000-0000-0000-000000000001');
do $test$
declare a uuid:='a1000000-0000-0000-0000-000000000001';u uuid:='a1000000-0000-0000-0000-000000000002';
 v uuid:='a1000000-0000-0000-0000-000000000003';p jsonb;r jsonb;state jsonb;cards_before jsonb;
 equipped public.bf_cosmetic_items;receipt uuid;invalid jsonb;
begin
 p:=jsonb_build_object('target_id',u,'request_id',gen_random_uuid(),'reason','Restore lost Galaxy copies','cosmetic_key','galaxy','quantity',3);
 perform set_config('request.jwt.claim.sub',u::text,true);
 begin perform public.bf_admin_player_adjust('grant_cosmetic',p);raise exception 'Non-admin accepted';
 exception when raise_exception then assert sqlerrm='Administrator access required';end;
 perform set_config('request.jwt.claim.sub',a::text,true);
 foreach invalid in array array['0'::jsonb,'-1'::jsonb,'1.5'::jsonb,'100'::jsonb,'null'::jsonb,'""'::jsonb] loop
  begin perform public.bf_admin_player_adjust('grant_cosmetic',p||jsonb_build_object('quantity',invalid));raise exception 'Invalid quantity accepted';
  exception when raise_exception then assert sqlerrm='Choose 1 to 99 cosmetic copies';end;
 end loop;
 begin perform public.bf_admin_player_adjust('grant_cosmetic',p||'{"reason":" "}');raise exception 'Blank reason accepted';
 exception when raise_exception then assert sqlerrm like 'Player, receipt%';end;
 begin perform public.bf_admin_player_adjust('grant_cosmetic',p||'{"cosmetic_key":"not-real"}');raise exception 'Unknown catalog key accepted';
 exception when raise_exception then assert sqlerrm='Cosmetic catalog item not found';end;
 begin perform public.bf_admin_player_adjust('grant_cosmetic',p||jsonb_build_object('target_id',gen_random_uuid()));raise exception 'Unknown player accepted';
 exception when raise_exception then assert sqlerrm='Player not found';end;
 assert not exists(select 1 from public.bf_admin_adjustments where target_id=u);
 insert into public.bf_cosmetic_items(user_id,key,kind,card_id,source_exploration)
 select u,'galaxy','border',id,gen_random_uuid() from public.cards where owner_id=u limit 1 returning * into equipped;
 state:=public.bf_admin_player_summary(u);
 select jsonb_agg(to_jsonb(c) order by id) into cards_before from public.cards c;
 -- Even an injected card ID belonging to another player cannot equip or overwrite anything.
 p:=p||jsonb_build_object('card_id',(select id from public.cards where owner_id=v limit 1));
 r:=public.bf_admin_player_adjust('grant_cosmetic',p);
 receipt:=(r->'adjustment'->>'id')::uuid;
 assert not(r->>'already_applied')::boolean;
 assert r->'player'=state;
 assert(select count(*)=4 from public.bf_cosmetic_items where user_id=u and key='galaxy');
 assert(select count(*)=3 and count(card_id)=0 from public.bf_cosmetic_items where source_adjustment=receipt and user_id=u);
 assert(select to_jsonb(i)=to_jsonb(equipped) from public.bf_cosmetic_items i where id=equipped.id);
 assert(select jsonb_agg(to_jsonb(c) order by id)=cards_before from public.cards c);
 assert(select actor_id=a and target_id=u and reason='Restore lost Galaxy copies' and payload=p-'request_id'
  and ("before"->>'owned_copies')::integer=1 and ("after"->>'owned_copies')::integer=4
  and jsonb_array_length("after"->'granted_item_ids')=3 from public.bf_admin_adjustments where id=receipt);
 r:=public.bf_admin_player_adjust('grant_cosmetic',p);
 assert(r->>'already_applied')::boolean and r->'adjustment'->>'id'=receipt::text;
 assert(select count(*)=4 from public.bf_cosmetic_items where user_id=u);
 begin perform public.bf_admin_player_adjust('grant_cosmetic',p||'{"quantity":2}');raise exception 'Changed receipt accepted';
 exception when raise_exception then assert sqlerrm='This receipt belongs to a different adjustment';end;
 r:=public.bf_admin_player_detail(u);
 assert jsonb_array_length(r->'cosmetic_catalog')>0 and jsonb_array_length(r->'cosmetics')=1;
 assert(r->'cosmetics'->0->>'copies')::integer=4 and (r->'cosmetics'->0->>'equipped')::integer=1;
 perform set_config('request.jwt.claim.sub',u::text,true);
 r:=public.bf_cosmetics_state();
 assert jsonb_array_length(r->'items')=4;
 perform set_config('request.jwt.claim.sub',v::text,true);
 r:=public.bf_cosmetics_state();
 assert jsonb_array_length(r->'items')=0;
 begin perform public.bf_cosmetic_move(equipped.id,null);raise exception 'Foreign inventory accepted';
 exception when raise_exception then assert sqlerrm='You do not own this cosmetic';end;
 assert not has_function_privilege('authenticated','public.bf_admin_player_adjust_base(text,jsonb)','execute');
 assert not has_function_privilege('anon','public.bf_admin_player_adjust(text,jsonb)','execute');
 assert not has_table_privilege('authenticated','public.bf_cosmetic_items','insert');
 raise notice 'PASS: cosmetic support authorization, quantities, ownership, reason, private persistence, audit, retries and unchanged cards/resources/equipment.';
end $test$;
rollback;
