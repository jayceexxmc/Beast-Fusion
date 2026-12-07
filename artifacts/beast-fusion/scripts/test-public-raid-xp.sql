begin;
do $test$
declare r public.bf_room_raids;u uuid;c uuid;tid uuid;p jsonb;j jsonb;req uuid:=gen_random_uuid();before_xp bigint;after_xp bigint;before_pet bigint;
begin
 select * into r from public.bf_room_raids where id=(select room_id from raid_xp_rooms where label='public');
 if r.raid#>>'{rewards,account_xp}'<>'400' or r.raid#>>'{rewards,pet_xp}'<>'600'
  or r.raid#>>'{rewards,coins}'<>'200' or r.total_damage<>30 or r.max_hp<>300 then
   raise exception 'Existing active public room was not scaled safely';end if;
 if r.base_account_xp_reward<>200 or r.base_pet_xp_reward<>300 then raise exception 'Starting rewards were not captured';end if;
 select id into tid from raid_xp_template;
 select uid,card_id into u,c from raid_xp_players where n=4;
 perform set_config('request.jwt.claim.sub',u::text,true);
 p:=jsonb_build_object('request_id',req,'room_id',r.id,'card_id',c);
 j:=public.bf_room_raid_action('join',p);
 perform public.bf_room_raid_action('join',p);
 select * into r from public.bf_room_raids where id=r.id;
 if r.max_hp<>400 or r.total_damage<>30 or r.raid#>>'{rewards,account_xp}'<>'500' or r.raid#>>'{rewards,pet_xp}'<>'750' or r.raid#>>'{rewards,coins}'<>'250' then
  raise exception 'Join did not add starting XP exactly once without compounding';end if;
 -- A repeated join with a new identity must not inflate rewards either.
 begin
  perform public.bf_room_raid_action('join',p||jsonb_build_object('request_id',gen_random_uuid()));
  raise exception 'Unexpected duplicate join';
 exception when others then if sqlerrm='Unexpected duplicate join' then raise;end if;end;
 if (select raid from public.bf_room_raids where id=r.id)<>r.raid then raise exception 'Rejected join changed rewards';end if;
 select uid,card_id into u,c from raid_xp_players where n=1;
 perform set_config('request.jwt.claim.sub',u::text,true);
 select total_xp into before_xp from public.profiles where id=u;
 select xp into before_pet from public.bf_companions where card_id=c;
 update public.bf_room_raids set status='defeated',total_damage=max_hp,completed_at=clock_timestamp() where id=r.id;
 insert into public.bf_room_raid_awards(room_id,user_id,card_id) values(r.id,u,c);
 j:=public.bf_room_raid_claim_reward(r.id,u);
 select total_xp into after_xp from public.profiles where id=u;
 -- Other existing account bonuses can accompany a claim. The raid's own
 -- receipt must report 500 XP, and neither it nor those bonuses may repeat.
 if j#>>'{reward,account_xp}'<>'500' or after_xp<before_xp+500 then raise exception 'Scaled account XP not delivered';end if;
 perform public.bf_room_raid_claim_reward(r.id,u);
 if (select total_xp from public.profiles where id=u)<>after_xp
  or (select xp from public.bf_companions where card_id=c)<>before_pet+750 then
   raise exception 'Claim XP mismatch: account % -> %, pet % -> %, receipt %',before_xp,
    (select total_xp from public.profiles where id=u),before_pet,
    (select xp from public.bf_companions where card_id=c),j;end if;
 if (select count(*) from public.bf_coin_events where user_id=u and event_key='room-raid:'||r.id and amount=250)<>1 then raise exception 'Coin prize regressed';end if;
 select uid,card_id into u,c from raid_xp_players where n=6;
 perform set_config('request.jwt.claim.sub',u::text,true);
 select * into r from public.bf_room_raids where id=(select room_id from raid_xp_rooms where label='private');
 perform public.bf_room_raid_action('join',jsonb_build_object('request_id',gen_random_uuid(),'code',r.code,'card_id',c));
 select * into r from public.bf_room_raids where id=r.id;
 if r.max_hp<>200 or r.raid#>>'{rewards,account_xp}'<>'200' or r.raid#>>'{rewards,pet_xp}'<>'300' or r.raid#>>'{rewards,coins}'<>'150' then raise exception 'Private room behavior changed';end if;
 if exists(select 1 from public.bf_room_raids room join raid_xp_rooms qa on room.id=qa.room_id
   where qa.label in('completed','abandoned','summoned') and room.raid<>qa.snapshot) then raise exception 'Historical or summoned rewards changed';end if;
 -- A room created after activation captures its own baseline.
 select uid,card_id into u,c from raid_xp_players where n=8;
 perform set_config('request.jwt.claim.sub',u::text,true);
 j:=public.bf_room_raid_action('create',jsonb_build_object('request_id',gen_random_uuid(),'template_id',tid,'card_id',c,'visibility','public','title','QA new public'));
 select * into r from public.bf_room_raids where id=(j->>'room_id')::uuid;
 if r.base_account_xp_reward<>200 or r.base_pet_xp_reward<>300 or r.raid#>>'{rewards,account_xp}'<>'200' then raise exception 'New-room baseline wrong';end if;
 select uid,card_id into u,c from raid_xp_players where n=9;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.bf_room_raid_action('join',jsonb_build_object('request_id',gen_random_uuid(),'room_id',r.id,'card_id',c));
 select * into r from public.bf_room_raids where id=r.id;
 if r.raid#>>'{rewards,account_xp}'<>'300' or r.raid#>>'{rewards,pet_xp}'<>'450' then raise exception 'New public rooms do not scale';end if;
 perform public.bf_room_raid_action('resign',jsonb_build_object('request_id',gen_random_uuid(),'room_id',r.id));
 begin
  perform public.bf_room_raid_action('join',jsonb_build_object('request_id',gen_random_uuid(),'room_id',r.id,'card_id',c));
  raise exception 'Unexpected resigned rejoin';
 exception when others then if sqlerrm='Unexpected resigned rejoin' then raise;end if;end;
 if (select raid from public.bf_room_raids where id=r.id)<>r.raid then raise exception 'Resigning/rejoining changed stacked rewards';end if;
 select uid,card_id into u,c from raid_xp_players where n=7;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.bf_room_raid_action('join',jsonb_build_object('request_id',gen_random_uuid(),'room_id',r.id,'card_id',c));
 select * into r from public.bf_room_raids where id=r.id;
 if r.raid#>>'{rewards,account_xp}'<>'400' or r.raid#>>'{rewards,pet_xp}'<>'600' then raise exception 'Distinct membership did not remain additive after a resignation';end if;
 if public.bf_room_raid_coins_for_members(101,1)<>152 then raise exception 'Rounding no longer matches coins';end if;
 raise notice 'PASS existing/new public XP stacking, actual joins and retries, uncapped exactly-once XP claims, private rewards, history and HP preservation.';
end $test$;
rollback;
