begin;

do $test$
declare
 advance_body text;
 manual_body text;
 claim_body text;
 advance_calls integer;
 manual_calls integer;
begin
  if public.bf_solo_raid_team_reward(1000,1)<>500
     or public.bf_solo_raid_team_reward(1000,2)<>400
     or public.bf_solo_raid_team_reward(1000,3)<>300
     or public.bf_solo_raid_team_reward(1000,4)<>200
     or public.bf_solo_raid_team_reward(1000,5)<>100 then
   raise exception 'Solo Raid defeat rewards must pay half the old one-pet amount while preserving the team-size curve';
 end if;
  if public.bf_solo_raid_team_reward(101,1)<>50
     or public.bf_solo_raid_team_reward(101,2)<>40
     or public.bf_solo_raid_team_reward(101,3)<>30
     or public.bf_solo_raid_team_reward(101,4)<>20
     or public.bf_solo_raid_team_reward(101,5)<>10 then
   raise exception 'Odd reward values must round down consistently at every team size';
 end if;

 advance_body:=pg_get_functiondef('public.bf_solo_raid_advance(uuid)'::regprocedure);
 manual_body:=pg_get_functiondef('public.bf_solo_raid_manual_tap(jsonb)'::regprocedure);
 claim_body:=pg_get_functiondef('public.bf_solo_raid_action(text,jsonb)'::regprocedure);
  advance_calls:=(length(advance_body)-length(replace(advance_body,'public.bf_solo_raid_team_reward(','')))
   /length('public.bf_solo_raid_team_reward(');
  manual_calls:=(length(manual_body)-length(replace(manual_body,'public.bf_solo_raid_team_reward(','')))
   /length('public.bf_solo_raid_team_reward(');
  if advance_calls<>3 or manual_calls<>3 then
   raise exception 'Passive and manual defeat settlement must apply the halved team reward to coins, account XP, and pet XP';
 end if;
 if position('pet_share:=pet_xp_total/member_count' in claim_body)=0
    or position('mod(pet_xp_total,member_count)' in claim_body)=0 then
  raise exception 'Total Pet XP must be split evenly across the selected raid team';
 end if;
  if position('''reward'',award.receipt,''already_applied'',true' in claim_body)=0
     or position('set claimed_at=stamp,receipt=result->''reward''' in claim_body)=0 then
   raise exception 'Claim retries must return the saved reduced reward receipt without applying it again';
  end if;
end
$test$;

rollback;
