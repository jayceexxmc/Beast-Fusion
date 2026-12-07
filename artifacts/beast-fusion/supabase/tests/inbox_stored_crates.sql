-- Current-schema regression: no player data or production database is used.
begin;

-- Fail loudly if claiming a gift invokes catalog/shop/opening work again.
create or replace function public.bf_crate_config(p_key text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin raise exception 'Inbox must not build a crate offer';end $$;
create or replace function public.bf_buy_crates(p_request uuid,p_quantity integer,p_crate text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin raise exception 'Inbox must not purchase or open crates';end $$;

do $test$
declare
 u uuid:=gen_random_uuid();other uuid:=gen_random_uuid();outsider uuid:=gen_random_uuid();
 mid uuid:=gen_random_uuid();overflow_mid uuid:=gen_random_uuid();failed_mid uuid:=gen_random_uuid();
 legacy_mid uuid:=gen_random_uuid();large_mid uuid:=gen_random_uuid();unknown_mid uuid:=gen_random_uuid();
 gifts jsonb;result jsonb;receipt jsonb;before_coins bigint;before_styles integer;
 previous_count integer;denied boolean;style_kind text;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 select id,id||'@inbox-stored.game.test',jsonb_build_object('username','StoredQA'||left(id::text,8))
 from unnest(array[u,other,outsider])id;
 select kind into strict style_kind from public.bf_cosmetic_catalog where key='chainmail';
 perform 1 from public.bf_crate_types where key='mythic';
 if not found then raise exception 'Missing Mythical Crate fixture';end if;
 gifts:=jsonb_build_array(
  jsonb_build_object('kind','coins','quantity',1000,'name','Coins'),
  jsonb_build_object('kind','cosmetic','quantity',1,'key','chainmail','name','Chainmail',
   'template',jsonb_build_object('kind',style_kind)),
  jsonb_build_object('kind','crate','quantity',10,'key','mythic','name','Mythical Crate'));
 insert into public.bf_inbox_messages(id,sender_name,request_id,audience,title,body,gifts,request_payload)
 values(mid,'Inbox QA',gen_random_uuid(),'all','Test gift','Synthetic gift',gifts,'{}');
 insert into public.bf_inbox_recipients(user_id,message_id) values(u,mid),(other,mid);
 insert into public.bf_wallets(user_id) values(u),(other) on conflict do nothing;
 insert into public.bf_crate_inventory(user_id,crate_key,quantity) values(u,'mythic',7);
 select balance into before_coins from public.bf_wallets where user_id=u;
 select count(*) into before_styles from public.bf_cosmetic_items where user_id=u and key='chainmail';
 perform set_config('request.jwt.claim.sub',u::text,true);
 result:=public.bf_inbox_claim(mid);
 if (select balance from public.bf_wallets where user_id=u)<>before_coins+1000
  or (select count(*) from public.bf_cosmetic_items where user_id=u and key='chainmail')<>before_styles+1
  or (select quantity from public.bf_crate_inventory where user_id=u and crate_key='mythic')<>17
  or result->'openings'<>'[]'::jsonb or result#>>'{stored_crates,0,quantity}'<>'10'
  or result#>>'{stored_crates,0,crate_key}'<>'mythic' then
  raise exception 'The exact 1000 coin, Chainmail, ten-crate bundle was not delivered';
 end if;
 if exists(select 1 from public.bf_coin_events where user_id=u and event_key like 'inbox:crate-fund:%')
  or exists(select 1 from public.bf_crate_batches where user_id=u)
  or exists(select 1 from public.bf_crate_openings where user_id=u)
  or exists(select 1 from public.bf_crate_inventory_purchases where user_id=u) then
  raise exception 'Gift claim created a purchase, fake funding or automatic opening';
 end if;
 receipt:=result;
 result:=public.bf_inbox_claim(mid);
 if result is distinct from receipt||jsonb_build_object('already_applied',true)
  or (select balance from public.bf_wallets where user_id=u)<>before_coins+1000
  or (select quantity from public.bf_crate_inventory where user_id=u and crate_key='mythic')<>17
  or (select count(*) from public.bf_cosmetic_items where user_id=u and key='chainmail')<>before_styles+1 then
  raise exception 'Claim retry duplicated or changed rewards';
 end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 denied:=false;
 begin perform public.bf_inbox_claim(mid);exception when others then denied:=true;end;
 if not denied then raise exception 'A non-recipient claimed the gift';end if;
 perform set_config('request.jwt.claim.sub','',true);
 denied:=false;
 begin perform public.bf_inbox_claim(mid);exception when others then denied:=true;end;
 if not denied then raise exception 'Anonymous claim was accepted';end if;
 perform set_config('request.jwt.claim.sub',other::text,true);
 perform public.bf_inbox_claim(mid);
 if (select quantity from public.bf_crate_inventory where user_id=other and crate_key='mythic')<>10
  or not exists(select 1 from public.bf_inbox_recipients where user_id=other and message_id=mid and claimed_at is not null) then
  raise exception 'Broadcast gifts were not independent for each recipient';
 end if;

 -- A disabled or empty card pool must not block an already-issued sealed gift.
 update public.bf_crate_types set enabled=false where key='mythic';
 insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
 values(large_mid,'Inbox QA',gen_random_uuid(),'player',other,'Twenty crates','',
  jsonb_build_array(jsonb_build_object('kind','crate','quantity',20,'key','mythic','name','Mythical Crate')),'{}');
 insert into public.bf_inbox_recipients(user_id,message_id) values(other,large_mid);
 perform public.bf_inbox_claim(large_mid);
 if (select quantity from public.bf_crate_inventory where user_id=other and crate_key='mythic')<>30 then
  raise exception 'A disabled pool or old twenty-crate gift could not be collected';end if;

 -- Overflow rolls the whole bundle back; the message remains claimable.
 perform set_config('request.jwt.claim.sub',u::text,true);
 update public.bf_crate_inventory set quantity=999995 where user_id=u and crate_key='mythic';
 insert into public.bf_inbox_messages(id,sender_name,request_id,audience,title,body,gifts,request_payload)
 values(overflow_mid,'Inbox QA',gen_random_uuid(),'all','Overflow','',gifts,'{}');
 insert into public.bf_inbox_recipients(user_id,message_id) values(u,overflow_mid);
 select balance into before_coins from public.bf_wallets where user_id=u;
 select count(*) into before_styles from public.bf_cosmetic_items where user_id=u and key='chainmail';
 denied:=false;
 begin perform public.bf_inbox_claim(overflow_mid);exception when others then denied:=true;end;
 if not denied or (select balance from public.bf_wallets where user_id=u)<>before_coins
  or (select count(*) from public.bf_cosmetic_items where user_id=u and key='chainmail')<>before_styles
  or (select quantity from public.bf_crate_inventory where user_id=u and crate_key='mythic')<>999995
  or exists(select 1 from public.bf_inbox_recipients where user_id=u and message_id=overflow_mid and claimed_at is not null)
  or exists(select 1 from public.bf_coin_events where user_id=u and event_key='inbox:'||overflow_mid||':1') then
  raise exception 'A failed claim partially awarded or consumed the bundle';end if;
 update public.bf_crate_inventory set quantity=7 where user_id=u and crate_key='mythic';
 perform public.bf_inbox_claim(overflow_mid);
 if (select quantity from public.bf_crate_inventory where user_id=u and crate_key='mythic')<>17 then
  raise exception 'A failed claim could not be retried after freeing inventory';end if;

 -- A later invalid gift rolls back an earlier inventory grant in that message.
 insert into public.bf_inbox_messages(id,sender_name,request_id,audience,title,body,gifts,request_payload)
 values(unknown_mid,'Inbox QA',gen_random_uuid(),'all','Invalid type','',
  jsonb_build_array(jsonb_build_object('kind','crate','quantity',2,'key','mythic','name','Mythical Crate'),
   jsonb_build_object('kind','crate','quantity',1,'key','not-a-crate','name','Invalid')),'{}');
 insert into public.bf_inbox_recipients(user_id,message_id) values(u,unknown_mid);
 denied:=false;
 begin perform public.bf_inbox_claim(unknown_mid);exception when others then denied:=true;end;
 if not denied or (select quantity from public.bf_crate_inventory where user_id=u and crate_key='mythic')<>17
  or exists(select 1 from public.bf_inbox_recipients where user_id=u and message_id=unknown_mid and claimed_at is not null) then
  raise exception 'An invalid later gift left a partial inventory grant';end if;

 -- Historical auto-open receipts are returned unchanged, never converted.
 insert into public.bf_inbox_messages(id,sender_name,request_id,audience,title,body,gifts,request_payload)
 values(legacy_mid,'Inbox QA',gen_random_uuid(),'all','Historical','',gifts,'{}');
 receipt:=jsonb_build_object('gifts',gifts,'openings',jsonb_build_array(jsonb_build_object('legacy',true)),'already_applied',false);
 insert into public.bf_inbox_recipients(user_id,message_id,claimed_at,rewards)
 values(u,legacy_mid,now(),receipt);
 result:=public.bf_inbox_claim(legacy_mid);
 if result is distinct from receipt||jsonb_build_object('already_applied',true)
  or (select quantity from public.bf_crate_inventory where user_id=u and crate_key='mythic')<>17 then
  raise exception 'A historical receipt was re-awarded or changed';end if;
 raise notice 'PASS Inbox stored crates: exact bundle, no heavy calls or purchase bonus, replay protection, recipient isolation, twenty-crate/disabled-pool gifts, rollback/retry, legacy receipts';
end $test$;
rollback;
