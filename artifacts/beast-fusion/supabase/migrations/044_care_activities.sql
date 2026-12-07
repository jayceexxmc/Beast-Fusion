begin;
alter table public.bf_care_active add column last_clean_at timestamptz;
create table public.bf_care_breeding(
 user_id uuid primary key references auth.users on delete cascade,
 id uuid unique not null default gen_random_uuid(),
 card_id uuid not null references public.cards on delete cascade,
 card_name text not null,
 food_required integer not null check(food_required between 3 and 15),
 created_at timestamptz not null default clock_timestamp(),
 started_at timestamptz, ends_at timestamptz,
 check((started_at is null and ends_at is null) or
       (started_at is not null and ends_at is not null and ends_at=started_at+interval '6 hours')));
alter table public.bf_care_breeding enable row level security;
revoke all on public.bf_care_breeding from public,anon,authenticated;
grant select on public.bf_care_breeding to authenticated;
create policy breeding_own on public.bf_care_breeding for select to authenticated using(user_id=auth.uid());

create function public.bf_care_activity_odds() returns jsonb language sql immutable as $$
 select jsonb_build_object(
  'cleaning',jsonb_build_object('cooldown_seconds',3600,'account_xp',25,'animal_xp',10,
    'coins',jsonb_build_object('chance',90,'min',25,'max',100),
    'fusion_cell',jsonb_build_object('chance',5,'amount',1),
    'extra_xp',jsonb_build_object('chance',5,'account_xp',50,'animal_xp',50)),
  'breeding',jsonb_build_object('hours',6,'food_min',3,'food_max',15,'food_cost_percentage',100.0/13,
    'guaranteed_duplicates',1,'duplicate_per_food_percentage',33,'variant_token_per_food_percentage',1,
    'independent_rolls',true,'animals_only',true));
$$;
revoke all on function public.bf_care_activity_odds() from public,anon,authenticated;

alter function public.bf_care_state() rename to bf_care_state_pre_activities;
create function public.bf_care_state() returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare s jsonb;b public.bf_care_breeding;tokens integer;
begin
 s:=public.bf_care_state_pre_activities();
 select * into b from public.bf_care_breeding where user_id=auth.uid();
 select variant_tokens into tokens from public.bf_ranked_inventory where user_id=auth.uid();
 return s||jsonb_build_object('next_clean_at',(select last_clean_at+interval '1 hour' from public.bf_care_active where user_id=auth.uid()),
  'activity_odds',public.bf_care_activity_odds(),'variant_tokens',coalesce(tokens,0),
  'breeding',case when b.id is null then null else to_jsonb(b)-'user_id' end);
end $$;

alter function public.bf_care_action(text,jsonb) rename to bf_care_action_pre_activities;
create function public.bf_care_action(p_action text,p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();req uuid:=(p_payload->>'request_id')::uuid;
 a public.bf_care_active;p public.bf_companions;b public.bf_care_breeding;c public.cards;
 event jsonb;roll integer;coins integer:=0;cells integer:=0;axp integer:=25;cxp integer:=10;
 old_level integer;new_level integer;next_xp integer;duplicates integer:=1;tokens integer:=0;stamp timestamptz;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_action is null then raise exception 'Unknown care action';end if;
 if p_action not in('clean','prepare_breed','start_breed','claim_breed') then
  return public.bf_care_action_pre_activities(p_action,p_payload);
 end if;
 if req is null then raise exception 'Request identity required';end if;
 -- Same profile -> wallet -> care lock order as existing progression actions.
 perform 1 from public.profiles where id=uid for update;
 perform public.bf_care_tick();
 select r.event into event from public.bf_care_receipts r where r.user_id=uid and r.request_id=req;
 if found then return jsonb_build_object('state',public.bf_care_state(),'event',event);end if;
 select * into a from public.bf_care_active where user_id=uid;
 select * into b from public.bf_care_breeding where user_id=uid for update;
 if p_action='clean' then
  if a.card_id is null then raise exception 'Choose an active companion first';end if;
  if a.last_clean_at>clock_timestamp()-interval '1 hour' then raise exception 'Cleaning is available once per hour';end if;
  if a.exploration is not null then raise exception 'Bring your companion home before cleaning';end if;
  select * into p from public.bf_companions where card_id=a.card_id and user_id=uid for update;
  select * into c from public.cards where id=a.card_id and owner_id=uid and copies>0;
  if c.id is null then raise exception 'Select a card you own';end if;
  roll:=public.bf_random_int(100);
  if roll<90 then
   coins:=public.bf_random_int(76)+25;
   perform public.bf_credit_coins(uid,'care:clean:'||req,'care',coins,jsonb_build_object('card_id',c.id));
  elsif roll<95 then
   cells:=1;update public.bf_care_wallets set fusion_cells=fusion_cells+1 where user_id=uid;
  else axp:=75;cxp:=60;
  end if;
  select level into old_level from public.profiles where id=uid;
  perform set_config('bf.reward_match_id','',true);perform set_config('bf.reward_room_id','',true);
  update public.profiles set total_xp=total_xp+axp,level=public.level_for_xp(total_xp+axp)
   where id=uid returning level into new_level;
  next_xp:=least(200+(p.level-1)*50,p.xp+cxp);
  update public.bf_companions set xp=next_xp where card_id=p.card_id;
  update public.bf_care_active set last_clean_at=clock_timestamp() where user_id=uid;
  event:=jsonb_build_object('kind','cleaning','message','All clean! You earned account and animal XP plus a bonus.',
   'bonus',case when coins>0 then 'coins' when cells>0 then 'fusion_cell' else 'extra_xp' end,
   'coins',coins,'cells',cells,'account_xp',axp,'xp_change',next_xp-p.xp,'level_before',old_level,'level_after',new_level);
 elsif p_action='prepare_breed' then
  if b.id is null then
   select * into c from public.cards where id=a.card_id and owner_id=uid and copies>0 and category='Animal' for update;
   if c.id is null then raise exception 'Choose an owned Animal card to breed';end if;
   insert into public.bf_care_breeding(user_id,card_id,card_name,food_required)
    values(uid,c.id,coalesce(c.shared_name,c.name),public.bf_random_int(13)+3) returning * into b;
  end if;
  -- Persist the quote: refreshing or selecting another card cannot reroll its cost.
  event:=jsonb_build_object('kind','breeding_prepared','message','Breeding requires '||b.food_required||' food. No food has been spent.');
 else
  if b.id is null or b.id::text<>coalesce(p_payload->>'task_id','') then raise exception 'This breeding task is no longer active';end if;
  select * into c from public.cards where id=b.card_id and owner_id=uid and copies>0 and category='Animal' for update;
  if c.id is null then raise exception 'The breeding animal must still belong to you';end if;
  if p_action='start_breed' then
   if b.started_at is not null then raise exception 'Breeding is already underway';end if;
   update public.bf_care_wallets set food=food-b.food_required where user_id=uid and food>=b.food_required;
   if not found then raise exception 'You need % food to start breeding',b.food_required;end if;
   stamp:=clock_timestamp();
   update public.bf_care_breeding set started_at=stamp,ends_at=stamp+interval '6 hours' where user_id=uid;
   event:=jsonb_build_object('kind','breeding_started','food',-b.food_required,
    'message',b.card_name||' is breeding. Return in six hours; the timer continues offline.');
  else
   if b.ends_at is null or clock_timestamp()<b.ends_at then raise exception 'Breeding needs six hours after feeding';end if;
   for i in 1..b.food_required loop
    if public.bf_random_int(100)<33 then duplicates:=duplicates+1;end if;
    if public.bf_random_int(100)<1 then tokens:=tokens+1;end if;
   end loop;
   update public.cards set copies=copies+duplicates where id=c.id returning * into c;
   if tokens>0 then
    insert into public.bf_ranked_inventory(user_id,variant_tokens) values(uid,tokens)
     on conflict(user_id) do update set variant_tokens=public.bf_ranked_inventory.variant_tokens+excluded.variant_tokens;
   end if;
   delete from public.bf_care_breeding where user_id=uid;
   event:=jsonb_build_object('kind','breeding','card',to_jsonb(c),'duplicates',duplicates,'variant_tokens',tokens,
    'task_id',b.id,'food_rolls',b.food_required,'message','Breeding complete: '||duplicates||' duplicate(s) of '||b.card_name||' and '||tokens||' variant token(s).');
  end if;
 end if;
 insert into public.bf_care_receipts values(uid,req,event);
 return jsonb_build_object('state',public.bf_care_state(),'event',event);
end $$;
revoke all on function public.bf_care_state_pre_activities(),public.bf_care_action_pre_activities(text,jsonb),
 public.bf_care_state(),public.bf_care_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_care_state(),public.bf_care_action(text,jsonb) to authenticated;

alter function public.bf_reward_odds() rename to bf_reward_odds_pre_activities;
create function public.bf_reward_odds() returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select public.bf_reward_odds_pre_activities()||jsonb_build_object('care_activities',public.bf_care_activity_odds());
$$;
revoke all on function public.bf_reward_odds_pre_activities(),public.bf_reward_odds() from public,anon,authenticated;
grant execute on function public.bf_reward_odds() to authenticated;
notify pgrst,'reload schema';
commit;
