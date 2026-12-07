\set ON_ERROR_STOP on
begin;
-- Keep passive and direct XP assertions stable regardless of the game calendar.
create or replace function public.bf_is_double_reward_weekend(p_at timestamptz default clock_timestamp())
returns boolean language sql immutable as $weekday$
  select false
$weekday$;

do $test$
declare
 u uuid:=gen_random_uuid();v uuid:=gen_random_uuid();
 c1 uuid;c2 uuid;c3 uuid;foreign_card uuid;req uuid;r jsonb;s jsonb;
 failed boolean;
begin
 insert into auth.users(id,email,raw_user_meta_data)
  select x,x||'@care-slots.test',jsonb_build_object('username','CareSlotQA'||left(x::text,8))
  from unnest(array[u,v]) x;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();
 select id into c1 from public.cards where owner_id=u and category='Animal' order by id limit 1;
 select id into c2 from public.cards where owner_id=u and category='Animal' and id<>c1 order by id limit 1;
 select id into c3 from public.cards where owner_id=u and category='Animal' and id not in(c1,c2) order by id limit 1;
 assert c1 is not null and c2 is not null and c3 is not null;

 s:=public.bf_care_state();
 assert ((s->>'pet_slot_count')::integer=2 and jsonb_array_length(s->'pet_slots')=0);
 r:=public.bf_care_action('assign_slot',jsonb_build_object('slot_number',1,'card_id',c1,'request_id',gen_random_uuid()));
 assert (r#>>'{state,active,id}')=c1::text;
 r:=public.bf_care_action('assign_slot',jsonb_build_object('slot_number',2,'card_id',c2,'request_id',gen_random_uuid()));
 assert ((r#>>'{state,active,id}')=c1::text and jsonb_array_length(r#>'{state,pet_slots}')=2);
 failed:=false;
 begin perform public.bf_care_action('assign_slot',jsonb_build_object('slot_number',2,'card_id',c1,'request_id',gen_random_uuid()));
 exception when others then failed:=true;end;
 assert failed;

 -- The secondary pet accrues offline XP to the ready threshold and can claim
 -- without changing the pet used for shared Care Den activities.
 update public.bf_companions set xp=190,last_tick=clock_timestamp()-interval '1 hour' where card_id=c2;
 s:=public.bf_care_state();
 assert coalesce((s#>>'{pet_slots,1,progress,xp}')::integer=200,false),
   format('Expected 200 XP after one offline hour; progress=%s',
     coalesce(s#>'{pet_slots,1,progress}','{}'::jsonb));
 assert (s#>>'{pet_slots,1,progress,ready}')='true';
 req:=gen_random_uuid();
 r:=public.bf_care_action('claim_slot_level',jsonb_build_object('slot_number',2,'level',1,'request_id',req));
 assert (r#>>'{state,active,id}')=c1::text;
 assert (r#>>'{state,pet_slots,1,progress,level}')='2';
 s:=public.bf_care_action('claim_slot_level',jsonb_build_object('slot_number',2,'level',1,'request_id',req));
 assert (s->'event'=r->'event');
 assert ((select level=2 from public.bf_companions where card_id=c2));

 -- Slot purchases debit once, even when the same request is replayed.
 update public.bf_wallets set balance=15000 where user_id=u;
 req:=gen_random_uuid();
 r:=public.bf_care_action('buy_slot',jsonb_build_object('request_id',req));
 s:=public.bf_care_action('buy_slot',jsonb_build_object('request_id',req));
 assert (s->'event'=r->'event' and(s#>>'{state,pet_slot_count}')::integer=3);
 assert ((select balance=5000 from public.bf_wallets where user_id=u));
 failed:=false;
 begin perform public.bf_care_action('buy_slot',jsonb_build_object('request_id',gen_random_uuid()));
 exception when others then failed:=true;end;
 assert (failed and (select balance=5000 from public.bf_wallets where user_id=u));

 -- Feeding a roster pet through the slot-specific action keeps the selected
 -- activity pet unchanged and applies XP/food to the requested assigned pet.
 r:=public.bf_care_action('activate_slot',jsonb_build_object('slot_number',2,'request_id',gen_random_uuid()));
 assert ((r#>>'{state,active,id}')::uuid=c2);
 update public.bf_care_wallets set food=5 where user_id=u;
 update public.bf_companions set xp=0 where card_id=c1;
 r:=public.bf_care_action('feed_slot',jsonb_build_object('card_id',c1,'quantity',1,'request_id',gen_random_uuid()));
 assert (r#>>'{state,active,id}')=c2::text;
 assert ((select food=4 from public.bf_care_wallets where user_id=u));
 assert ((select xp=4 from public.bf_companions where card_id=c1));

 -- Activity selection and legacy select calls stay compatible with the roster.
 r:=public.bf_care_action('select',jsonb_build_object('card_id',c3,'request_id',gen_random_uuid()));
 assert (r#>>'{state,active,id}')=c3::text;
 assert ((select card_id=c3 from public.bf_care_pet_slots where user_id=u and slot_number=1));

 perform set_config('request.jwt.claim.sub',v::text,true);
 perform public.initialize_profile();
 select id into foreign_card from public.cards where owner_id=v and category='Animal' order by id limit 1;
 perform set_config('request.jwt.claim.sub',u::text,true);
 failed:=false;
 begin perform public.bf_care_action('assign_slot',jsonb_build_object('slot_number',3,'card_id',foreign_card,'request_id',gen_random_uuid()));
 exception when others then failed:=true;end;
 assert failed;
 raise notice 'PASS: slot assignment/activation, assigned-pet feeding, passive XP cap/claim, purchase retry, legacy selection, and ownership checks.';
end $test$;
rollback;
