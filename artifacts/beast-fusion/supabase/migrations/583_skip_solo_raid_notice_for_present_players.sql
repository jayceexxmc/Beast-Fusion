begin;

create table if not exists public.bf_solo_raid_page_presence (
  user_id uuid not null references auth.users(id) on delete cascade,
  den_id uuid not null references public.bf_solo_raid_dens(id) on delete cascade,
  session_id uuid not null,
  last_seen_at timestamptz not null default clock_timestamp(),
  primary key(user_id,session_id)
);
create index if not exists bf_solo_raid_page_presence_recent
  on public.bf_solo_raid_page_presence(user_id,den_id,last_seen_at desc);
alter table public.bf_solo_raid_page_presence enable row level security;
revoke all on public.bf_solo_raid_page_presence from public,anon,authenticated;

create or replace function public.bf_solo_raid_presence_set(p_open boolean,p_den_id uuid,p_session_id uuid)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare uid uuid:=auth.uid();
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_session_id is null then raise exception 'Solo Raid session is required';end if;
 if p_open then
  if p_den_id is null then raise exception 'Solo Raid Den is required';end if;
  insert into public.bf_solo_raid_page_presence(user_id,den_id,session_id,last_seen_at)
   select uid,d.id,p_session_id,clock_timestamp()
   from public.bf_solo_raid_dens d
   where d.id=p_den_id and d.user_id=uid and d.status='active'
  on conflict(user_id,session_id) do update
   set den_id=excluded.den_id,last_seen_at=excluded.last_seen_at;
  delete from public.bf_solo_raid_page_presence
   where user_id=uid and last_seen_at<clock_timestamp()-interval '5 minutes';
 else
  delete from public.bf_solo_raid_page_presence where user_id=uid and session_id=p_session_id;
 end if;
end
$$;
revoke all on function public.bf_solo_raid_presence_set(boolean,uuid,uuid) from public,anon;
grant execute on function public.bf_solo_raid_presence_set(boolean,uuid,uuid) to authenticated;

create or replace function public.bf_solo_raid_send_victory_notice(p_user uuid,p_den uuid,p_enemy_count integer)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare message_id uuid:=gen_random_uuid();
begin
 if exists(
  select 1 from public.bf_solo_raid_page_presence s
  where s.user_id=p_user and s.den_id=p_den
    and s.last_seen_at>clock_timestamp()-interval '90 seconds'
 ) then return;end if;
 insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
  values(message_id,'Raid Dens',md5('solo-den-victory:'||p_den)::uuid,'player',p_user,
   'Solo Raid Den defeated','You defeated all '||p_enemy_count||' animals. Claim your coins, account XP and shared pet XP on the Solo Raid Den page.','[]',
   jsonb_build_object('solo_raid_den',p_den));
 insert into public.bf_inbox_recipients(user_id,message_id) values(p_user,message_id);
end
$$;
revoke all on function public.bf_solo_raid_send_victory_notice(uuid,uuid,integer) from public,anon,authenticated,service_role;

do $patch$
declare body text;old_text text;new_text text;occurrences integer;
begin
 body:=pg_get_functiondef('public.bf_solo_raid_advance(uuid)'::regprocedure);
 old_text:=$old$    message_id:=gen_random_uuid();
    insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
     values(message_id,'Raid Dens',md5('solo-den-victory:'||d.id)::uuid,'player',d.user_id,
      'Solo Raid Den defeated','You defeated all '||d.enemy_count||' animals. Claim your coins, account XP and shared pet XP on the Solo Raid Den page.','[]',
      jsonb_build_object('solo_raid_den',d.id));
    insert into public.bf_inbox_recipients(user_id,message_id) values(d.user_id,message_id);$old$;
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences=1 then
  new_text:='    perform public.bf_solo_raid_send_victory_notice(d.user_id,d.id,d.enemy_count);';
  body:=replace(body,old_text,new_text);
  execute body;
 elsif occurrences<>0 then
  raise exception 'Unexpected hourly Solo Raid victory notice block count: %',occurrences;
 elsif position('bf_solo_raid_send_victory_notice(d.user_id,d.id,d.enemy_count)' in body)=0 then
  raise exception 'Hourly Solo Raid victory notice is not protected by page presence';
 end if;

 body:=pg_get_functiondef('public.bf_solo_raid_manual_tap(jsonb)'::regprocedure);
 old_text:=$old$  message_id:=gen_random_uuid();
  insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
   values(message_id,'Raid Dens',md5('solo-den-victory:'||den.id)::uuid,'player',uid,
    'Solo Raid Den defeated','You defeated all '||den.enemy_count||' animals. Claim your coins, account XP and shared pet XP on the Solo Raid Den page.','[]',
    jsonb_build_object('solo_raid_den',den.id));
  insert into public.bf_inbox_recipients(user_id,message_id) values(uid,message_id);$old$;
 occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
 if occurrences=1 then
  new_text:='  perform public.bf_solo_raid_send_victory_notice(uid,den.id,den.enemy_count);';
  body:=replace(body,old_text,new_text);
  execute body;
 elsif occurrences<>0 then
  raise exception 'Unexpected manual-tap Solo Raid victory notice block count: %',occurrences;
 elsif position('bf_solo_raid_send_victory_notice(uid,den.id,den.enemy_count)' in body)=0 then
  raise exception 'Manual-tap Solo Raid victory notice is not protected by page presence';
 end if;
end
$patch$;

notify pgrst,'reload schema';
commit;
