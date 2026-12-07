\set ON_ERROR_STOP on
begin;
do $$begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required';end if;end $$;

-- Separate main and cosmetic draws prove their independence and exact edges.
create or replace function public.bf_random_int(p_limit integer) returns integer
language sql volatile as $$select case when p_limit=100 then current_setting('beast.main_roll')::integer
 when p_limit=1000 then current_setting('beast.style_roll')::integer else p_limit-1 end$$;

do $test$
declare u uuid:=gen_random_uuid();v uuid:=gen_random_uuid();c uuid;other_card uuid;
 o jsonb;r jsonb;s jsonb;history jsonb;task uuid;req uuid;old_req uuid:=gen_random_uuid();
 minutes integer;roll integer;style_roll integer;threshold integer;expected text;
 balance_before bigint;food_before integer;items_before integer;copies_before bigint;
 xp_before integer;failed boolean;kept_item uuid;key_name text;kind_name text;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 select x,x||'@positive-exploration.test',jsonb_build_object('username','ExploreQA'||left(x::text,8)) from unnest(array[u,v])x;
 perform set_config('request.jwt.claim.sub',u::text,true);
 select id into c from public.cards where owner_id=u order by id limit 1;
 select id into other_card from public.cards where owner_id=v order by id limit 1;
 perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));
 -- Existing owned/equipped styles and historical negative receipts are intact.
 select key,kind into key_name,kind_name from public.bf_cosmetic_catalog where kind='border' order by key limit 1;
 insert into public.bf_cosmetic_items(user_id,key,kind,card_id,source_exploration) values(u,key_name,kind_name,c,gen_random_uuid()) returning id into kept_item;
 history:=jsonb_build_object('kind','xp','xp_change',-25,'message','Historical exploration');
 insert into public.bf_care_receipts(user_id,request_id,event) values(u,old_req,history);
 assert public.bf_care_action('finish_explore',jsonb_build_object('request_id',old_req))->'event'=history;
 for minutes in 1..10 loop
  o:=public.bf_exploration_rewards(minutes);
  assert(o#>>'{xp_loss,chance}')::integer=0;
  assert(o#>>'{coins,chance}')::integer=28 and(o#>>'{food,chance}')::integer=24;
  assert(o#>>'{xp_gain,chance}')::integer=35-minutes and(o#>>'{card,chance}')::integer=13+minutes;
  assert(o#>>'{coins,chance}')::integer+(o#>>'{food,chance}')::integer+
   (o#>>'{xp_gain,chance}')::integer+(o#>>'{card,chance}')::integer=100;
  assert(o#>>'{cosmetic,chance}')::numeric=(25+3*(minutes-1))::numeric/2;
  assert(o#>>'{xp_gain,min}')::integer=20+2*(minutes-1) and(o#>>'{xp_gain,max}')::integer=50+4*(minutes-1);
  threshold:=(o#>>'{cosmetic,chance}')::numeric*10;
  foreach roll in array array[0,27,28,51,52,73,74,85-(minutes-1),86-(minutes-1),99] loop
   foreach style_roll in array array[threshold-1,threshold,999] loop
    perform set_config('beast.main_roll',roll::text,true);
    perform set_config('beast.style_roll',style_roll::text,true);
    task:=gen_random_uuid();req:=gen_random_uuid();
    update public.bf_companions set level=5,xp=50,last_tick=clock_timestamp() where card_id=c;
    update public.bf_care_active set exploration=jsonb_build_object('id',task,'minutes',minutes,
     'required_taps',20*minutes,'taps',case when roll=99 then 0 else 20*minutes end,
     'ends_at',clock_timestamp()+case when roll=99 then interval '-1 minute' else interval '10 minutes' end) where user_id=u;
    assert public.bf_care_state()->'exploration_rewards'=o;
    select balance into balance_before from public.bf_wallets where user_id=u;
    select food into food_before from public.bf_care_wallets where user_id=u;
    select count(*) into items_before from public.bf_cosmetic_items where user_id=u;
    select sum(copies) into copies_before from public.cards where owner_id=u;
    r:=public.bf_care_action('finish_explore',jsonb_build_object('task_id',task,'request_id',req,'minutes',100,'xp',-999));
    expected:=case when roll<28 then 'coins' when roll<52 then 'food' when roll<87-minutes then 'xp' else 'card' end;
    assert r#>>'{event,kind}'=expected;
    assert coalesce((r#>>'{event,xp_change}')::integer,0)>=0;
    if expected='coins' then assert(r#>>'{event,coins}')::integer=(o#>>'{coins,max}')::integer;
    elsif expected='food' then assert(r#>>'{event,food}')::integer=(o#>>'{food,max}')::integer;
    elsif expected='xp' then assert(r#>>'{event,xp_change}')::integer=(o#>>'{xp_gain,max}')::integer;
    else assert(select sum(copies)=copies_before+1 from public.cards where owner_id=u);end if;
    assert(select xp=50+coalesce((r#>>'{event,xp_change}')::integer,0) from public.bf_companions where card_id=c);
    assert(r#>'{event,cosmetic}'<>'null'::jsonb)=(style_roll<threshold);
    assert(select count(*)=items_before+case when style_roll<threshold then 1 else 0 end from public.bf_cosmetic_items where user_id=u);
    s:=public.bf_care_action('finish_explore',jsonb_build_object('task_id',task,'request_id',req));
    assert s->'event'=r->'event';
    assert(select count(*)=items_before+case when style_roll<threshold then 1 else 0 end from public.bf_cosmetic_items where user_id=u);
    assert(select balance=balance_before+coalesce((r#>>'{event,coins}')::integer,0) from public.bf_wallets where user_id=u);
    assert(select food=food_before+coalesce((r#>>'{event,food}')::integer,0) from public.bf_care_wallets where user_id=u);
   end loop;
  end loop;
 end loop;
 -- Tap batches, premature finish, ownership and manual XP cap still apply.
 task:=gen_random_uuid();
 update public.bf_care_active set exploration=jsonb_build_object('id',task,'minutes',1,'required_taps',20,'taps',0,'ends_at',clock_timestamp()+interval '1 minute') where user_id=u;
 failed:=false;begin perform public.bf_care_action('finish_explore',jsonb_build_object('task_id',task,'request_id',gen_random_uuid()));exception when others then failed:=true;end;assert failed;
 failed:=false;begin perform public.bf_care_action('tap',jsonb_build_object('task_id',task,'request_id',gen_random_uuid(),'count',21));exception when others then failed:=true;end;assert failed;
 r:=public.bf_care_action('tap',jsonb_build_object('task_id',task,'request_id',gen_random_uuid(),'count',20));
 assert(r#>>'{state,exploration,taps}')::integer=20;
 update public.bf_companions set level=1,xp=199,last_tick=clock_timestamp() where card_id=c;
 perform set_config('beast.main_roll','74',true);perform set_config('beast.style_roll','999',true);
 r:=public.bf_care_action('finish_explore',jsonb_build_object('task_id',task,'request_id',gen_random_uuid()));
 assert(r#>>'{event,xp_change}')::integer>0 and(r#>>'{state,progress,xp}')::integer=200;
 assert(r#>>'{state,progress,level}')::integer=1 and(r#>>'{state,progress,ready}')::boolean;
 failed:=false;begin perform public.bf_care_action('select',jsonb_build_object('card_id',other_card,'request_id',gen_random_uuid()));exception when others then failed:=true;end;assert failed;
 assert(select card_id=c and key=key_name from public.bf_cosmetic_items where id=kept_item);
 assert(select event=history from public.bf_care_receipts where user_id=u and request_id=old_req);
 assert not has_function_privilege('authenticated','public.bf_explore_cosmetic(uuid,uuid)','EXECUTE');
 assert not has_function_privilege('authenticated','public.bf_care_action_pre_activities(text,jsonb)','EXECUTE');
 raise notice 'PASS positive exploration: all ten durations/main boundaries, exact half-percent independent style edges, positive XP/caps, unchanged amounts, wait/taps, spoofing/ownership, retries and historical/equipped styles.';
end $test$;
rollback;
