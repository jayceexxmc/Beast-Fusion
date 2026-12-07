begin;
create table public.bf_care_wallets(
 user_id uuid primary key references auth.users on delete cascade,
 food integer not null default 5 check(food>=0),fusion_cells integer not null default 0 check(fusion_cells>=0));
create table public.bf_companions(
 card_id uuid primary key references public.cards on delete cascade,
 user_id uuid not null references auth.users on delete cascade,
 level integer not null default 1 check(level between 1 and 100000),
 xp integer not null default 0 check(xp>=0 and xp<=100+(level-1)*50),
 last_tick timestamptz not null default clock_timestamp());
create table public.bf_care_active(
 user_id uuid primary key references auth.users on delete cascade,
 card_id uuid references public.bf_companions on delete set null,
 exploration jsonb,last_battle_at timestamptz);
create table public.bf_care_receipts(
 user_id uuid not null references auth.users on delete cascade,
 request_id uuid not null,event jsonb not null,primary key(user_id,request_id));
alter table public.bf_care_wallets enable row level security;
alter table public.bf_companions enable row level security;
alter table public.bf_care_active enable row level security;
alter table public.bf_care_receipts enable row level security;
revoke all on public.bf_care_wallets,public.bf_companions,public.bf_care_active,public.bf_care_receipts from anon,authenticated;
grant select on public.bf_care_wallets,public.bf_companions,public.bf_care_active to authenticated;
create policy care_wallet_own on public.bf_care_wallets for select to authenticated using(user_id=auth.uid());
create policy companions_own on public.bf_companions for select to authenticated using(user_id=auth.uid());
create policy care_active_own on public.bf_care_active for select to authenticated using(user_id=auth.uid());
alter table public.bf_coin_events drop constraint bf_coin_events_kind_check;
alter table public.bf_coin_events add constraint bf_coin_events_kind_check check(kind in('match','level','hourly','daily','crate','minigame','care'));
alter table public.bf_crate_openings add column fusion_cells integer not null default 0 check(fusion_cells in(0,1));

create function public.bf_care_tick() returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); a public.bf_care_active;p public.bf_companions;hours bigint;
begin
 if uid is null then raise exception 'Sign in required'; end if;
 insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
 perform 1 from public.bf_wallets where user_id=uid for update;
 -- Same per-player lock for selection, accrual and rewards, including concurrent devices.
 perform pg_advisory_xact_lock(hashtextextended('care:'||uid,0));
 insert into public.bf_care_wallets(user_id) values(uid) on conflict do nothing;
 insert into public.bf_care_active(user_id) values(uid) on conflict do nothing;
 select * into a from public.bf_care_active where user_id=uid for update;
 if a.card_id is null then return; end if;
 select * into p from public.bf_companions where card_id=a.card_id and user_id=uid for update;
 hours:=greatest(0,floor(extract(epoch from(clock_timestamp()-p.last_tick))/3600));
 if hours>0 then
  update public.bf_companions set xp=least(100+(level-1)*50,xp+least(hours,1000000)::integer*10),
    last_tick=last_tick+(hours*interval '1 hour') where card_id=p.card_id;
 end if;
end $$;
create function public.bf_care_state() returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.bf_care_active;p public.bf_companions;w public.bf_care_wallets;c public.cards;
begin
 perform public.bf_care_tick();
 select * into a from public.bf_care_active where user_id=auth.uid();
 select * into w from public.bf_care_wallets where user_id=auth.uid();
 select * into p from public.bf_companions where card_id=a.card_id;
 select * into c from public.cards where id=a.card_id;
 return jsonb_build_object('food',w.food,'fusion_cells',w.fusion_cells,'server_time',clock_timestamp(),
  'active',case when c.id is null then null else to_jsonb(c)||jsonb_build_object('name',coalesce(c.shared_name,c.name),'nickname',c.name) end,
  'progress',case when p.card_id is null then null else jsonb_build_object('level',p.level,'xp',p.xp,'needed',100+(p.level-1)*50,
     'ready',p.xp>=100+(p.level-1)*50,'passive_per_hour',10) end,
  'exploration',a.exploration,'next_battle_at',a.last_battle_at+interval '60 seconds');
end $$;
create function public.bf_care_action(p_action text,p_payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();req uuid:=(p_payload->>'request_id')::uuid;a public.bf_care_active;
 p public.bf_companions;w public.bf_care_wallets;c public.cards;t public.bf_animal_catalog;
 event jsonb;delta integer:=0;n integer;minutes integer;roll integer;amount integer;
begin
 perform public.bf_care_tick();
 if req is null then raise exception 'Request identity required'; end if;
 select r.event into event from public.bf_care_receipts r where r.user_id=uid and r.request_id=req;
 if found then return jsonb_build_object('state',public.bf_care_state(),'event',event); end if;
 select * into a from public.bf_care_active where user_id=uid for update;
 select * into w from public.bf_care_wallets where user_id=uid for update;
 select * into p from public.bf_companions where card_id=a.card_id for update;
 if p_action='select' then
  if a.exploration is not null then raise exception 'Finish this exploration before switching companions'; end if;
  select * into c from public.cards where id=(p_payload->>'card_id')::uuid and owner_id=uid and copies>0;
  if c.id is null then raise exception 'Select a card you own'; end if;
  if a.card_id is distinct from c.id then
   insert into public.bf_companions(card_id,user_id) values(c.id,uid) on conflict do nothing;
   update public.bf_companions set last_tick=clock_timestamp() where card_id=c.id;
   update public.bf_care_active set card_id=c.id where user_id=uid;
  end if;
  event:=jsonb_build_object('kind','select','message','Your active companion is ready.');
 else
  if p.card_id is null then raise exception 'Choose an active companion first'; end if;
  if p_action='claim_level' then
   if p.level<>coalesce((p_payload->>'level')::integer,0) then raise exception 'This level-up request is out of date'; end if;
   if p.xp<100+(p.level-1)*50 then raise exception 'More card XP is required'; end if;
   if p.level>=100000 then raise exception 'Maximum card level reached'; end if;
   update public.bf_companions set level=level+1,xp=0,last_tick=clock_timestamp() where card_id=p.card_id;
   update public.bf_care_wallets set fusion_cells=fusion_cells+1 where user_id=uid;
   event:=jsonb_build_object('kind','level','message','Level up! You earned one Fusion Cell.','cells',1);
  elsif p_action='feed' then
   if w.food<1 then raise exception 'Find more food by exploring'; end if;
   if p.xp>=100+(p.level-1)*50 then raise exception 'Claim this level-up before feeding'; end if;
   update public.bf_care_wallets set food=food-1 where user_id=uid;
   delta:=20;event:=jsonb_build_object('kind','feed','message','Your companion enjoyed a meal.','food',-1);
  elsif p_action='battle' then
   if a.exploration is not null then raise exception 'Your companion is exploring'; end if;
   if a.last_battle_at>clock_timestamp()-interval '60 seconds' then raise exception 'Rest for a minute between battles'; end if;
   roll:=public.bf_random_int(6)+1;delta:=case when roll>=4 then 25 else -10 end;
   update public.bf_care_active set last_battle_at=clock_timestamp() where user_id=uid;
   event:=jsonb_build_object('kind','battle','roll',roll,'message',case when roll>=4 then 'Victory! Your companion gained card XP.' else 'A tough battle. Your companion lost some card XP.' end);
  elsif p_action='start_explore' then
   if a.exploration is not null then raise exception 'An exploration is already underway'; end if;
   minutes:=public.bf_random_int(10)+1;
   update public.bf_care_active set exploration=jsonb_build_object('id',gen_random_uuid(),'minutes',minutes,
    'required_taps',minutes*20,'taps',0,'ends_at',clock_timestamp()+minutes*interval '1 minute') where user_id=uid;
   event:=jsonb_build_object('kind','explore','message','Your companion set out to explore.');
  elsif p_action in('tap','finish_explore') then
   if a.exploration is null or a.exploration->>'id'<>coalesce(p_payload->>'task_id','') then raise exception 'This exploration is no longer active'; end if;
   if p_action='tap' then
    n:=least((a.exploration->>'required_taps')::integer,(a.exploration->>'taps')::integer+1);
    update public.bf_care_active set exploration=jsonb_set(exploration,'{taps}',to_jsonb(n)) where user_id=uid;
    event:=jsonb_build_object('kind','tap','message','Exploration progress saved.');
   else
    if clock_timestamp()<(a.exploration->>'ends_at')::timestamptz and (a.exploration->>'taps')::integer<(a.exploration->>'required_taps')::integer then raise exception 'Keep tapping or wait until exploration finishes'; end if;
    roll:=public.bf_random_int(100);
    if roll<28 then
     amount:=public.bf_random_int(31)+10;
     perform public.bf_credit_coins(uid,'care:'||(a.exploration->>'id'),'care',amount,jsonb_build_object('card_id',p.card_id));
     event:=jsonb_build_object('kind','coins','message','Your companion found a coin cache!','coins',amount);
    elsif roll<52 then
     amount:=public.bf_random_int(4)+1;
     update public.bf_care_wallets set food=food+amount where user_id=uid;
     event:=jsonb_build_object('kind','food','message','Your companion found fresh food.','food',amount);
    elsif roll<74 then
     delta:=public.bf_random_int(31)+20;event:=jsonb_build_object('kind','xp','message','A helpful encounter taught your companion new skills.');
    elsif roll<86 then
     delta:=-(public.bf_random_int(16)+10);event:=jsonb_build_object('kind','xp','message','Your companion got lost and lost some card XP.');
    else
     select * into t from public.bf_animal_catalog order by gen_random_uuid() limit 1;
     if t.id is null then raise exception 'Animal catalog unavailable'; end if;
     select * into c from public.cards where owner_id=uid and source_catalog_id=t.id for update;
     if c.id is null then
      insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
       values(uid,t.name,t.element,t.power,'Animal',t.rarity,t.id,t.species,t.art_seed,'Found while your companion was exploring.') returning * into c;
     else update public.cards set copies=copies+1 where id=c.id returning * into c; end if;
     event:=jsonb_build_object('kind','card','message','Your companion befriended a new animal!','new_card',to_jsonb(c));
    end if;
    update public.bf_care_active set exploration=null where user_id=uid;
   end if;
  else raise exception 'Unknown care action'; end if;
  if delta<>0 then
   n:=greatest(0,least(100+(p.level-1)*50,p.xp+delta));
   update public.bf_companions set xp=n where card_id=p.card_id;
   event:=event||jsonb_build_object('xp_change',n-p.xp);
  end if;
 end if;
 insert into public.bf_care_receipts values(uid,req,event);
 return jsonb_build_object('state',public.bf_care_state(),'event',event);
end $$;

create function public.bf_spend_fusion_cell() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.category='Fusion' and auth.uid() is not null then
  perform public.bf_care_tick();
  update public.bf_care_wallets set fusion_cells=fusion_cells-1 where user_id=auth.uid() and fusion_cells>0;
  if not found then raise exception 'One Fusion Cell is required to create a fusion. Level up a companion or find a cell in a crate.'; end if;
 end if;return new;
end $$;
create trigger bf_fusion_cell_spend after insert on public.cards for each row execute function public.bf_spend_fusion_cell();
alter function public.bf_economy_state() rename to bf_economy_state_base;
alter function public.bf_economy_action(text,jsonb) rename to bf_economy_action_base;
revoke all on function public.bf_economy_state_base(),public.bf_economy_action_base(text,jsonb) from public,anon,authenticated;
create function public.bf_economy_state() returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;cells integer;items jsonb;
begin
 result:=public.bf_economy_state_base();
 select fusion_cells into cells from public.bf_care_wallets where user_id=auth.uid();
 select coalesce(jsonb_agg(e||jsonb_build_object('fusion_cells',o.fusion_cells)),'[]') into items
  from jsonb_array_elements(result->'openings') e join public.bf_crate_openings o on o.id=(e->>'id')::uuid;
 return result||jsonb_build_object('fusion_cells',coalesce(cells,0),'openings',items,
  'crate',(result->'crate')||jsonb_build_object('fusion_cell_chance',5));
end $$;
create function public.bf_economy_action(p_action text,p_payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;o public.bf_crate_openings;uid uuid:=auth.uid();
begin
 -- Keep existing wallet->care lock ordering: card-care's coin helper also locks wallets first.
 perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
 insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
 perform 1 from public.bf_wallets where user_id=uid for update;
 perform public.bf_care_tick();
 result:=public.bf_economy_action_base(p_action,p_payload);
 if p_action='buy_crate' and not coalesce((result->'change'->>'already_applied')::boolean,false) then
  select * into o from public.bf_crate_openings where id=(result->'opening'->>'id')::uuid;
  if public.bf_random_int(20)=0 then
   update public.bf_care_wallets set fusion_cells=fusion_cells+1 where user_id=uid;
   update public.bf_crate_openings set fusion_cells=1 where id=o.id;
  end if;
 end if;
 if result->'opening' is not null and result->'opening'<>'null'::jsonb then
  select * into o from public.bf_crate_openings where id=(result->'opening'->>'id')::uuid;
  result:=result||jsonb_build_object('opening',to_jsonb(o));
 end if;
 return result||jsonb_build_object('state',public.bf_economy_state());
end $$;
revoke all on function public.bf_care_tick(),public.bf_care_state(),public.bf_care_action(text,jsonb),public.bf_spend_fusion_cell(),public.bf_economy_state(),public.bf_economy_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_care_state(),public.bf_care_action(text,jsonb),public.bf_economy_state(),public.bf_economy_action(text,jsonb) to authenticated;
commit;
