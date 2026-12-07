begin;

create table public.bf_solo_raid_dens (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'active' check(status in('active','defeated','abandoned')),
 enemy_count smallint not null check(enemy_count between 1 and 5),
 enemy_level integer not null check(enemy_level between 1 and 100000),
 enemies jsonb not null check(jsonb_typeof(enemies)='array'),
 max_hp bigint not null check(max_hp between 1000 and 500000000),
 total_damage bigint not null default 0 check(total_damage between 0 and 500000000),
 coin_percent smallint not null check(coin_percent between 1 and 3),
 created_at timestamptz not null default clock_timestamp(),
 last_tick_at timestamptz not null,
 completed_at timestamptz,
 check(max_hp=(enemy_count::bigint*enemy_level*1000))
);
create unique index bf_solo_raid_one_active_per_player
 on public.bf_solo_raid_dens(user_id) where status='active';
create index bf_solo_raid_player_history
 on public.bf_solo_raid_dens(user_id,created_at desc);

create table public.bf_solo_raid_pets (
 den_id uuid not null references public.bf_solo_raid_dens(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 card_id uuid references public.cards(id) on delete set null,
 slot_number integer not null,
 pet jsonb not null,
 status text not null default 'active' check(status in('active','completed','withdrawn')),
 damage bigint not null default 0 check(damage>=0),
 primary key(den_id,slot_number),
 unique(den_id,card_id)
);
create unique index bf_solo_raid_one_active_den_per_pet
 on public.bf_solo_raid_pets(card_id) where status='active' and card_id is not null;
create index bf_solo_raid_pet_owner on public.bf_solo_raid_pets(user_id,den_id);

create table public.bf_solo_raid_ticks (
 den_id uuid not null references public.bf_solo_raid_dens(id) on delete cascade,
 card_id uuid not null,
 tick_at timestamptz not null,
 pet jsonb not null,
 automatic_taps integer not null check(automatic_taps between 10 and 100),
 damage bigint not null check(damage>=0),
 primary key(den_id,card_id,tick_at)
);

create table public.bf_solo_raid_injuries (
 id uuid primary key default gen_random_uuid(),
 den_id uuid not null references public.bf_solo_raid_dens(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 card_id uuid not null references public.cards(id) on delete cascade,
 kind text not null check(kind in('fatigued','injured','wounded')),
 food integer not null check(food between 1 and 30),
 injured_at timestamptz not null,
 recover_at timestamptz not null,
 paid_at timestamptz,
 unique(den_id,card_id,injured_at)
);
create index bf_solo_raid_injuries_pet on public.bf_solo_raid_injuries(user_id,card_id,recover_at);

create table public.bf_solo_raid_awards (
 den_id uuid primary key references public.bf_solo_raid_dens(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 coin_reward integer not null check(coin_reward>=0),
 account_xp integer not null check(account_xp>=0),
 pet_xp integer not null check(pet_xp>=0),
 claimed_at timestamptz,
 receipt jsonb
);

create table public.bf_solo_raid_requests (
 user_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null,
 payload jsonb not null,
 result jsonb not null,
 primary key(user_id,request_id)
);

do $$
declare t text;
begin
 foreach t in array array[
  'bf_solo_raid_dens','bf_solo_raid_pets','bf_solo_raid_ticks',
  'bf_solo_raid_injuries','bf_solo_raid_awards','bf_solo_raid_requests'
 ] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
end $$;

-- A pet cannot be enrolled in a multiplayer Room Raid and a solo den at once.
-- Both insert paths take the same per-card transaction lock before checking.
create function public.bf_solo_raid_reservation_guard() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare card_value uuid;
begin
 card_value:=new.card_id;
 if card_value is null then return new;end if;
 if tg_table_name='bf_room_raid_members' then
  if not new.reserved then return new;end if;
 else
  if new.status<>'active' then return new;end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('raid-pet:'||card_value::text,0));
 if tg_table_name='bf_room_raid_members' then
  if exists(select 1 from public.bf_solo_raid_pets where card_id=card_value and status='active') then
   raise exception 'This pet is already fighting in a solo Raid Den';
  end if;
 else
  if exists(select 1 from public.bf_room_raid_members where card_id=card_value and reserved) then
   raise exception 'This pet is already fighting in a Room Raid';
  end if;
 end if;
 return new;
end $$;
revoke all on function public.bf_solo_raid_reservation_guard() from public,anon,authenticated;
create trigger bf_solo_raid_pet_reservation
 before insert or update of card_id,status on public.bf_solo_raid_pets
 for each row execute function public.bf_solo_raid_reservation_guard();
create trigger bf_room_raid_pet_reservation_solo
 before insert or update of card_id,reserved on public.bf_room_raid_members
 for each row execute function public.bf_solo_raid_reservation_guard();

create function public.bf_solo_raid_pet_departure() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare entry record;
begin
 if tg_op='UPDATE' and new.owner_id=old.owner_id then return new;end if;
 for entry in
  select den_id,user_id from public.bf_solo_raid_pets
   where card_id=old.id and status='active' for update
 loop
  update public.bf_solo_raid_pets set status='withdrawn'
   where den_id=entry.den_id and card_id=old.id and status='active';
  if not exists(select 1 from public.bf_solo_raid_pets where den_id=entry.den_id and status='active') then
   update public.bf_solo_raid_dens set status='abandoned',completed_at=clock_timestamp()
    where id=entry.den_id and status='active';
  end if;
 end loop;
 if tg_op='DELETE' then return old;end if;
 return new;
end $$;
revoke all on function public.bf_solo_raid_pet_departure() from public,anon,authenticated;
create trigger bf_solo_raid_pet_removed before delete on public.cards
 for each row execute function public.bf_solo_raid_pet_departure();
create trigger bf_solo_raid_pet_transferred after update of owner_id on public.cards
 for each row execute function public.bf_solo_raid_pet_departure();

create function public.bf_solo_raid_state() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();active_value jsonb;pet_list jsonb;history_value jsonb;food_value integer;
begin
 if uid is null then raise exception 'Sign in required';end if;
 select coalesce(food,0) into food_value from public.bf_care_wallets where user_id=uid;
 select coalesce(jsonb_agg(jsonb_build_object(
  'card_id',cp.card_id,'slot_number',s.slot_number,
  'pet',public.bf_room_raid_pet(cp.card_id,uid),
  'busy_room',exists(select 1 from public.bf_room_raid_members rm where rm.card_id=cp.card_id and rm.reserved),
  'busy_solo',exists(select 1 from public.bf_solo_raid_pets sp where sp.card_id=cp.card_id and sp.status='active'),
  'care_injured_until',case when cp.injured_until>clock_timestamp() then cp.injured_until else null end,
  'eligible',cp.level between 2 and 100000
    and not coalesce(cp.injured_until>clock_timestamp(),false)
    and not exists(select 1 from public.bf_room_raid_members rm where rm.card_id=cp.card_id and rm.reserved)
    and not exists(select 1 from public.bf_solo_raid_pets sp where sp.card_id=cp.card_id and sp.status='active')
    and not exists(select 1 from public.bf_room_raid_injuries i where i.user_id=uid and i.card_id=cp.card_id
      and i.injured_at<=clock_timestamp() and least(i.recover_at,coalesce(i.paid_at,i.recover_at))>clock_timestamp())
    and not exists(select 1 from public.bf_solo_raid_injuries i where i.user_id=uid and i.card_id=cp.card_id
      and i.injured_at<=clock_timestamp() and least(i.recover_at,coalesce(i.paid_at,i.recover_at))>clock_timestamp()),
  'room_injury',(select jsonb_build_object('den_id',i.room_id,'kind',i.kind,'food',i.food,'recover_at',i.recover_at)
    from public.bf_room_raid_injuries i
    where i.user_id=uid and i.card_id=cp.card_id and i.injured_at<=clock_timestamp()
     and least(i.recover_at,coalesce(i.paid_at,i.recover_at))>clock_timestamp()
    order by i.injured_at desc limit 1),
  'solo_injury',(select jsonb_build_object('den_id',i.den_id,'kind',i.kind,'food',i.food,'recover_at',i.recover_at)
    from public.bf_solo_raid_injuries i
    where i.user_id=uid and i.card_id=cp.card_id and i.injured_at<=clock_timestamp()
     and least(i.recover_at,coalesce(i.paid_at,i.recover_at))>clock_timestamp()
    order by i.injured_at desc limit 1)
 ) order by s.slot_number),'[]'::jsonb) into pet_list
 from public.bf_care_pet_slots s
 join public.bf_companions cp on cp.card_id=s.card_id and cp.user_id=uid
 join public.cards c on c.id=cp.card_id and c.owner_id=uid and c.copies>0
 where s.user_id=uid and cp.level between 2 and 100000;

 select jsonb_build_object(
  'id',d.id,'status',d.status,'enemy_count',d.enemy_count,'enemy_level',d.enemy_level,
  'enemies',d.enemies,'max_hp',d.max_hp,'total_damage',d.total_damage,
  'coin_percent',d.coin_percent,'created_at',d.created_at,'last_tick_at',d.last_tick_at,
  'next_tick_at',d.last_tick_at+interval '1 hour','completed_at',d.completed_at,
  'pets',coalesce((select jsonb_agg(jsonb_build_object(
    'card_id',p.card_id,'slot_number',p.slot_number,'pet',p.pet,'status',p.status,'damage',p.damage,
    'injury',(select jsonb_build_object('kind',i.kind,'food',i.food,'recover_at',i.recover_at)
      from public.bf_solo_raid_injuries i where i.den_id=d.id and i.card_id=p.card_id
       and i.injured_at<=clock_timestamp()
       and least(i.recover_at,coalesce(i.paid_at,i.recover_at))>clock_timestamp()
      order by i.injured_at desc limit 1)
   ) order by p.slot_number) from public.bf_solo_raid_pets p where p.den_id=d.id),'[]'::jsonb),
  'award',(select jsonb_build_object('coins',a.coin_reward,'account_xp',a.account_xp,'pet_xp',a.pet_xp,
     'claimed',a.claimed_at is not null,'claimed_at',a.claimed_at,'receipt',a.receipt)
    from public.bf_solo_raid_awards a where a.den_id=d.id)
 ) into active_value
 from public.bf_solo_raid_dens d where d.user_id=uid and d.status='active' limit 1;

 select coalesce(jsonb_agg(jsonb_build_object(
  'id',d.id,'status',d.status,'enemy_count',d.enemy_count,'enemy_level',d.enemy_level,
  'enemies',d.enemies,'max_hp',d.max_hp,'total_damage',d.total_damage,
  'coin_percent',d.coin_percent,'created_at',d.created_at,'completed_at',d.completed_at,
  'award',(select jsonb_build_object('coins',a.coin_reward,'account_xp',a.account_xp,'pet_xp',a.pet_xp,
      'claimed',a.claimed_at is not null,'claimed_at',a.claimed_at,'receipt',a.receipt)
    from public.bf_solo_raid_awards a where a.den_id=d.id)
 ) order by d.created_at desc),'[]'::jsonb) into history_value
 from (select * from public.bf_solo_raid_dens d0 where user_id=uid and status<>'active'
   and (exists(select 1 from public.bf_solo_raid_awards a0 where a0.den_id=d0.id and a0.claimed_at is null)
     or d0.id in(select id from public.bf_solo_raid_dens where user_id=uid and status<>'active' order by created_at desc limit 10))
   order by created_at desc limit 10)d;
 return jsonb_build_object('active_den',active_value,'pets',pet_list,'history',history_value,
  'food',coalesce(food_value,0),'server_time',clock_timestamp());
end $$;

create function public.bf_solo_raid_advance(p_user uuid default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp set timezone='UTC' as $$
declare uid uuid;d public.bf_solo_raid_dens;member record;tick timestamptz;stamp timestamptz:=clock_timestamp();
 taps integer;damage bigint;actual_damage bigint;total bigint;roll numeric;kind_value text;food_cost integer;
 pet_value jsonb;injury_id uuid;message_id uuid;processed integer:=0;completed integer:=0;
begin
 if coalesce(auth.role(),'')='service_role' then
  uid:=p_user;
 else
  uid:=auth.uid();
  if uid is null or (p_user is not null and p_user<>uid) then raise exception 'Unauthorized Raid Den worker call';end if;
 end if;
 for d in
  select * from public.bf_solo_raid_dens
  where status='active' and (uid is null or user_id=uid) and last_tick_at<date_trunc('hour',stamp)
  order by last_tick_at,id limit 25 for update skip locked
 loop
  for i in 1..12 loop
   tick:=d.last_tick_at+interval '1 hour';
   exit when tick>date_trunc('hour',stamp);
   total:=d.total_damage;
   for member in
    select * from public.bf_solo_raid_pets
     where den_id=d.id and status='active' and card_id is not null order by slot_number for update
   loop
    if not exists(select 1 from public.cards c join public.bf_companions cp
      on cp.card_id=c.id and cp.user_id=d.user_id and cp.level between 2 and 100000
      where c.id=member.card_id and c.owner_id=d.user_id and c.copies>0) then
     update public.bf_solo_raid_pets set status='withdrawn' where den_id=d.id and card_id=member.card_id;
     continue;
    end if;
    if exists(select 1 from public.bf_solo_raid_injuries i0 where i0.user_id=d.user_id
      and i0.card_id=member.card_id and i0.injured_at<tick
      and least(i0.recover_at,coalesce(i0.paid_at,i0.recover_at))>tick) then
     continue;
    end if;
    pet_value:=public.bf_room_raid_pet(member.card_id,d.user_id);
    taps:=public.bf_random_int(91)+10;
    damage:=floor(taps*(pet_value->>'level')::numeric*coalesce((pet_value->>'damage_multiplier')::numeric,1))::bigint;
    actual_damage:=least(greatest(0,d.max_hp-total),damage);
    insert into public.bf_solo_raid_ticks(den_id,card_id,tick_at,pet,automatic_taps,damage)
     values(d.id,member.card_id,tick,pet_value,taps,actual_damage) on conflict do nothing;
    if found then
     update public.bf_solo_raid_pets set pet=pet_value,damage=damage+actual_damage
      where den_id=d.id and card_id=member.card_id;
     total:=total+actual_damage;
     roll:=public.bf_random_int(10000)/100.0;
     kind_value:=null;
     if roll<3 then kind_value:='fatigued';
     elsif roll<4.5 then kind_value:='injured';
     elsif roll<5 then kind_value:='wounded';end if;
     if kind_value is not null then
      food_cost:=public.bf_random_int(30)+1;injury_id:=gen_random_uuid();
      insert into public.bf_solo_raid_injuries(id,den_id,user_id,card_id,kind,food,injured_at,recover_at)
       values(injury_id,d.id,d.user_id,member.card_id,kind_value,food_cost,tick,tick+interval '2 hours');
      message_id:=gen_random_uuid();
      insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
       values(message_id,'Raid Dens',md5('solo-den-injury:'||injury_id)::uuid,'player',d.user_id,
        'A pet needs recovery','Your pet was '||case when kind_value='wounded' then 'severely wounded' else kind_value end||
        ' in your Solo Raid Den. It will recover at '||(tick+interval '2 hours')::text||
        ', or you can spend '||food_cost||' food on the Solo Raid Den page.','[]',
        jsonb_build_object('solo_raid_den',d.id,'pet_id',member.card_id));
      insert into public.bf_inbox_recipients(user_id,message_id) values(d.user_id,message_id);
     end if;
    end if;
   end loop;
   d.total_damage:=total;d.last_tick_at:=tick;processed:=processed+1;
   update public.bf_solo_raid_dens set total_damage=least(max_hp,total),last_tick_at=tick where id=d.id;
   if total>=d.max_hp then
    d.status:='defeated';d.completed_at:=tick;
    update public.bf_solo_raid_dens set status='defeated',completed_at=tick where id=d.id;
    update public.bf_solo_raid_pets set status='completed' where den_id=d.id and status='active';
    insert into public.bf_solo_raid_awards(den_id,user_id,coin_reward,account_xp,pet_xp)
     values(d.id,d.user_id,((d.max_hp*d.coin_percent)/100)::integer,
       (d.enemy_count::integer*d.enemy_level*100),(d.enemy_count::integer*d.enemy_level*100))
     on conflict(den_id) do nothing;
    message_id:=gen_random_uuid();
    insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
     values(message_id,'Raid Dens',md5('solo-den-victory:'||d.id)::uuid,'player',d.user_id,
      'Solo Raid Den defeated','You defeated all '||d.enemy_count||' animals. Claim your coins, account XP and shared pet XP on the Solo Raid Den page.','[]',
      jsonb_build_object('solo_raid_den',d.id));
    insert into public.bf_inbox_recipients(user_id,message_id) values(d.user_id,message_id);
    completed:=completed+1;exit;
   end if;
   if not exists(select 1 from public.bf_solo_raid_pets where den_id=d.id and status='active') then
    update public.bf_solo_raid_dens set status='abandoned',completed_at=tick where id=d.id;
    exit;
   end if;
  end loop;
 end loop;
 return jsonb_build_object('ticks',processed,'completed',completed);
end $$;

create function public.bf_solo_raid_action(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();req uuid:=(p_payload->>'request_id')::uuid;
 payload jsonb:=jsonb_build_object('action',p_action,'args',p_payload-'request_id');
 previous public.bf_solo_raid_requests;result jsonb;den public.bf_solo_raid_dens;
 enemy_list jsonb;pet_list jsonb;pet_value jsonb;slot integer;card_value uuid;
 enemy_count integer;enemy_level integer;coin_percent integer;max_hp bigint;
 ids_count integer;distinct_count integer;available_count integer;stamp timestamptz:=clock_timestamp();
 injury public.bf_solo_raid_injuries;award public.bf_solo_raid_awards;old_level integer;new_level integer;
 member record;member_count integer;pet_share integer;pet_xp_total integer;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if req is null then raise exception 'Request identity required';end if;
 perform pg_advisory_xact_lock(hashtextextended('solo-raid-user:'||uid::text,0));
 perform 1 from public.profiles where id=uid for update;
 select * into previous from public.bf_solo_raid_requests where user_id=uid and request_id=req;
 if found then
  if previous.payload<>payload then raise exception 'Retry identity used for a different action';end if;
  return previous.result||'{"already_applied":true}';
 end if;

 if p_action='create' then
  enemy_count:=(p_payload->>'enemy_count')::integer;
  enemy_level:=(p_payload->>'enemy_level')::integer;
  if enemy_count is null or enemy_level is null or enemy_count not between 1 and 5 or enemy_level not between 1 and 100000 then
   raise exception 'Choose 1–5 enemies and a level from 1 to 100,000';
  end if;
  if jsonb_typeof(p_payload->'card_ids')<>'array' then raise exception 'Choose at least one Care Den pet';end if;
  select count(*),count(distinct value) into ids_count,distinct_count
   from jsonb_array_elements_text(p_payload->'card_ids')x(value);
  if ids_count not between 1 and 5 or ids_count<>distinct_count then raise exception 'Choose 1–5 different pets';end if;
  if exists(select 1 from public.bf_solo_raid_dens where user_id=uid and status='active') then
   raise exception 'Finish or abandon your active Solo Raid Den first';
  end if;

  select count(*) into available_count
   from public.bf_active_animal_catalog a
   join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
    and nullif(trim(sd.image_path),'') is not null;
  if available_count<enemy_count then raise exception 'Not enough public-art animals are available in the catalog';end if;
  select jsonb_agg(public.bf_raid_template('animal:'||picked.id::text)
   ||jsonb_build_object('hp',enemy_level::bigint*1000))
   into enemy_list
   from (select a.id from public.bf_active_animal_catalog a
     join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
      and nullif(trim(sd.image_path),'') is not null
     order by gen_random_uuid() limit enemy_count)picked;
  max_hp:=enemy_count::bigint*enemy_level*1000;
  coin_percent:=public.bf_random_int(3)+1;
  insert into public.bf_solo_raid_dens(user_id,enemy_count,enemy_level,enemies,max_hp,total_damage,
   coin_percent,last_tick_at)
   values(uid,enemy_count,enemy_level,enemy_list,max_hp,0,coin_percent,date_trunc('hour',stamp))
   returning * into den;

  for card_value in select value::uuid from jsonb_array_elements_text(p_payload->'card_ids')x(value)
  loop
   perform pg_advisory_xact_lock(hashtextextended('raid-pet:'||card_value::text,0));
   select s.slot_number into slot from public.bf_care_pet_slots s
    join public.bf_companions cp on cp.card_id=s.card_id and cp.user_id=uid and cp.level between 2 and 100000
    join public.cards c on c.id=s.card_id and c.owner_id=uid and c.copies>0
    where s.user_id=uid and s.card_id=card_value for share of s,cp,c;
   if slot is null then raise exception 'Choose owned Animal or Fusion pets with claimed Care Den levels of at least 2';end if;
   if exists(select 1 from public.bf_room_raid_members rm where rm.card_id=card_value and rm.reserved) then
    raise exception 'A selected pet is already fighting in a Room Raid';
   end if;
   if exists(select 1 from public.bf_companions cp where cp.card_id=card_value and cp.user_id=uid and cp.injured_until>stamp) then
    raise exception 'A selected pet is injured in the Care Den; heal it before starting';
   end if;
   if exists(select 1 from public.bf_room_raid_injuries i where i.card_id=card_value and i.user_id=uid
    and i.injured_at<=stamp and least(i.recover_at,coalesce(i.paid_at,i.recover_at))>stamp) then
    raise exception 'A selected pet is recovering from another raid';
   end if;
   if exists(select 1 from public.bf_solo_raid_injuries i where i.card_id=card_value and i.user_id=uid
    and i.injured_at<=stamp and least(i.recover_at,coalesce(i.paid_at,i.recover_at))>stamp) then
    raise exception 'A selected pet needs recovery before starting another den';
   end if;
   pet_value:=public.bf_room_raid_pet(card_value,uid);
   insert into public.bf_solo_raid_pets(den_id,user_id,card_id,slot_number,pet)
    values(den.id,uid,card_value,slot,pet_value);
  end loop;
  result:=jsonb_build_object('den_id',den.id,'status','active');

 elsif p_action in('claim','abandon','recover') then
  select * into den from public.bf_solo_raid_dens
   where id=(p_payload->>'den_id')::uuid and user_id=uid for update;
  if den.id is null then raise exception 'Solo Raid Den unavailable';end if;
  if p_action='recover' then
   select * into injury from public.bf_solo_raid_injuries i
    where i.den_id=den.id and i.user_id=uid and i.card_id=(p_payload->>'card_id')::uuid
     and i.injured_at<=stamp and i.recover_at>stamp
     and least(i.recover_at,coalesce(i.paid_at,i.recover_at))>stamp
    order by i.injured_at desc limit 1 for update;
   if injury.id is null then raise exception 'This pet does not need recovery';end if;
   insert into public.bf_care_wallets(user_id) values(uid) on conflict do nothing;
   update public.bf_care_wallets set food=food-injury.food
    where user_id=uid and food>=injury.food;
   if not found then raise exception 'Not enough food; the pet will recover automatically';end if;
   update public.bf_solo_raid_injuries set paid_at=stamp where id=injury.id;
   result:=jsonb_build_object('den_id',den.id,'recovered_card_id',injury.card_id,'food_spent',injury.food);
  elsif p_action='abandon' then
   if den.status<>'active' then raise exception 'This den is no longer active';end if;
   update public.bf_solo_raid_dens set status='abandoned',completed_at=stamp where id=den.id;
   update public.bf_solo_raid_pets set status='withdrawn' where den_id=den.id and status='active';
   result:=jsonb_build_object('den_id',den.id,'status','abandoned');
  else
   if den.status<>'defeated' then raise exception 'Defeat all enemies before claiming the reward';end if;
   select * into award from public.bf_solo_raid_awards where den_id=den.id and user_id=uid for update;
   if award.den_id is null then raise exception 'The den reward is unavailable';end if;
   if award.claimed_at is not null then
    result:=jsonb_build_object('den_id',den.id,'reward',award.receipt,'already_applied',true);
   else
    select level into old_level from public.profiles where id=uid;
    if award.coin_reward>0 then
     perform public.bf_credit_coins(uid,'solo-raid:'||den.id,'care',award.coin_reward,
      jsonb_build_object('den_id',den.id,'coin_percent',den.coin_percent,'enemy_hp',den.max_hp));
    end if;
    update public.profiles set total_xp=total_xp+award.account_xp,
     level=public.level_for_xp(total_xp+award.account_xp) where id=uid returning level into new_level;
    select count(*) into member_count from public.bf_solo_raid_pets where den_id=den.id;
    if member_count<1 then raise exception 'The den team is unavailable; reward is retained';end if;
    pet_xp_total:=award.pet_xp;
    for member in select p.card_id,row_number() over(order by p.slot_number)::integer as roster_order
     from public.bf_solo_raid_pets p where p.den_id=den.id order by p.slot_number
    loop
     pet_share:=pet_xp_total/member_count+
      case when member.roster_order<=mod(pet_xp_total,member_count) then 1 else 0 end;
     if member.card_id is not null then
      update public.bf_companions cp set xp=cp.xp+pet_share
       from public.cards c where cp.card_id=member.card_id and cp.user_id=uid
        and c.id=cp.card_id and c.owner_id=uid and c.copies>0;
     end if;
    end loop;
    result:=jsonb_build_object('den_id',den.id,'reward',jsonb_build_object(
     'coins',award.coin_reward,'coin_percent',den.coin_percent,'account_xp',award.account_xp,
     'pet_xp',award.pet_xp,'pet_count',member_count,'level_before',old_level,'level_after',new_level));
    update public.bf_solo_raid_awards set claimed_at=stamp,receipt=result->'reward' where den_id=den.id;
   end if;
  end if;
 else
  raise exception 'Unknown Solo Raid Den action';
 end if;
 insert into public.bf_solo_raid_requests(user_id,request_id,payload,result) values(uid,req,payload,result);
 return result;
end $$;

revoke all on function public.bf_solo_raid_state(),public.bf_solo_raid_action(text,jsonb),
 public.bf_solo_raid_advance(uuid) from public,anon;
grant execute on function public.bf_solo_raid_state(),public.bf_solo_raid_action(text,jsonb),
 public.bf_solo_raid_advance(uuid) to authenticated,service_role;
revoke execute on function public.bf_solo_raid_state(),public.bf_solo_raid_action(text,jsonb) from service_role;
revoke all on function public.bf_solo_raid_reservation_guard(),public.bf_solo_raid_pet_departure()
 from public,anon,authenticated;

commit;
