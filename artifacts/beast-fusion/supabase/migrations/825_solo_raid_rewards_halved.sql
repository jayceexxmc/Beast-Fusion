begin;

-- Keep the existing team-size curve, but start all defeat rewards at half of
-- the former one-pet amount. Existing saved awards and claim receipts remain
-- unchanged; this affects future Solo Raid Den defeats only.
create or replace function public.bf_solo_raid_team_reward(p_base_reward integer,p_team_size integer)
returns integer
language plpgsql
immutable
parallel safe
as $$
begin
 if p_base_reward<0 then raise exception 'Solo Raid reward cannot be negative';end if;
 if p_team_size not between 1 and 5 then raise exception 'Solo Raid team must contain 1–5 selected pets';end if;
 return floor(p_base_reward::numeric*(6-p_team_size)/10)::integer;
end
$$;
revoke all on function public.bf_solo_raid_team_reward(integer,integer) from public,anon,authenticated,service_role;

do $assert$
declare advance_body text;manual_body text;advance_calls integer;manual_calls integer;
begin
 advance_body:=pg_get_functiondef('public.bf_solo_raid_advance(uuid)'::regprocedure);
 manual_body:=pg_get_functiondef('public.bf_solo_raid_manual_tap(jsonb)'::regprocedure);
 advance_calls:=(length(advance_body)-length(replace(advance_body,'public.bf_solo_raid_team_reward(','')))
  /length('public.bf_solo_raid_team_reward(');
 manual_calls:=(length(manual_body)-length(replace(manual_body,'public.bf_solo_raid_team_reward(','')))
  /length('public.bf_solo_raid_team_reward(');
 if advance_calls<>3 or manual_calls<>3 then
  raise exception 'Both Solo Raid defeat paths must apply the halved team reward to all three award fields; found %, % calls',advance_calls,manual_calls;
 end if;
end
$assert$;

notify pgrst,'reload schema';
commit;
