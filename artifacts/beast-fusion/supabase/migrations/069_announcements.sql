begin;
create function public.bf_announcement_emojis() returns jsonb language sql immutable set search_path=public,pg_temp as $$
 select jsonb_agg(jsonb_build_object('emoji',v->>0,'label',v->>1,'category',v->>2) order by ord)
 from jsonb_array_elements('[
 ["😀","Happy","Faces"],["😄","Big smile","Faces"],["😁","Grinning","Faces"],["😂","Laughing","Faces"],["🤣","Rolling laughter","Faces"],["😊","Warm smile","Faces"],["😍","Love it","Faces"],["🥰","Feeling loved","Faces"],["😎","Cool","Faces"],["🤩","Starstruck","Faces"],["🥳","Party face","Faces"],["🤔","Thinking","Faces"],["😮","Surprised","Faces"],["😢","Sad","Faces"],["😭","Crying","Faces"],["😴","Sleepy","Faces"],["😅","Relieved","Faces"],["😠","Angry","Faces"],
 ["❤️","Red heart","Hearts"],["🧡","Orange heart","Hearts"],["💛","Yellow heart","Hearts"],["💚","Green heart","Hearts"],["💙","Blue heart","Hearts"],["💜","Purple heart","Hearts"],["🖤","Black heart","Hearts"],["🤍","White heart","Hearts"],["🤎","Brown heart","Hearts"],["💖","Sparkling heart","Hearts"],["💗","Growing heart","Hearts"],["💝","Gift heart","Hearts"],
 ["👍","Thumbs up","Gestures"],["👎","Thumbs down","Gestures"],["👏","Applause","Gestures"],["🙌","Celebration hands","Gestures"],["🤝","Handshake","Gestures"],["🙏","Praying hands","Gestures"],["💪","Strong","Gestures"],["👌","Okay","Gestures"],["✌️","Peace","Gestures"],["🤞","Good luck","Gestures"],["🫶","Heart hands","Gestures"],["👋","Wave","Gestures"],
 ["🎉","Party popper","Celebration"],["🎊","Confetti","Celebration"],["✨","Sparkles","Celebration"],["🌟","Glowing star","Celebration"],["⭐","Star","Celebration"],["🔥","Fire","Celebration"],["💯","One hundred","Celebration"],["✅","Check mark","Celebration"],["🎁","Gift","Celebration"],["🎈","Balloon","Celebration"],["🏆","Trophy","Celebration"],["🎯","Bullseye","Celebration"],
 ["🐶","Dog","Animals"],["🐱","Cat","Animals"],["🦊","Fox","Animals"],["🐺","Wolf","Animals"],["🐻","Bear","Animals"],["🐼","Panda","Animals"],["🐨","Koala","Animals"],["🦁","Lion","Animals"],["🐯","Tiger","Animals"],["🐸","Frog","Animals"],["🐢","Turtle","Animals"],["🐙","Octopus","Animals"],["🦈","Shark","Animals"],["🐬","Dolphin","Animals"],["🦅","Eagle","Animals"],["🦉","Owl","Animals"],["🦋","Butterfly","Animals"],["🐝","Bee","Animals"],["🐧","Penguin","Animals"],["🦕","Dinosaur","Animals"],["🦖","Tyrannosaurus","Animals"],
 ["🌍","Earth","Nature"],["🌊","Wave","Nature"],["💨","Air","Nature"],["🌈","Rainbow","Nature"],["☀️","Sun","Nature"],["🌙","Moon","Nature"],["⚡","Lightning","Nature"],["❄️","Snowflake","Nature"],["🌸","Blossom","Nature"],["🌲","Tree","Nature"],["☁️","Cloud","Nature"],["🌋","Volcano","Nature"],["🌌","Galaxy","Nature"],
 ["🎮","Video game","Games"],["🎲","Dice","Games"],["♟️","Chess","Games"],["🃏","Joker","Games"],["🎴","Playing cards","Games"],["🎵","Music","Games"],["📚","Books","Games"],["💡","Idea","Games"],["⚔️","Swords","Games"],["🛡️","Shield","Games"],["🥇","Gold medal","Games"],["🥈","Silver medal","Games"],["🥉","Bronze medal","Games"],
 ["🚀","Rocket","More"],["👑","Crown","More"],["👀","Watching","More"],["🤯","Mind blown","More"],["🍀","Lucky clover","More"],["☕","Coffee","More"],["🍕","Pizza","More"],["🐾","Paw prints","More"],["💎","Gem","More"],["🧩","Puzzle","More"],["🎨","Art","More"],["🛠️","Tools","More"],["📣","Announcement","More"],["🔔","Bell","More"],["💤","Rest","More"]
 ]'::jsonb) with ordinality a(v,ord)
$$;
create function public.bf_announcement_emoji_valid(p_emoji text) returns boolean language sql immutable set search_path=public,pg_temp as $$
 select exists(select 1 from jsonb_array_elements(public.bf_announcement_emojis()) e where e->>'emoji'=p_emoji)
$$;
create table public.bf_announcements (
 id uuid primary key, author_id uuid references public.profiles(id) on delete set null,
 author_name text not null, title text not null check(length(btrim(title)) between 1 and 160),
 body text not null check(length(btrim(body)) between 1 and 12000),
 image_path text check(image_path is null or image_path like 'catalog/%'),
 created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
 version integer not null default 1 check(version>0), reaction_revision bigint not null default 0
);
create index bf_announcements_recent on public.bf_announcements(created_at desc,id desc);
create table public.bf_announcement_reactions (
 announcement_id uuid not null references public.bf_announcements(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 emoji text not null check(public.bf_announcement_emoji_valid(emoji)),
 primary key(announcement_id,user_id,emoji)
);
alter table public.bf_announcements enable row level security;
alter table public.bf_announcement_reactions enable row level security;
create policy bf_announcements_read on public.bf_announcements for select to authenticated using(auth.uid() is not null);
create policy bf_announcement_reactions_own on public.bf_announcement_reactions for select to authenticated using(user_id=auth.uid());
revoke all on public.bf_announcements,public.bf_announcement_reactions from public,anon,authenticated;
grant select on public.bf_announcements,public.bf_announcement_reactions to authenticated;
create function public.bf_announcement_json(p_id uuid) returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object('id',a.id,'title',a.title,'body',a.body,'image_path',a.image_path,
  'author_name',coalesce(p.username,a.author_name),'created_at',a.created_at,'updated_at',a.updated_at,'version',a.version,
  'reactions',coalesce((select jsonb_agg(jsonb_build_object('emoji',r.emoji,'count',r.n,'mine',r.mine) order by r.emoji)
   from(select emoji,count(*) n,bool_or(user_id=auth.uid()) mine from public.bf_announcement_reactions where announcement_id=a.id group by emoji) r),'[]'::jsonb))
 from public.bf_announcements a left join public.profiles p on p.id=a.author_id where a.id=p_id
$$;
create function public.bf_announcement_list(p_page integer default 0) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare total integer;page integer;posts jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in to view announcements';end if;
 if p_page is null or p_page<0 or p_page>10000 then raise exception 'Invalid announcements page';end if;
 select count(*) into total from public.bf_announcements;
 page:=least(p_page,greatest(0,(total-1)/20));
 select coalesce(jsonb_agg(public.bf_announcement_json(id) order by created_at desc,id desc),'[]'::jsonb) into posts
 from(select id,created_at from public.bf_announcements order by created_at desc,id desc limit 20 offset page*20) a;
 return jsonb_build_object('posts',posts,'total',total,'page',page,'page_size',20,'is_admin',public.bf_is_admin(),'emojis',public.bf_announcement_emojis());
end $$;
create function public.bf_announcement_save(p_payload jsonb) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();pid uuid;expected integer;v_title text;v_body text;image text;a public.bf_announcements;
begin
 if uid is null or not public.bf_is_admin() then raise exception 'Catalog administrator access required';end if;
 if jsonb_typeof(p_payload)<>'object' or jsonb_typeof(p_payload->'title')<>'string' or jsonb_typeof(p_payload->'body')<>'string' then raise exception 'Enter announcement text';end if;
 pid:=(p_payload->>'id')::uuid;expected:=(p_payload->>'version')::integer;
 v_title:=btrim(p_payload->>'title');v_body:=btrim(p_payload->>'body');image:=nullif(p_payload->>'image_path','');
 if pid is null or expected is null or expected<0 or length(v_title) not between 1 and 160 or length(v_body) not between 1 and 12000 then raise exception 'Use a title of 1–160 characters and text of 1–12000 characters';end if;
 if image is not null and not exists(select 1 from storage.objects where bucket_id='catalog-art' and name=image and name like 'catalog/%'
  and metadata->>'mimetype' in('image/png','image/jpeg','image/webp') and (metadata->>'size')::bigint between 1 and 8388608) then raise exception 'Upload a valid administrator image first (PNG, JPEG or WebP, maximum 8 MB)';end if;
 -- Serialize both first-create retries and concurrent edits of this UUID.
 perform pg_advisory_xact_lock(hashtextextended('announcement:'||pid,0));
 select * into a from public.bf_announcements where id=pid for update;
 if a.id is null then
  if expected<>0 then raise exception 'Announcement was removed. Reload the page';end if;
  insert into public.bf_announcements(id,author_id,author_name,title,body,image_path)
   values(pid,uid,(select username from public.profiles where id=uid),v_title,v_body,image);
 elsif expected=0 and a.author_id=uid and a.title=v_title and a.body=v_body and a.image_path is not distinct from image then
  null; -- Retry of an already successful create, without another post.
 else
  if expected<>a.version then raise exception 'Announcement version changed. Reload it before editing';end if;
  update public.bf_announcements set title=v_title,body=v_body,image_path=image,version=version+1,updated_at=clock_timestamp() where id=pid;
 end if;
 return public.bf_announcement_json(pid);
end $$;
create function public.bf_announcement_delete(p_id uuid,p_version integer) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare actual integer;
begin
 if auth.uid() is null or not public.bf_is_admin() then raise exception 'Catalog administrator access required';end if;
 select version into actual from public.bf_announcements where id=p_id for update;
 if actual is null then return jsonb_build_object('ok',true);end if;
 if p_version is null or p_version<>actual then raise exception 'Announcement changed. Reload it before deleting';end if;
 delete from public.bf_announcements where id=p_id;
 return jsonb_build_object('ok',true);
end $$;
create function public.bf_announcement_react(p_id uuid,p_emoji text,p_active boolean) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();changed integer;
begin
 if uid is null then raise exception 'Sign in to react';end if;
 if p_active is null or not public.bf_announcement_emoji_valid(p_emoji) then raise exception 'Choose an available reaction';end if;
 perform 1 from public.bf_announcements where id=p_id for update;
 if not found then raise exception 'This announcement is no longer available';end if;
 if p_active then
  insert into public.bf_announcement_reactions values(p_id,uid,p_emoji) on conflict do nothing;
 else
  delete from public.bf_announcement_reactions where announcement_id=p_id and user_id=uid and emoji=p_emoji;
 end if;
 get diagnostics changed=row_count;
 if changed>0 then update public.bf_announcements set reaction_revision=reaction_revision+1 where id=p_id;end if;
 return public.bf_announcement_json(p_id);
end $$;
revoke all on function public.bf_announcement_emojis(),public.bf_announcement_emoji_valid(text),public.bf_announcement_json(uuid),
 public.bf_announcement_list(integer),public.bf_announcement_save(jsonb),public.bf_announcement_delete(uuid,integer),public.bf_announcement_react(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.bf_announcement_list(integer),public.bf_announcement_save(jsonb),
 public.bf_announcement_delete(uuid,integer),public.bf_announcement_react(uuid,text,boolean) to authenticated;
-- Constraint evaluation requires this harmless, immutable allowlist predicate.
grant execute on function public.bf_announcement_emoji_valid(text) to authenticated;
do $$begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  alter publication supabase_realtime add table public.bf_announcements;
 end if;
end $$;
notify pgrst,'reload schema';
commit;
