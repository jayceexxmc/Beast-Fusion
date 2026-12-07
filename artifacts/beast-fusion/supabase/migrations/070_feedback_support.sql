begin;
create table public.bf_feedback_tickets (
 id uuid primary key, user_id uuid not null references public.profiles(id) on delete cascade,
 player_name text not null,
 subject text not null check(length(btrim(subject)) between 1 and 160),
 category text not null check(category in('account','bug','content','feature','other')),
 status text not null default 'open' check(status in('open','in_progress','answered','closed')),
 last_reply_role text not null check(last_reply_role in('player','admin')),
 last_reply_at timestamptz not null default clock_timestamp(),
 player_read_at timestamptz not null default clock_timestamp(),
 admin_read_at timestamptz,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 version integer not null default 1 check(version>0)
);
create index bf_feedback_by_player on public.bf_feedback_tickets(user_id,updated_at desc,id desc);
create index bf_feedback_by_admin on public.bf_feedback_tickets(status,updated_at desc,id desc);
create table public.bf_feedback_replies (
 id uuid primary key,
 ticket_id uuid not null references public.bf_feedback_tickets(id) on delete cascade,
 author_id uuid not null references public.profiles(id) on delete cascade,
 author_name text not null,
 author_role text not null check(author_role in('player','admin')),
 body text not null check(length(btrim(body)) between 1 and 10000),
 created_at timestamptz not null default clock_timestamp(),
 unique(ticket_id,id)
);
create index bf_feedback_reply_history on public.bf_feedback_replies(ticket_id,created_at,id);
alter table public.bf_feedback_tickets enable row level security;
alter table public.bf_feedback_replies enable row level security;
create policy bf_feedback_ticket_read on public.bf_feedback_tickets for select to authenticated using(user_id=auth.uid() or public.bf_is_admin());
create policy bf_feedback_reply_read on public.bf_feedback_replies for select to authenticated using(
 public.bf_is_admin() or exists(select 1 from public.bf_feedback_tickets t where t.id=ticket_id and t.user_id=auth.uid()));
revoke all on public.bf_feedback_tickets,public.bf_feedback_replies from public,anon,authenticated;
grant select on public.bf_feedback_tickets,public.bf_feedback_replies to authenticated;

create function public.bf_feedback_ticket_json(p_id uuid) returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object('id',t.id,'subject',t.subject,'category',t.category,'status',t.status,
  'player_name',coalesce(p.username,t.player_name),'created_at',t.created_at,'updated_at',t.updated_at,'version',t.version,
  'last_message',r.body,'last_author_role',t.last_reply_role,
  'unread',case when public.bf_is_admin() then t.last_reply_role='player' and t.last_reply_at>coalesce(t.admin_read_at,'-infinity'::timestamptz)
   else t.last_reply_role='admin' and t.last_reply_at>t.player_read_at end,
  'reply_count',(select count(*) from public.bf_feedback_replies rr where rr.ticket_id=t.id))
 from public.bf_feedback_tickets t join public.profiles p0 on p0.id=t.user_id left join public.profiles p on p.id=p0.id
 left join public.bf_feedback_replies r on r.ticket_id=t.id and r.id=(select rr.id from public.bf_feedback_replies rr where rr.ticket_id=t.id order by rr.created_at desc,rr.id desc limit 1)
 where t.id=p_id
$$;
create function public.bf_feedback_list(p_mode text default 'mine',p_filter text default 'all',p_page integer default 0) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();adm boolean;total integer;page integer;items jsonb;
begin
 if uid is null then raise exception 'Sign in to view feedback';end if;
 adm:=public.bf_is_admin();
 if p_mode not in('mine','all') or p_filter not in('open','in_progress','answered','closed','all') or p_page is null or p_page not between 0 and 1000 then raise exception 'Invalid feedback list';end if;
 if p_mode='all' and not adm then raise exception 'Administrator access required';end if;
 select count(*) into total from public.bf_feedback_tickets t where
  (p_mode='all' or t.user_id=uid) and (p_filter='all' or t.status=p_filter);
 page:=least(p_page,greatest(0,(total-1)/20));
 select coalesce(jsonb_agg(public.bf_feedback_ticket_json(id) order by updated_at desc,id desc),'[]'::jsonb) into items from
  (select t.id,t.updated_at from public.bf_feedback_tickets t where (p_mode='all' or t.user_id=uid) and (p_filter='all' or t.status=p_filter)
   order by t.updated_at desc,t.id desc limit 20 offset page*20) q;
 return jsonb_build_object('tickets',items,'total',total,'page',page,'page_size',20,'is_admin',adm);
end $$;
create function public.bf_feedback_thread(p_ticket uuid) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();t public.bf_feedback_tickets;msgs jsonb;adm boolean;
begin
 if uid is null then raise exception 'Sign in to open support messages';end if;
 adm:=public.bf_is_admin();select * into t from public.bf_feedback_tickets where id=p_ticket and (user_id=uid or adm) for update;
 if t.id is null then raise exception 'Feedback conversation not found';end if;
 if adm then update public.bf_feedback_tickets set admin_read_at=clock_timestamp() where id=p_ticket;
 else update public.bf_feedback_tickets set player_read_at=clock_timestamp() where id=p_ticket;end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'author_name',coalesce(p.username,m.author_name),'author_role',m.author_role,'body',m.body,'created_at',m.created_at) order by m.created_at,m.id),'[]'::jsonb)
 into msgs from public.bf_feedback_replies m left join public.profiles p on p.id=m.author_id where m.ticket_id=p_ticket;
 return jsonb_build_object('ticket',public.bf_feedback_ticket_json(p_ticket),'replies',msgs);
end $$;
create function public.bf_feedback_create(p_payload jsonb) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();pid uuid;topic text;msg text;category text;old public.bf_feedback_tickets;
begin
 if uid is null then raise exception 'Sign in to send feedback';end if;
 if jsonb_typeof(p_payload)<>'object' or jsonb_typeof(p_payload->'subject')<>'string' or jsonb_typeof(p_payload->'body')<>'string' then raise exception 'Enter a subject and message';end if;
 pid:=(p_payload->>'id')::uuid;topic:=btrim(p_payload->>'subject');msg:=btrim(p_payload->>'body');category:=p_payload->>'category';
 if pid is null or length(topic) not between 1 and 160 or length(msg) not between 15 and 5000 or category not in('account','bug','content','feature','other') then raise exception 'Add a subject and message (15–5,000 characters), and choose a category';end if;
 perform pg_advisory_xact_lock(hashtextextended('feedback-user:'||uid,0));
 select * into old from public.bf_feedback_tickets where id=pid for update;
 if old.id is not null then
  if old.user_id<>uid or old.subject<>topic or old.category<>category then raise exception 'This request ID is already in use';end if;
  if exists(select 1 from public.bf_feedback_replies where ticket_id=pid and author_id=uid and body=msg) then return jsonb_build_object('ticket',public.bf_feedback_ticket_json(pid));end if;
  raise exception 'This request ID was already used';
 end if;
 if (select count(*) from public.bf_feedback_tickets where user_id=uid and created_at>clock_timestamp()-interval '1 hour')>=20 then raise exception 'Please wait before sending more feedback';end if;
 insert into public.bf_feedback_tickets(id,user_id,player_name,subject,category,status,last_reply_role)
 values(pid,uid,(select username from public.profiles where id=uid),topic,category,'open','player');
 insert into public.bf_feedback_replies(id,ticket_id,author_id,author_name,author_role,body)
 values(pid,pid,uid,(select username from public.profiles where id=uid),'player',msg);
 return jsonb_build_object('ticket',public.bf_feedback_ticket_json(pid));
end $$;
create function public.bf_feedback_reply(p_ticket uuid,p_request uuid,p_body text) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();adm boolean;t public.bf_feedback_tickets;reply public.bf_feedback_replies;
begin
 if uid is null or p_request is null then raise exception 'Sign in to reply';end if;
 if length(btrim(coalesce(p_body,''))) not between 1 and 10000 then raise exception 'Message must be 1–10,000 characters';end if;
 adm:=public.bf_is_admin();
 select * into t from public.bf_feedback_tickets where id=p_ticket and (user_id=uid or adm) for update;
 if t.id is null then raise exception 'Feedback conversation not found';end if;
 select * into reply from public.bf_feedback_replies where id=p_request;
 if reply.id is not null then
  if reply.ticket_id<>p_ticket or reply.author_id<>uid or reply.body<>btrim(p_body) then raise exception 'Feedback message request ID already used';end if;
  return jsonb_build_object('ticket',public.bf_feedback_ticket_json(p_ticket),'reply',jsonb_build_object('id',reply.id,'author_name',reply.author_name,'author_role',reply.author_role,'body',reply.body,'created_at',reply.created_at));
 end if;
 if t.status='closed' and not adm then raise exception 'This conversation is closed; contact the admins to reopen it';end if;
 insert into public.bf_feedback_replies(id,ticket_id,author_id,author_name,author_role,body)
 values(p_request,p_ticket,uid,(select username from public.profiles where id=uid),case when adm then 'admin' else 'player' end,btrim(p_body)) returning * into reply;
 update public.bf_feedback_tickets set
  status=case when adm then 'answered' else 'open' end,last_reply_role=case when adm then 'admin' else 'player' end,
  last_reply_at=clock_timestamp(),updated_at=clock_timestamp(),version=version+1,player_read_at=case when adm then player_read_at else clock_timestamp() end,
  admin_read_at=case when adm then clock_timestamp() else admin_read_at end
 where id=p_ticket;
 return jsonb_build_object('ticket',public.bf_feedback_ticket_json(p_ticket),
  'reply',jsonb_build_object('id',reply.id,'author_name',reply.author_name,'author_role',reply.author_role,'body',reply.body,'created_at',reply.created_at));
end $$;
create function public.bf_feedback_read(p_ticket uuid) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();adm boolean;
begin
 if uid is null then raise exception 'Sign in to read';end if;
 adm:=public.bf_is_admin();
 update public.bf_feedback_tickets set
  admin_read_at=case when adm then clock_timestamp() else admin_read_at end,
  player_read_at=case when adm then player_read_at else clock_timestamp() end
 where id=p_ticket and (user_id=uid or adm);
 if not found then raise exception 'Feedback conversation not found';end if;
 return jsonb_build_object('ok',true);
end $$;
create function public.bf_feedback_status(p_ticket uuid,p_version integer,p_status text) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare t public.bf_feedback_tickets;
begin
 if auth.uid() is null or not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 if p_status not in('open','in_progress','answered','closed') then raise exception 'Invalid feedback status';end if;
 select * into t from public.bf_feedback_tickets where id=p_ticket for update;
 if t.id is null then raise exception 'Feedback conversation not found';end if;
 if p_version is null or p_version<>t.version then raise exception 'Feedback version changed. Reload before updating status';end if;
 update public.bf_feedback_tickets set status=p_status,updated_at=clock_timestamp(),version=version+1,admin_read_at=clock_timestamp() where id=p_ticket;
 return jsonb_build_object('ticket',public.bf_feedback_ticket_json(p_ticket));
end $$;
revoke all on function public.bf_feedback_ticket_json(uuid),public.bf_feedback_list(text,text,integer),public.bf_feedback_thread(uuid),
 public.bf_feedback_create(jsonb),public.bf_feedback_reply(uuid,uuid,text),public.bf_feedback_read(uuid),public.bf_feedback_status(uuid,integer,text)
 from public,anon,authenticated;
grant execute on function public.bf_feedback_list(text,text,integer),public.bf_feedback_thread(uuid),public.bf_feedback_create(jsonb),
 public.bf_feedback_reply(uuid,uuid,text),public.bf_feedback_read(uuid),public.bf_feedback_status(uuid,integer,text) to authenticated;
do $$begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then alter publication supabase_realtime add table public.bf_feedback_tickets;end if;
end$$;
notify pgrst,'reload schema';
commit;
