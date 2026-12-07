begin;

create or replace function public.bf_bible_claim(p_user uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
 s public.bf_bible_progress;
 r jsonb;
 before_level integer;
 after_level integer;
 base_total integer;
 new_total integer;
 reward_multiplier integer;
 reward_xp integer;
 previous_xp_skip text;
 previous_account_xp_skip text;
 crate boolean;
begin
 if p_user is null or p_request is null then raise exception 'Sign in to claim';end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select * into s from public.bf_bible_progress where user_id=p_user for update;
 select receipt into r from public.bf_bible_claims where user_id=p_user and request_id=p_request;
 if r is not null then return r;end if;
 if s.user_id is null or s.seconds<600 then raise exception 'Complete 10 eligible reading minutes before claiming';end if;

 reward_multiplier:=case
  when public.bf_user_reward_bonus_active(p_user,clock_timestamp()) then 2
  else 1
 end;
 reward_xp:=1000*reward_multiplier;
 select level,total_xp into before_level,base_total from public.profiles where id=p_user for update;
 new_total:=base_total+reward_xp;
 after_level:=public.level_for_xp(new_total);

 -- Apply the same active reward multiplier to XP and coins exactly once.
 -- Suppress the profile trigger while writing this pre-multiplied XP amount.
 previous_xp_skip:=current_setting('bf.weekend_skip_xp',true);
 previous_account_xp_skip:=current_setting('bf.weekend_skip_account_xp',true);
 perform set_config('bf.weekend_skip_xp','true',true);
 perform set_config('bf.weekend_skip_account_xp','true',true);
 update public.profiles set total_xp=new_total,level=after_level
  where id=p_user returning total_xp,level into new_total,after_level;
 perform set_config('bf.weekend_skip_xp',coalesce(previous_xp_skip,''),true);
 perform set_config('bf.weekend_skip_account_xp',coalesce(previous_account_xp_skip,''),true);

 perform public.bf_credit_coins(
  p_user,'bible-claim:'||p_request,'bible',reward_xp,
  jsonb_build_object(
   'account_xp',reward_xp,
   'base_account_xp',1000,
   'base_coin_reward',1000,
   'reward_bonus_multiplier',reward_multiplier,
   'fixed_coin_reward',true
  )
 );
 crate:=mod(s.successful_claims+1,6)=0;
 update public.bf_bible_progress set seconds=0,successful_claims=successful_claims+1,
  sealed_crates=sealed_crates+case when crate then 1 else 0 end,last_heartbeat_at=null,lease_until=null,was_active=false
  where user_id=p_user returning * into s;
 r:=jsonb_build_object(
  'seconds',0,'account_xp',reward_xp,'coins',reward_xp,
  'reward_bonus_multiplier',reward_multiplier,
  'level_before',before_level,'level_after',after_level,
  'claims_until_crate',6-mod(s.successful_claims,6),'sealed_crates',s.sealed_crates,'crate_awarded',crate
 );
 insert into public.bf_bible_claims(user_id,request_id,receipt) values(p_user,p_request,r);
 return r;
end $$;

revoke all on function public.bf_bible_claim(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_bible_claim(uuid,uuid) to service_role;
notify pgrst,'reload schema';

commit;
