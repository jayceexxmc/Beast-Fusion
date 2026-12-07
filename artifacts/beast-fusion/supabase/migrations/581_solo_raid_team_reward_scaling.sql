begin;

create or replace function public.bf_solo_raid_team_reward(p_base_reward integer,p_team_size integer)
returns integer
language plpgsql
immutable
parallel safe
as $$
begin
 if p_base_reward<0 then raise exception 'Solo Raid reward cannot be negative';end if;
 if p_team_size not between 1 and 5 then raise exception 'Solo Raid team must contain 1–5 selected pets';end if;
 return floor(p_base_reward::numeric*(6-p_team_size)/5)::integer;
end
$$;
revoke all on function public.bf_solo_raid_team_reward(integer,integer) from public,anon,authenticated,service_role;

do $patch$
declare body text;old_text text;new_text text;occurrences integer;
begin
 body:=pg_get_functiondef('public.bf_solo_raid_advance(uuid)'::regprocedure);
 old_text:='bf_solo_raid_team_reward(((d.max_hp*d.coin_percent)/100)::integer';
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences=0 then
  old_text:='((d.max_hp*d.coin_percent)/100)::integer';
  occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
  if occurrences<>3 then raise exception 'Unexpected Solo Raid hourly reward expressions: % matches',occurrences;end if;
  new_text:='public.bf_solo_raid_team_reward(((d.max_hp*d.coin_percent)/100)::integer,(select count(*)::integer from public.bf_solo_raid_pets where den_id=d.id))';
  body:=replace(body,old_text,new_text);
  execute body;
 elsif occurrences<>3 then
  raise exception 'Solo Raid hourly team reward is only partially installed: % calls',occurrences;
 end if;

 body:=pg_get_functiondef('public.bf_solo_raid_manual_tap(jsonb)'::regprocedure);
 old_text:='bf_solo_raid_team_reward(((den.max_hp*den.coin_percent)/100)::integer';
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences=0 then
  old_text:='((den.max_hp*den.coin_percent)/100)::integer';
  occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
  if occurrences<>3 then raise exception 'Unexpected Solo Raid manual-tap reward expressions: % matches',occurrences;end if;
  new_text:='public.bf_solo_raid_team_reward(((den.max_hp*den.coin_percent)/100)::integer,(select count(*)::integer from public.bf_solo_raid_pets where den_id=den.id))';
  body:=replace(body,old_text,new_text);
  execute body;
 elsif occurrences<>3 then
  raise exception 'Solo Raid manual-tap team reward is only partially installed: % calls',occurrences;
 end if;
end
$patch$;

notify pgrst,'reload schema';
commit;
