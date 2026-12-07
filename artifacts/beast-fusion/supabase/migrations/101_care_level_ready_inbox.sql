begin;

create table public.bf_care_level_notifications(
 user_id uuid not null references auth.users(id) on delete cascade,
 card_id uuid not null references public.bf_companions(card_id) on delete cascade,
 level integer not null check(level between 1 and 100000),
 message_id uuid unique references public.bf_inbox_messages(id) on delete set null,
 created_at timestamptz not null default clock_timestamp(),
 primary key(user_id,card_id,level)
);
alter table public.bf_care_level_notifications enable row level security;
revoke all on public.bf_care_level_notifications from public,anon,authenticated;

alter table public.bf_inbox_messages drop constraint bf_inbox_messages_action_path_check;
alter table public.bf_inbox_messages add constraint bf_inbox_messages_action_path_check
 check(action_path is null or action_path in('/collection','/care')
  or action_path~'^/admin[?]review=[0-9a-f-]{36}$'
  or action_path~'^/raid[?]event=[0-9a-f-]{36}$');

create function public.bf_care_send_level_notice(p_user uuid,p_card uuid,p_level integer) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare notice_message uuid;pet_name text;
begin
 if p_user is null or p_card is null or p_level is null or p_level<1 then return;end if;
 insert into public.bf_care_level_notifications(user_id,card_id,level)
  values(p_user,p_card,p_level) on conflict do nothing;
 if not found then return;end if;

 select coalesce(nullif(cp.nickname,''),nullif(c.shared_name,''),c.name)
  into pet_name
  from public.bf_companions cp join public.cards c on c.id=cp.card_id
  where cp.card_id=p_card and cp.user_id=p_user;
 if pet_name is null then raise exception 'Care Den pet not found';end if;

 insert into public.bf_inbox_messages(sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path)
  values('Care Den',gen_random_uuid(),'player',p_user,'Care Den level-up ready',
   pet_name||' is ready to level up. Claim this pet''s level-up in the Care Den to receive its reward and resume passive XP.',
   '[]',jsonb_build_object('care_level_ready',true,'card_id',p_card,'level',p_level),'/care')
  returning id into notice_message;
 insert into public.bf_inbox_recipients(user_id,message_id) values(p_user,notice_message);
 update public.bf_care_level_notifications set message_id=notice_message
  where user_id=p_user and card_id=p_card and level=p_level;
end $$;

create function public.bf_care_level_ready_notice_trigger() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.xp>=200+(new.level-1)*50 then
  if tg_op='INSERT'
    or old.level is distinct from new.level
    or old.xp<200+(old.level-1)*50 then
   perform public.bf_care_send_level_notice(new.user_id,new.card_id,new.level);
  end if;
 end if;
 return new;
end $$;

create trigger care_level_ready_inbox
 after insert or update of xp,level on public.bf_companions
 for each row execute function public.bf_care_level_ready_notice_trigger();

-- Send a one-time notice for pets that had already reached their claim
-- threshold before this notification feature was installed.
do $backfill$
declare p record;
begin
 for p in select user_id,card_id,level from public.bf_companions
  where xp>=200+(level-1)*50
 loop
  perform public.bf_care_send_level_notice(p.user_id,p.card_id,p.level);
 end loop;
end $backfill$;

revoke all on function public.bf_care_send_level_notice(uuid,uuid,integer),
 public.bf_care_level_ready_notice_trigger() from public,anon,authenticated;

notify pgrst,'reload schema';
commit;
