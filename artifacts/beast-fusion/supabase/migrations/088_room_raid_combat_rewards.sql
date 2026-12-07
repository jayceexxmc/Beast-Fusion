begin;
create function public.bf_room_raid_advance() returns jsonb
language plpgsql security definer set search_path=public,pg_temp set timezone='UTC' as $$
declare r public.bf_room_raids;m record;tick timestamptz;stamp timestamptz:=clock_timestamp();i integer;manual integer;automatic integer;
 amount bigint;sum_damage bigint;boost_count integer;roll numeric;kind_value text;inj_id uuid;cost integer;message_id uuid;processed integer:=0;completed integer:=0;
begin
 if not pg_try_advisory_xact_lock(752,86) then return jsonb_build_object('ticks',0,'busy',true);end if;
 for r in select * from public.bf_room_raids where status='active' and last_tick_at<date_trunc('hour',stamp)
  order by last_tick_at,id limit 20 for update skip locked loop
  for i in 1..12 loop
   tick:=r.last_tick_at+interval '1 hour';exit when tick>date_trunc('hour',stamp);
   sum_damage:=0;
   for m in select p.*,h.pet as historical_pet,h.active as historical_active from public.bf_room_raid_members p
    cross join lateral(select pet,active from public.bf_room_raid_rates where room_id=r.id and user_id=p.user_id and effective_at<tick order by effective_at desc,id desc limit 1)h
    where p.room_id=r.id and h.active order by p.user_id loop
    if exists(select 1 from public.bf_room_raid_ticks where room_id=r.id and user_id=m.user_id and tick_at=tick) then continue;end if;
    if exists(select 1 from public.bf_room_raid_injuries where card_id=(m.historical_pet->>'id')::uuid and injured_at<tick
     and least(recover_at,coalesce(paid_at,recover_at))>tick) then continue;end if;
    select coalesce((select taps from public.bf_room_raid_taps where room_id=r.id and user_id=m.user_id and hour_at=tick-interval '1 hour'),0) into manual;
    automatic:=case when manual=0 then public.bf_random_int(91)+10 else 0 end;
    select count(*) into boost_count from jsonb_array_elements_text(m.historical_pet->'elements')e
     where e in(select jsonb_array_elements_text(r.raid->'boosted_elements'));
    amount:=(manual+automatic)::bigint*(m.historical_pet->>'level')::integer*power(2,boost_count)::bigint;
    insert into public.bf_room_raid_ticks values(r.id,m.user_id,tick,m.historical_pet,manual,automatic,amount);
    update public.bf_room_raid_members set damage=damage+amount,manual_taps=manual_taps+manual,auto_taps=auto_taps+automatic where room_id=r.id and user_id=m.user_id;
    sum_damage:=sum_damage+amount;
    roll:=public.bf_random_int(10000)/100.0;kind_value:=null;
    if roll<(r.raid#>>'{injury_odds,fatigued}')::numeric then kind_value:='fatigued';
    elsif roll<(r.raid#>>'{injury_odds,fatigued}')::numeric+(r.raid#>>'{injury_odds,injured}')::numeric then kind_value:='injured';
    elsif roll<(r.raid#>>'{injury_odds,fatigued}')::numeric+(r.raid#>>'{injury_odds,injured}')::numeric+(r.raid#>>'{injury_odds,wounded}')::numeric then kind_value:='wounded';end if;
    if kind_value is not null then
     cost:=public.bf_random_int(30)+1;inj_id:=gen_random_uuid();message_id:=gen_random_uuid();
     insert into public.bf_room_raid_injuries values(inj_id,r.id,m.user_id,(m.historical_pet->>'id')::uuid,kind_value,cost,tick,tick+interval '2 hours',null);
     insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
      values(message_id,'Raids',md5('raid-injury:'||inj_id)::uuid,'player',m.user_id,'Your raid pet needs recovery',
      (m.historical_pet->>'name')||' is '||case when kind_value='wounded' then 'severely wounded' else kind_value end||' in '||r.title||
      '. It stops attacking until '||(tick+interval '2 hours')::text||', or you can spend '||cost||' food on the Raid page to recover immediately.',
      '[]',jsonb_build_object('room_raid_injury',inj_id,'room_id',r.id));
     insert into public.bf_inbox_recipients(user_id,message_id) values(m.user_id,message_id);
    end if;
   end loop;
   r.total_damage:=r.total_damage+sum_damage;r.last_tick_at:=tick;processed:=processed+1;
   update public.bf_room_raids set total_damage=r.total_damage,last_tick_at=tick where id=r.id;
   if r.total_damage>=r.max_hp then
    update public.bf_room_raids set status='defeated',completed_at=tick where id=r.id;
    insert into public.bf_room_raid_awards(room_id,user_id,card_id)
     select r.id,p.user_id,p.card_id from public.bf_room_raid_members p where p.room_id=r.id and p.status='active'
      and exists(select 1 from public.bf_room_raid_ticks t where t.room_id=r.id and t.user_id=p.user_id and t.damage>0 and t.tick_at>p.enrolled_at) on conflict do nothing;
    update public.bf_room_raid_members set reserved=false where room_id=r.id;
    for m in select * from public.bf_room_raid_awards where room_id=r.id loop
     message_id:=gen_random_uuid();
     insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
      values(message_id,'Raids',md5('raid-victory:'||r.id||':'||m.user_id)::uuid,'player',m.user_id,'Raid defeated: '||left(r.title,60),
       'Your team defeated '||(r.raid#>>'{boss,name}')||'. Open your completed raid on the Raid page to claim your exclusive variant and configured rewards. Rewards can be claimed once.',
       '[]',jsonb_build_object('room_raid_victory',r.id));
     insert into public.bf_inbox_recipients(user_id,message_id) values(m.user_id,message_id);
    end loop;
    completed:=completed+1;exit;
   end if;
  end loop;
 end loop;
 return jsonb_build_object('ticks',processed,'completed',completed);
end $$;

create function public.bf_room_raid_claim_reward(p_room uuid,p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.bf_room_raid_awards;r public.bf_room_raids;v public.bf_card_variants;reward jsonb;cp public.bf_companions;
 c public.cards;j jsonb;item public.bf_cosmetic_catalog;previous text;old_level integer;new_level integer;xp_amount integer;
begin
 select * into r from public.bf_room_raids where id=p_room and status='defeated';
 select * into a from public.bf_room_raid_awards where room_id=p_room and user_id=p_user for update;
 if r.id is null or a.user_id is null then raise exception 'Only active hourly contributors at victory earn rewards';end if;
 if a.claimed_at is not null then return jsonb_build_object('reward',a.receipt,'already_applied',true);end if;
 reward:=r.raid->'rewards';
 select * into v from public.bf_card_variants where id=(r.raid#>>'{variant,id}')::uuid and room_raid_template_id=r.template_id;
 if v.id is null then raise exception 'Raid prize unavailable; your entitlement is retained';end if;
 if (reward->>'pet_xp')::integer>0 then
  select cp0.* into cp from public.bf_companions cp0 join public.cards c0 on c0.id=cp0.card_id and c0.owner_id=p_user
   where cp0.card_id=a.card_id and cp0.user_id=p_user for update of cp0;
  if cp.card_id is null then raise exception 'Reward pet unavailable; your full reward is retained';end if;
 end if;
 if v.parent_identity not like 'animal:%' and not exists(select 1 from public.cards where discovery_identity=v.parent_identity) then
  select base_snapshot into j from public.bf_room_raid_catalog where id=r.template_id;
  previous:=coalesce(current_setting('bf.rank_reward_grant',true),'');
  perform set_config('bf.rank_reward_grant',p_user::text,true);
  insert into public.cards(owner_id,name,element,secondary_element,tertiary_element,power,category,rarity,recipe,discovery_identity,description)
   values(p_user,j->>'name',j->>'element',j->>'secondary_element',j->>'tertiary_element',(j->>'power')::integer,j->>'category',j->>'rarity',j->'recipe',v.parent_identity,'Base restored for an earned Raid variant.');
  perform set_config('bf.rank_reward_grant',previous,true);
 else c:=public.bf_ranked_base_card(p_user,v.parent_identity);end if;
 previous:=coalesce(current_setting('bf.room_raid_claim',true),'');
 perform set_config('bf.room_raid_claim',p_room::text,true);
 insert into public.bf_variant_ownership(user_id,variant_id) values(p_user,v.id) on conflict do nothing;
 perform set_config('bf.room_raid_claim',previous,true);
 if (reward->>'coins')::integer>0 then perform public.bf_credit_coins(p_user,'room-raid:'||p_room,'care',(reward->>'coins')::integer,jsonb_build_object('raid',p_room));end if;
 insert into public.bf_care_wallets(user_id) values(p_user) on conflict do nothing;
 update public.bf_care_wallets set fusion_cells=fusion_cells+(reward->>'cells')::integer,pet_pills=pet_pills+(reward->>'pet_pills')::integer where user_id=p_user;
 xp_amount:=(reward->>'account_xp')::integer;
 select level into old_level from public.profiles where id=p_user;
 perform set_config('bf.reward_match_id','',true);perform set_config('bf.reward_room_id','',true);
 update public.profiles set total_xp=total_xp+xp_amount,level=public.level_for_xp(total_xp+xp_amount) where id=p_user returning level into new_level;
 if cp.card_id is not null then
  update public.bf_companions set xp=least(200+(level-1)*50,xp+(reward->>'pet_xp')::integer) where card_id=cp.card_id;
 end if;
 if nullif(reward->>'cosmetic_key','') is not null then
  select * into item from public.bf_cosmetic_catalog where key=reward->>'cosmetic_key';
  if item.key is null then raise exception 'Configured cosmetic unavailable; your reward is retained';end if;
  insert into public.bf_cosmetic_items(user_id,key,kind,source_exploration) values(p_user,item.key,item.kind,md5('room-raid-cosmetic:'||p_room)::uuid) on conflict(user_id,source_exploration) do nothing;
 end if;
 update public.bf_room_raid_awards set claimed_at=clock_timestamp(),receipt=reward||jsonb_build_object('variant_id',v.id,'level_before',old_level,'level_after',new_level) where room_id=p_room and user_id=p_user;
 return jsonb_build_object('reward',reward);
end $$;

create function public.bf_room_raid_rate_changed() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare card_value uuid;entry record;j jsonb;stamp timestamptz:=clock_timestamp();
begin
 if tg_table_name='bf_companions' then if new.level=old.level then return new;end if;card_value:=new.card_id;else card_value:=new.id;end if;
 for entry in select room_id,user_id from public.bf_room_raid_members where card_id=card_value and reserved loop
  j:=public.bf_room_raid_pet(card_value,entry.user_id);
  update public.bf_room_raid_members set pet=j where room_id=entry.room_id and user_id=entry.user_id;
  insert into public.bf_room_raid_rates(room_id,user_id,effective_at,pet,active) values(entry.room_id,entry.user_id,stamp,j,true);
 end loop;
 return new;
end $$;
create trigger room_raid_pet_level after update of level on public.bf_companions for each row execute function public.bf_room_raid_rate_changed();
create trigger room_raid_pet_elements after update of element,secondary_element,tertiary_element on public.cards for each row execute function public.bf_room_raid_rate_changed();
create function public.bf_room_raid_card_departure() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare entry record;
begin
 if tg_op='UPDATE' and new.owner_id=old.owner_id then return new;end if;
 for entry in select * from public.bf_room_raid_members where card_id=old.id and reserved loop
  update public.bf_room_raid_members set status='resigned',reserved=false where room_id=entry.room_id and user_id=entry.user_id;
  insert into public.bf_room_raid_rates(room_id,user_id,effective_at,pet,active) values(entry.room_id,entry.user_id,clock_timestamp(),entry.pet,false);
  if not exists(select 1 from public.bf_room_raid_members where room_id=entry.room_id and status='active') then
   update public.bf_room_raids set status='abandoned',completed_at=clock_timestamp() where id=entry.room_id and status='active';
  end if;
 end loop;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger room_raid_pet_removed before delete on public.cards for each row execute function public.bf_room_raid_card_departure();
create trigger room_raid_pet_transferred after update of owner_id on public.cards for each row execute function public.bf_room_raid_card_departure();
create function public.bf_room_raid_completion_drop() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin perform public.bf_record_completion_drop(new.user_id,'raid',new.room_id);return new;end $$;
create trigger room_raid_completion after insert on public.bf_room_raid_awards for each row execute function public.bf_room_raid_completion_drop();

alter function public.bf_care_state() rename to bf_care_state_before_pet_pills;
create function public.bf_care_state() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 return public.bf_care_state_before_pet_pills()||jsonb_build_object('pet_pills',coalesce((select pet_pills from public.bf_care_wallets where user_id=auth.uid()),0));
end $$;
create function public.bf_pet_pill_use(p_card uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();cp public.bf_companions;receipt public.bf_pet_pill_receipts;r jsonb;n integer;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_request is null then raise exception 'Request identity required';end if;
 perform 1 from public.profiles where id=uid for update;
 perform public.bf_care_tick();
 select * into receipt from public.bf_pet_pill_receipts where user_id=uid and request_id=p_request;
 if found then if receipt.card_id<>p_card then raise exception 'Pill retry used for another pet';end if;return receipt.result||'{"already_applied":true}';end if;
 select p.* into cp from public.bf_companions p join public.cards c on c.id=p.card_id and c.owner_id=uid and c.copies>0
  where p.card_id=p_card and p.user_id=uid for update of p;
 if cp.card_id is null then raise exception 'Choose an owned Care Den pet';end if;
 if cp.level>=100000 then raise exception 'This pet has reached the maximum supported level';end if;
 update public.bf_care_wallets set pet_pills=pet_pills-1 where user_id=uid and pet_pills>0 returning pet_pills into n;
 if not found then raise exception 'No Pet Pills available';end if;
 update public.bf_companions set level=level+1 where card_id=p_card;
 r:=jsonb_build_object('level',cp.level+1,'xp',cp.xp,'pet_pills',n);
 insert into public.bf_pet_pill_receipts values(uid,p_request,p_card,r);return r;
end $$;
revoke all on function public.bf_room_raid_advance(),public.bf_room_raid_claim_reward(uuid,uuid),public.bf_room_raid_rate_changed(),
 public.bf_room_raid_card_departure(),public.bf_room_raid_completion_drop(),public.bf_care_state_before_pet_pills(),public.bf_pet_pill_use(uuid,uuid),public.bf_care_state() from public,anon,authenticated;
grant execute on function public.bf_room_raid_advance() to service_role;
grant execute on function public.bf_care_state(),public.bf_pet_pill_use(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
