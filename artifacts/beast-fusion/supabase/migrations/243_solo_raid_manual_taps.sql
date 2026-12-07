begin;

create or replace function public.bf_solo_raid_manual_tap(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
set timezone='UTC'
as $$
declare
 uid uuid:=auth.uid();
 req uuid:=(p_payload->>'request_id')::uuid;
 payload jsonb:=jsonb_build_object('action','manual_tap','args',p_payload-'request_id');
 previous public.bf_solo_raid_requests;
 den public.bf_solo_raid_dens;
 member record;
 tap_count integer;
 raw_damage numeric;
 raw_total numeric:=0;
 floored_total bigint:=0;
 per_tap_damage bigint:=0;
 fractional_bonus bigint:=0;
 pet_damage bigint;
 desired_damage bigint;
 remaining_damage bigint;
 actual_damage bigint;
 damage_applied bigint:=0;
 stamp timestamptz:=clock_timestamp();
 message_id uuid;
 result jsonb;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if req is null then raise exception 'Request identity required';end if;
 if nullif(p_payload->>'den_id','') is null then raise exception 'Solo Raid Den identity required';end if;
 if coalesce(p_payload->>'taps','') !~ '^[0-9]{1,2}$' then raise exception 'Tap count must be between 1 and 20';end if;
 tap_count:=(p_payload->>'taps')::integer;
 if tap_count not between 1 and 20 then raise exception 'Tap count must be between 1 and 20';end if;

 perform pg_advisory_xact_lock(hashtextextended('solo-raid-user:'||uid::text,0));
 perform 1 from public.profiles where id=uid for update;
 select * into previous from public.bf_solo_raid_requests where user_id=uid and request_id=req;
 if found then
  if previous.payload<>payload then raise exception 'Retry identity used for a different action';end if;
  return previous.result||'{"already_applied":true}';
 end if;

 select * into den from public.bf_solo_raid_dens
  where id=(p_payload->>'den_id')::uuid and user_id=uid for update;
 if den.id is null then raise exception 'Solo Raid Den unavailable';end if;
 if den.status='defeated' then
  result:=jsonb_build_object('den_id',den.id,'status','defeated','taps',0,
   'damage',0,'damage_per_tap',0,'total_damage',den.total_damage);
  insert into public.bf_solo_raid_requests(user_id,request_id,payload,result)
   values(uid,req,payload,result);
  return result;
 end if;
 if den.status<>'active' then raise exception 'This den is no longer active';end if;

 -- Injured or withdrawn pets do not join manual attacks. A tap damages with
 -- every currently eligible pet, keeping the team’s combined power useful.
 for member in
  select p.* from public.bf_solo_raid_pets p
   where p.den_id=den.id and p.user_id=uid and p.status='active' and p.card_id is not null
    and not exists(select 1 from public.bf_solo_raid_injuries i
     where i.user_id=uid and i.card_id=p.card_id and i.injured_at<=stamp
      and least(i.recover_at,coalesce(i.paid_at,i.recover_at))>stamp)
   order by p.slot_number for update of p
 loop
  raw_damage:=coalesce(nullif(member.pet->>'level','')::numeric,0)
   *coalesce(nullif(member.pet->>'damage_multiplier','')::numeric,1);
  if raw_damage<=0 then continue;end if;
  raw_total:=raw_total+raw_damage;
  floored_total:=floored_total+floor(raw_damage)::bigint;
 end loop;
 per_tap_damage:=floor(raw_total)::bigint;
 fractional_bonus:=per_tap_damage-floored_total;
 if per_tap_damage<=0 then raise exception 'No active, uninjured pets are available to strike';end if;

 remaining_damage:=greatest(0,den.max_hp-den.total_damage);
 for member in
  select p.* from public.bf_solo_raid_pets p
   where p.den_id=den.id and p.user_id=uid and p.status='active' and p.card_id is not null
    and not exists(select 1 from public.bf_solo_raid_injuries i
     where i.user_id=uid and i.card_id=p.card_id and i.injured_at<=stamp
      and least(i.recover_at,coalesce(i.paid_at,i.recover_at))>stamp)
   order by p.slot_number for update of p
 loop
  raw_damage:=coalesce(nullif(member.pet->>'level','')::numeric,0)
   *coalesce(nullif(member.pet->>'damage_multiplier','')::numeric,1);
  if raw_damage<=0 then continue;end if;
  pet_damage:=floor(raw_damage)::bigint;
  -- Allocate any fractional Mythical damage once per tap, consistently
  -- across batches, so retry and batch size cannot alter total damage.
  if fractional_bonus>0 and raw_damage>floor(raw_damage) then
   pet_damage:=pet_damage+1;
   fractional_bonus:=fractional_bonus-1;
  end if;
  desired_damage:=pet_damage*tap_count;
  actual_damage:=least(remaining_damage,desired_damage);
  if actual_damage>0 then
   update public.bf_solo_raid_pets set damage=damage+actual_damage
    where den_id=den.id and slot_number=member.slot_number;
   damage_applied:=damage_applied+actual_damage;
   remaining_damage:=remaining_damage-actual_damage;
  end if;
  exit when remaining_damage<=0;
 end loop;

 update public.bf_solo_raid_dens
  set total_damage=least(max_hp,total_damage+damage_applied)
  where id=den.id returning * into den;
 if den.total_damage>=den.max_hp then
  update public.bf_solo_raid_dens set status='defeated',completed_at=stamp where id=den.id;
  den.status:='defeated';den.completed_at:=stamp;
  update public.bf_solo_raid_pets set status='completed' where den_id=den.id and status='active';
  insert into public.bf_solo_raid_awards(den_id,user_id,coin_reward,account_xp,pet_xp)
   values(den.id,uid,((den.max_hp*den.coin_percent)/100)::integer,
    (den.enemy_count::integer*den.enemy_level*100),(den.enemy_count::integer*den.enemy_level*100))
   on conflict(den_id) do nothing;
  message_id:=gen_random_uuid();
  insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
   values(message_id,'Raid Dens',md5('solo-den-victory:'||den.id)::uuid,'player',uid,
    'Solo Raid Den defeated','You defeated all '||den.enemy_count||' animals. Claim your coins, account XP and shared pet XP on the Solo Raid Den page.','[]',
    jsonb_build_object('solo_raid_den',den.id));
  insert into public.bf_inbox_recipients(user_id,message_id) values(uid,message_id);
 end if;

 result:=jsonb_build_object('den_id',den.id,'status',den.status,'taps',tap_count,
  'damage',damage_applied,'damage_per_tap',per_tap_damage,'total_damage',den.total_damage);
 insert into public.bf_solo_raid_requests(user_id,request_id,payload,result)
  values(uid,req,payload,result);
 return result;
end $$;

revoke all on function public.bf_solo_raid_manual_tap(jsonb) from public,anon,service_role;
grant execute on function public.bf_solo_raid_manual_tap(jsonb) to authenticated;
notify pgrst,'reload schema';

commit;
