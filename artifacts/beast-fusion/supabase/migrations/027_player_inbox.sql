begin;
create table public.bf_inbox_messages(
 id uuid primary key default gen_random_uuid(),
 sender_id uuid references auth.users(id) on delete set null,
 sender_name text not null,request_id uuid not null,
 audience text not null check(audience in('player','all')),
 target_id uuid references auth.users(id) on delete set null,
 title text not null check(length(title) between 1 and 120),
 body text not null check(length(body)<=4000),
 gifts jsonb not null default '[]',request_payload jsonb not null,
 sent_at timestamptz not null default clock_timestamp(),unique(sender_id,request_id));
create table public.bf_inbox_recipients(
 user_id uuid not null references auth.users(id) on delete cascade,
 message_id uuid not null references public.bf_inbox_messages(id) on delete cascade,
 read_at timestamptz,claimed_at timestamptz,rewards jsonb,
 primary key(user_id,message_id));
create index bf_inbox_messages_sent on public.bf_inbox_messages(sent_at desc,id);
create index bf_inbox_recipients_message on public.bf_inbox_recipients(message_id);
alter table public.bf_inbox_messages enable row level security;
alter table public.bf_inbox_recipients enable row level security;
revoke all on public.bf_inbox_messages,public.bf_inbox_recipients from public,anon,authenticated;
grant select on public.bf_inbox_messages,public.bf_inbox_recipients to authenticated;
create policy inbox_recipient_read on public.bf_inbox_recipients for select to authenticated
 using(user_id=auth.uid() or public.bf_is_admin());
create policy inbox_message_read on public.bf_inbox_messages for select to authenticated
 using(public.bf_is_admin() or exists(select 1 from public.bf_inbox_recipients r where r.message_id=id and r.user_id=auth.uid()));
alter table public.bf_cosmetic_items add column source_inbox uuid references public.bf_inbox_messages(id);
alter table public.bf_cosmetic_items drop constraint bf_cosmetic_items_source_check;
alter table public.bf_cosmetic_items add constraint bf_cosmetic_items_source_check
 check(num_nonnulls(source_exploration,source_adjustment,source_inbox)=1);
alter table public.bf_crate_openings drop constraint bf_crate_openings_reward_source_check;
alter table public.bf_crate_openings add constraint bf_crate_openings_reward_source_check
 check(reward_source is null or reward_source in('care_level','inbox'));

-- Recipients are snapshotted at send time. Requests and gift templates are immutable.
create function public.bf_inbox_send(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();req uuid;target uuid;aud text;subject text;body_text text;
 m public.bf_inbox_messages;g jsonb;normalized jsonb:='[]';template jsonb;
 qty integer;limit_qty integer;crate_qty integer:=0;gift_name text;total integer;
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 req:=(p_payload->>'request_id')::uuid;
 if req is null or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'A valid request ID is required';end if;
 perform pg_advisory_xact_lock(hashtextextended('inbox-send:'||uid||':'||req,0));
 select * into m from public.bf_inbox_messages where sender_id=uid and request_id=req;
 if m.id is not null then
  if m.request_payload is distinct from (p_payload-'request_id') then raise exception 'This request ID belongs to a different message';end if;
  return jsonb_build_object('id',m.id,'recipients',(select count(*) from public.bf_inbox_recipients where message_id=m.id),'already_applied',true);
 end if;
 aud:=p_payload->>'audience';subject:=trim(coalesce(p_payload->>'title',''));body_text:=coalesce(p_payload->>'body','');
 if aud is null or aud not in('player','all') or length(subject) not between 1 and 120 or length(body_text)>4000 then
  raise exception 'Choose an audience, a 1–120 character title and a message up to 4000 characters';end if;
 if aud='player' then
  target:=(p_payload->>'target_id')::uuid;
  if target is null or not exists(select 1 from public.profiles where id=target) then raise exception 'Player not found';end if;
 end if;
 if jsonb_typeof(coalesce(p_payload->'gifts','[]')) is distinct from 'array' or jsonb_array_length(coalesce(p_payload->'gifts','[]'))>8 then
  raise exception 'Choose at most 8 gifts';end if;
 for g in select value from jsonb_array_elements(coalesce(p_payload->'gifts','[]')) loop
  if jsonb_typeof(g) is distinct from 'object' or coalesce(g->>'quantity','')!~'^[0-9]{1,7}$' then raise exception 'Gift quantity must be a positive whole number';end if;
  qty:=(g->>'quantity')::integer;template:=null;
  limit_qty:=case g->>'kind' when 'coins' then 1000000 when 'food' then 10000 when 'fusion_cells' then 10000
   when 'card' then 99 when 'cosmetic' then 20 when 'crate' then 20 else 0 end;
  if qty<1 or qty>limit_qty then raise exception 'Invalid gift kind or quantity';end if;
  gift_name:=case g->>'kind' when 'coins' then 'Coins' when 'food' then 'Food' when 'fusion_cells' then 'Fusion Cells' end;
  if g->>'kind'='card' then
   select to_jsonb(a) into template from public.bf_animal_catalog a where a.id=(g->>'key')::uuid;
   if template is null then raise exception 'Animal card not found';end if;
   gift_name:=template->>'name';
  elsif g->>'kind'='cosmetic' then
   select to_jsonb(c) into template from public.bf_cosmetic_catalog c where c.key=g->>'key';
   if template is null then raise exception 'Cosmetic not found';end if;
   gift_name:=template->>'name';
  elsif g->>'kind'='crate' then
   template:=public.bf_crate_config(g->>'key');
   if template is null or not coalesce((template->>'available')::boolean,false) then raise exception 'Crate is not available';end if;
   gift_name:=template->>'name';crate_qty:=crate_qty+qty;
   if crate_qty>20 then raise exception 'Choose at most 20 crates per message';end if;
  end if;
  normalized:=normalized||jsonb_build_array(jsonb_build_object('kind',g->>'kind','quantity',qty,'key',g->>'key','name',gift_name,'template',template));
 end loop;
 insert into public.bf_inbox_messages(sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
  values(uid,(select username from public.profiles where id=uid),req,aud,target,subject,body_text,normalized,p_payload-'request_id') returning * into m;
 insert into public.bf_inbox_recipients(user_id,message_id)
  select id,m.id from public.profiles where aud='all' or id=target;
 get diagnostics total=row_count;
 return jsonb_build_object('id',m.id,'recipients',total,'already_applied',false);
end $$;

create function public.bf_inbox_list(p_page integer default 0) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();page integer:=greatest(0,least(coalesce(p_page,0),1000000));
begin
 if uid is null then raise exception 'Sign in required';end if;
 return jsonb_build_object('page',page,
  'total',(select count(*) from public.bf_inbox_recipients where user_id=uid),
  'unread',(select count(*) from public.bf_inbox_recipients where user_id=uid and read_at is null),
  'unclaimed',(select count(*) from public.bf_inbox_recipients r join public.bf_inbox_messages m on m.id=r.message_id where r.user_id=uid and r.claimed_at is null and jsonb_array_length(m.gifts)>0),
  'messages',(select coalesce(jsonb_agg(x.data order by x.sent_at desc,x.id),'[]') from(
   select m.sent_at,m.id,jsonb_build_object('id',m.id,'title',m.title,'body',m.body,'sender_name',m.sender_name,
    'sent_at',m.sent_at,'audience',m.audience,'read_at',r.read_at,'claimed_at',r.claimed_at,'rewards',r.rewards,
    'gifts',(select coalesce(jsonb_agg(g.value-'template'),'[]') from jsonb_array_elements(m.gifts)g)) data
   from public.bf_inbox_recipients r join public.bf_inbox_messages m on m.id=r.message_id
   where r.user_id=uid order by m.sent_at desc,m.id limit 20 offset page*20)x));
end $$;
create function public.bf_inbox_read(p_message uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 update public.bf_inbox_recipients set read_at=coalesce(read_at,clock_timestamp()) where user_id=auth.uid() and message_id=p_message;
 if not found then raise exception 'Message not found';end if;
 return jsonb_build_object('ok',true);
end $$;
create function public.bf_inbox_sent(p_page integer default 0) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 return jsonb_build_object('total',(select count(*) from public.bf_inbox_messages),
  'messages',(select coalesce(jsonb_agg(x.data order by x.sent_at desc,x.id),'[]') from(
   select m.sent_at,m.id,jsonb_build_object('id',m.id,'title',m.title,'body',m.body,'sender_name',m.sender_name,'audience',m.audience,
    'sent_at',m.sent_at,'gifts',(select coalesce(jsonb_agg(g.value-'template'),'[]') from jsonb_array_elements(m.gifts)g),
    'recipients',(select count(*) from public.bf_inbox_recipients where message_id=m.id),
    'read_count',(select count(*) from public.bf_inbox_recipients where message_id=m.id and read_at is not null),
    'claimed_count',(select count(*) from public.bf_inbox_recipients where message_id=m.id and claimed_at is not null)) data
   from public.bf_inbox_messages m order by m.sent_at desc,m.id limit 20 offset greatest(0,least(coalesce(p_page,0),1000000))*20)x));
end $$;

create function public.bf_inbox_claim(p_message uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();r public.bf_inbox_recipients;m public.bf_inbox_messages;
 g jsonb;t jsonb;qty integer;idx integer:=0;c public.cards;result jsonb;openings jsonb:='[]';
 batch_openings jsonb;req uuid;cost integer;
begin
 if uid is null then raise exception 'Sign in required';end if;
 select * into r from public.bf_inbox_recipients where user_id=uid and message_id=p_message for update;
 if r.message_id is null then raise exception 'Message not found';end if;
 if r.claimed_at is not null then return r.rewards||jsonb_build_object('already_applied',true);end if;
 select * into m from public.bf_inbox_messages where id=p_message;
 -- Same lock ordering as economy/care and cosmetic moves.
 perform 1 from public.profiles where id=uid for update;
 if not found then raise exception 'Player not found';end if;
 insert into public.bf_care_wallets(user_id) values(uid) on conflict do nothing;
 for g in select value from jsonb_array_elements(m.gifts) loop
  qty:=(g->>'quantity')::integer;t:=g->'template';idx:=idx+1;
  if g->>'kind'='coins' then
   perform public.bf_credit_coins(uid,'inbox:'||m.id||':'||idx,'admin',qty,jsonb_build_object('message_id',m.id));
  elsif g->>'kind'='food' then
   update public.bf_care_wallets set food=food+qty where user_id=uid and food<=1000000000-qty;
   if not found then raise exception 'Food inventory is full';end if;
  elsif g->>'kind'='fusion_cells' then
   update public.bf_care_wallets set fusion_cells=fusion_cells+qty where user_id=uid and fusion_cells<=1000000000-qty;
   if not found then raise exception 'Fusion Cell inventory is full';end if;
  elsif g->>'kind'='card' then
   select * into c from public.cards where owner_id=uid and source_catalog_id=(g->>'key')::uuid order by created_at,id limit 1 for update;
   if c.id is not null then
    if c.copies+qty>99 then raise exception 'Claim would exceed 99 copies of %. Use duplicates before claiming.',g->>'name';end if;
    update public.cards set copies=copies+qty where id=c.id;
   else
    insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,discovery_identity,species,art_seed,description,copies)
     values(uid,t->>'name',t->>'element',(t->>'power')::integer,'Animal',t->>'rarity',(g->>'key')::uuid,
      'animal:'||(g->>'key'),t->>'species',(t->>'art_seed')::integer,'A gift from the Beast Fusion team.',qty);
   end if;
  elsif g->>'kind'='cosmetic' then
   if (select count(*) from public.bf_cosmetic_items where user_id=uid and key=g->>'key')+qty>99 then
    raise exception 'Claim would exceed 99 copies of %. Contact an administrator before claiming.',g->>'name';end if;
   insert into public.bf_cosmetic_items(user_id,key,kind,source_inbox)
    select uid,g->>'key',t->>'kind',m.id from generate_series(1,qty);
  elsif g->>'kind'='crate' then
   t:=public.bf_crate_config(g->>'key');
   if not coalesce((t->>'available')::boolean,false) then raise exception 'Gift crate is temporarily unavailable';end if;
   cost:=(t->>'cost')::integer*qty;req:=md5('inbox:crate:'||uid||':'||m.id||':'||idx)::uuid;
   perform public.bf_credit_coins(uid,'inbox:crate-fund:'||m.id||':'||idx,'admin',cost,jsonb_build_object('message_id',m.id,'free_crate',g->>'key'));
   result:=public.bf_buy_crates(req,qty,g->>'key');
   update public.bf_crate_openings set reward_source='inbox' where user_id=uid and id in
    (select (x->>'id')::uuid from jsonb_array_elements(result->'openings')x);
   select jsonb_agg(to_jsonb(o) order by x.ord) into batch_openings from jsonb_array_elements(result->'openings') with ordinality x(value,ord)
    join public.bf_crate_openings o on o.id=(x.value->>'id')::uuid;
   update public.bf_crate_batches set openings=batch_openings where user_id=uid and request_id=req;
   openings:=openings||coalesce(batch_openings,'[]');
  end if;
 end loop;
 result:=jsonb_build_object('gifts',(select coalesce(jsonb_agg(x.value-'template'),'[]') from jsonb_array_elements(m.gifts)x),'openings',openings,'already_applied',false);
 update public.bf_inbox_recipients set claimed_at=clock_timestamp(),read_at=coalesce(read_at,clock_timestamp()),rewards=result
  where user_id=uid and message_id=p_message;
 return result;
end $$;
revoke all on function public.bf_inbox_send(jsonb),public.bf_inbox_list(integer),public.bf_inbox_read(uuid),
 public.bf_inbox_sent(integer),public.bf_inbox_claim(uuid) from public,anon,authenticated;
grant execute on function public.bf_inbox_send(jsonb),public.bf_inbox_list(integer),public.bf_inbox_read(uuid),
 public.bf_inbox_sent(integer),public.bf_inbox_claim(uuid) to authenticated;
do $$begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(
  select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='bf_inbox_recipients') then
  alter publication supabase_realtime add table public.bf_inbox_recipients;
 end if;
end $$;
notify pgrst,'reload schema';
commit;
