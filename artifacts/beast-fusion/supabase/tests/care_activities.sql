begin;
-- Keep cleaning and breeding assertions stable across the weekend XP bonus.
create or replace function public.bf_is_double_reward_weekend(p_at timestamptz default clock_timestamp())
returns boolean language sql immutable as $weekday$
  select false
$weekday$;
create or replace function public.bf_random_int(p_limit integer)
returns integer language sql volatile as $random$
 select case when p_limit=100
   then coalesce(current_setting('bf.test.care_roll',true)::integer,p_limit-1)
   else p_limit-1 end
$random$;
do $$declare u uuid:=gen_random_uuid();v uuid:=gen_random_uuid();c uuid;c2 uuid;req uuid;job uuid;
 r jsonb;s jsonb;event jsonb;n integer;prior integer;prior_xp integer;cells integer;before_tokens integer;
 amount integer;token_count integer;stamp timestamptz;failed boolean;seen text[]:='{}';bonus text;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 select x,x||'@care-activities.test',jsonb_build_object('username','ActivityQA'||left(x::text,8)) from unnest(array[u,v])x;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();
 select id into c from public.cards where owner_id=u and category='Animal' order by id limit 1;
 select id into c2 from public.cards where owner_id=u and category='Animal' and id<>c order by id limit 1;
 update public.cards set rarity='common' where id=c;
 perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));
 for i in 1..300 loop
  update public.bf_companions set last_clean_at=null where user_id=u and card_id=c;
  update public.bf_companions set xp=190,last_tick=clock_timestamp() where card_id=c;
  select total_xp into prior_xp from public.profiles where id=u;
  select fusion_cells into cells from public.bf_care_wallets where user_id=u;
  perform set_config('bf.test.care_roll',
    case mod(i-1,3) when 0 then '0' when 1 then '90' else '95' end,true);
  req:=gen_random_uuid();
  r:=public.bf_care_action('clean',jsonb_build_object('request_id',req,'card_id',c,'coins',99999,'account_xp',99999));
  bonus:=r#>>'{event,bonus}';seen:=array_append(seen,bonus);
  assert(r#>>'{event,xp_change}')::integer=case when bonus='extra_xp' then 60 else 10 end,
    format('Unexpected pet XP for cleaning bonus %s: %s',bonus,r->'event');
  assert(r#>>'{state,progress,xp}')::integer=190+case when bonus='extra_xp' then 60 else 10 end,
    format('Unexpected pet XP progress for cleaning bonus %s: %s',bonus,r#>'{state,progress}');
  assert(r#>>'{event,account_xp}')::integer=case when bonus='extra_xp' then 75 else 25 end;
  assert(select total_xp=prior_xp+(r#>>'{event,account_xp}')::integer from public.profiles where id=u);
  assert(select fusion_cells=cells+case when bonus='fusion_cell' then 1 else 0 end from public.bf_care_wallets where user_id=u);
  if bonus='coins' then assert(r#>>'{event,coins}')::integer between 25 and 101,
    format('Unexpected level-scaled cleaning coin reward: %s',r#>>'{event,coins}');
  else assert(r#>>'{event,coins}')::integer=0;end if;
  select total_xp into prior_xp from public.profiles where id=u;
  s:=public.bf_care_action('clean',jsonb_build_object('request_id',req));
  assert s->'event'=r->'event';
  assert(select total_xp=prior_xp from public.profiles where id=u),
    format('Clean retry changed Account XP from %s to %s; event=%s',
      prior_xp,(select total_xp from public.profiles where id=u),r->'event');
  failed:=false;begin perform public.bf_care_action('clean',jsonb_build_object('request_id',gen_random_uuid()));exception when others then failed:=true;end;assert failed;
  exit when seen@>array['coins','fusion_cell','extra_xp'];
 end loop;
 assert seen@>array['coins','fusion_cell','extra_xp'],
   format('Cleaning bonus outcomes did not cover each type: %s',seen);
 perform public.bf_care_action('select',jsonb_build_object('card_id',c2,'request_id',gen_random_uuid()));
 delete from public.bf_care_pet_slots where user_id=u and card_id=c2;
 assert not exists(select 1 from public.bf_care_pet_slots where user_id=u and card_id=c2),
   'Cleaning rejection fixture must be an unassigned pet';
 failed:=false;begin perform public.bf_care_action('clean',jsonb_build_object('request_id',gen_random_uuid()));exception when others then failed:=true;end;assert failed;
 perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));
 perform set_config('bf.test.care_roll','0',true);
 for i in 1..300 loop
  -- Independent rare-token samples must not accumulate hundreds of copies.
  -- Copy-limit overflow needs its own boundary regression and reward policy.
  update public.cards set copies=1 where id=c;
  r:=public.bf_care_action('prepare_breed',jsonb_build_object('request_id',gen_random_uuid()));
  job:=(r#>>'{state,breeding,id}')::uuid;n:=(r#>>'{state,breeding,food_required}')::integer;
  assert n between 3 and 15,format('Unexpected Common breeding quote: %s',n);
  s:=public.bf_care_action('prepare_breed',jsonb_build_object('request_id',gen_random_uuid()));
  assert s#>>'{state,breeding,id}'=job::text and(s#>>'{state,breeding,food_required}')::integer=n;
  update public.bf_care_wallets set food=n-1 where user_id=u;
  failed:=false;begin perform public.bf_care_action('start_breed',jsonb_build_object('task_id',job,'request_id',gen_random_uuid()));exception when others then failed:=true;end;assert failed;
  assert(select started_at is null from public.bf_care_breeding where user_id=u);
  update public.bf_care_wallets set food=n+5 where user_id=u;
  req:=gen_random_uuid();
  r:=public.bf_care_action('start_breed',jsonb_build_object('task_id',job,'request_id',req,'food',0,'ends_at','2000-01-01'));
  assert(r#>>'{state,food}')::integer=5;
  assert(select ends_at-started_at=interval '6 hours' from public.bf_care_breeding where user_id=u);
  s:=public.bf_care_action('start_breed',jsonb_build_object('task_id',job,'request_id',req));
  assert(s#>>'{state,food}')::integer=5 and s->'event'=r->'event';
  failed:=false;begin perform public.bf_care_action('start_breed',jsonb_build_object('task_id',job,'request_id',gen_random_uuid()));exception when others then failed:=true;end;assert failed;
  failed:=false;begin perform public.bf_care_action('claim_breed',jsonb_build_object('task_id',job,'request_id',gen_random_uuid(),'elapsed_seconds',21600));exception when others then failed:=true;end;assert failed;
  perform public.bf_care_action('select',jsonb_build_object('card_id',c2,'request_id',gen_random_uuid()));
  assert(public.bf_care_state()#>>'{breeding,card_id}')::uuid=c;
  select copies into prior from public.cards where id=c;
  select coalesce((select variant_tokens from public.bf_ranked_inventory where user_id=u),0) into before_tokens;
  stamp:=clock_timestamp()-interval '6 hours 1 second';
  update public.bf_care_breeding set started_at=stamp,ends_at=stamp+interval '6 hours' where user_id=u;
  req:=gen_random_uuid();
  r:=public.bf_care_action('claim_breed',jsonb_build_object('task_id',job,'request_id',req));
  amount:=(r#>>'{event,duplicates}')::integer;token_count:=(r#>>'{event,variant_tokens}')::integer;
  assert amount between 1 and n+1 and token_count between 0 and n;
  assert(select copies=prior+amount from public.cards where id=c);
  assert coalesce((select variant_tokens from public.bf_ranked_inventory where user_id=u),0)=before_tokens+token_count;
  assert r#>>'{state,breeding}' is null;
  assert(r#>>'{state,active,id}')::uuid=c2;
  event:=r->'event';
  s:=public.bf_care_action('claim_breed',jsonb_build_object('task_id',job,'request_id',req));
  assert s->'event'=event;
  assert(select copies=prior+amount from public.cards where id=c);
  failed:=false;begin perform public.bf_care_action('claim_breed',jsonb_build_object('task_id',job,'request_id',gen_random_uuid()));exception when others then failed:=true;end;assert failed;
  perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));
  exit when token_count>0;
 end loop;
 assert token_count>0;
 assert(public.bf_reward_odds()#>>'{care_activities,cleaning,coins,chance}')::integer=90;
 assert(public.bf_reward_odds()#>>'{care_activities,breeding,guaranteed_duplicates}')::integer=1;
 perform set_config('request.jwt.claim.sub',v::text,true);
 failed:=false;begin perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));exception when others then failed:=true;end;assert failed;
 assert(public.bf_care_state()->'breeding')='null'::jsonb;
 assert not has_table_privilege('authenticated','public.bf_care_breeding','UPDATE');
 assert not has_table_privilege('authenticated','public.bf_care_breeding','INSERT');
 assert not has_function_privilege('authenticated','public.bf_care_action_pre_activities(text,jsonb)','EXECUTE');
 assert not has_function_privilege('anon','public.bf_care_action(text,jsonb)','EXECUTE');
 raise notice 'PASS: Cleaning bonuses/XP/caps/hourly switch protection/retries; breeding fixed quotes, food, 6h gate, independent copy/token rewards, ownership, retries and disclosed odds.';
end $$;
rollback;
