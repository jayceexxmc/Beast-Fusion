begin;
-- Return only this account's blocking table metadata, never hands or invite tokens.
create function public.bf_mini_current() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in to play'; end if;
 select jsonb_build_object('id',r.id,'game',r.game,'status',r.status) into result
 from public.bf_mini_rooms r join public.bf_mini_seats s on s.room_id=r.id
 where s.user_id=auth.uid() and not s.forfeited and
  (r.status in('preparing','active') or (r.status='waiting' and r.expires_at>clock_timestamp()))
 order by r.created_at desc limit 1;
 return jsonb_build_object('room',result);
end $$;
revoke all on function public.bf_mini_current() from public,anon,authenticated;
grant execute on function public.bf_mini_current() to authenticated;

alter table public.bf_crate_openings add column food integer not null default 0 check(food between 0 and 10);
-- Preserve the existing transactional purchase, copy-stacking and cell bonus.
do $$
declare definition text;old text;
begin
 definition:=pg_get_functiondef('public.bf_economy_action(text,jsonb)'::regprocedure);
 old:='if public.bf_random_int(20)=0 then';
 if position(old in definition)=0 then raise exception 'Unexpected crate purchase definition'; end if;
 definition:=replace(definition,old,
  'update public.bf_crate_openings set food=public.bf_random_int(10)+1 where id=o.id returning * into o;
   update public.bf_care_wallets set food=food+o.food where user_id=uid;
   if public.bf_random_int(20)=0 then');
 execute definition;
 definition:=pg_get_functiondef('public.bf_economy_state()'::regprocedure);
 old:='jsonb_build_object(''fusion_cells'',o.fusion_cells)';
 if position(old in definition)=0 then raise exception 'Unexpected crate history definition'; end if;
 definition:=replace(definition,old,'jsonb_build_object(''fusion_cells'',o.fusion_cells,''food'',o.food)');
 execute definition;
end $$;
commit;
