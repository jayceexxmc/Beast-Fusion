begin;
create table if not exists public.bf_cosmetic_catalog(
 key text primary key,kind text not null check(kind in('border','sticker','name_color')),name text not null,symbol text not null,unique(key,kind));
insert into public.bf_cosmetic_catalog(key,kind,name,symbol) values
 ('galaxy','border','Glowing Galaxy','🌌'),('rainbow','border','Prismatic Rainbow','🌈'),
 ('forest','border','Forest Vines','🌿'),('ocean','border','Ocean Foam','🌊'),
 ('ember','border','Ember Glow','🔥'),('frost','border','Crystal Frost','❄️'),
 ('gold','border','Golden Crown','👑'),('petal','border','Petal Garden','🌸'),
 ('paw','sticker','Paw Print','🐾'),('star','sticker','Lucky Star','⭐'),
 ('heart','sticker','Wild Heart','💖'),('moon','sticker','Crescent Moon','🌙'),
 ('leaf','sticker','Little Leaf','🍃'),('bolt','sticker','Lightning Bolt','⚡'),
 ('flower','sticker','Daisy','🌼'),('fish','sticker','Tiny Fish','🐟'),
 ('name-rainbow','name_color','Rainbow Name','🌈'),('name-galaxy','name_color','Galaxy Name','🌌'),
 ('name-red','name_color','Ruby Red','🔴'),('name-orange','name_color','Sunset Orange','🟠'),
 ('name-yellow','name_color','Golden Honey','🟡'),('name-green','name_color','Forest Green','🟢'),
 ('name-teal','name_color','Lagoon Teal','💧'),('name-blue','name_color','Ocean Blue','🔵'),
 ('name-purple','name_color','Amethyst Purple','🟣'),('name-pink','name_color','Berry Pink','🌸'),
 ('name-black','name_color','Midnight Ink','♠'),('name-silver','name_color','Silver Slate','☁'),
 ('name-fire','name_color','Fire Gradient','🔥'),('name-ice','name_color','Ice Gradient','❄️')
on conflict(key) do nothing;
create table if not exists public.bf_cosmetic_items(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,
 key text not null,kind text not null check(kind in('border','sticker','name_color')),
 card_id uuid references public.cards(id) on delete set null,
 source_exploration uuid not null,acquired_at timestamptz not null default clock_timestamp(),
 unique(user_id,source_exploration),unique(card_id,kind),foreign key(key,kind) references public.bf_cosmetic_catalog(key,kind));
create index if not exists bf_cosmetic_items_owner on public.bf_cosmetic_items(user_id);
alter table public.bf_cosmetic_catalog enable row level security;
alter table public.bf_cosmetic_items enable row level security;
revoke all on public.bf_cosmetic_catalog,public.bf_cosmetic_items from public,anon,authenticated;
grant select on public.bf_cosmetic_catalog,public.bf_cosmetic_items to authenticated;
create policy cosmetic_catalog_read on public.bf_cosmetic_catalog for select to authenticated using(true);
create policy cosmetic_items_own on public.bf_cosmetic_items for select to authenticated using(user_id=auth.uid());

create or replace function public.bf_card_cosmetics(p_card uuid) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce(jsonb_object_agg(kind,key),'{}') from public.bf_cosmetic_items where card_id=p_card
$$;
revoke all on function public.bf_card_cosmetics(uuid) from public,anon,authenticated;
create or replace function public.bf_cosmetics_state() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 return jsonb_build_object(
  'catalog',(select coalesce(jsonb_agg(to_jsonb(c) order by c.kind,c.name),'[]') from public.bf_cosmetic_catalog c),
  'items',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'key',i.key,'kind',c.kind,'name',c.name,'symbol',c.symbol,
   'card_id',i.card_id,'acquired_at',i.acquired_at) order by i.acquired_at desc),'[]')
   from public.bf_cosmetic_items i join public.bf_cosmetic_catalog c on c.key=i.key where i.user_id=auth.uid()));
end $$;
create or replace function public.bf_cosmetic_move(p_item uuid,p_card uuid default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();item public.bf_cosmetic_items;
begin
 if uid is null then raise exception 'Sign in required';end if;
 -- Serialize replacements/moves across every session for this player.
 perform 1 from public.profiles where id=uid for update;
 select * into item from public.bf_cosmetic_items where id=p_item and user_id=uid for update;
 if item.id is null then raise exception 'You do not own this cosmetic';end if;
 if p_card is not null then
  perform 1 from public.cards where id=p_card and owner_id=uid and copies>0 for update;
  if not found then raise exception 'Customize a card you own';end if;
  update public.bf_cosmetic_items set card_id=null where user_id=uid and card_id=p_card and kind=item.kind and id<>item.id;
 end if;
 update public.bf_cosmetic_items set card_id=p_card where id=item.id;
 return public.bf_cosmetics_state();
end $$;
revoke all on function public.bf_cosmetics_state(),public.bf_cosmetic_move(uuid,uuid) from public,anon;
grant execute on function public.bf_cosmetics_state(),public.bf_cosmetic_move(uuid,uuid) to authenticated;
create or replace function public.bf_explore_cosmetic(p_user uuid,p_task uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.bf_cosmetic_catalog;item public.bf_cosmetic_items;
begin
 select * into item from public.bf_cosmetic_items where user_id=p_user and source_exploration=p_task;
 if item.id is null then
  if public.bf_random_int(4)<>0 then return null;end if;
  select * into c from public.bf_cosmetic_catalog order by gen_random_uuid() limit 1;
  insert into public.bf_cosmetic_items(user_id,key,kind,source_exploration) values(p_user,c.key,c.kind,p_task) returning * into item;
 else select * into c from public.bf_cosmetic_catalog where key=item.key;
 end if;
 return jsonb_build_object('id',item.id,'key',c.key,'kind',c.kind,'name',c.name,'symbol',c.symbol,'card_id',item.card_id,'acquired_at',item.acquired_at);
end $$;
revoke all on function public.bf_explore_cosmetic(uuid,uuid) from public,anon,authenticated;

do $patch$
declare body text;old text;new text;
begin
 body:=pg_get_functiondef('public.bf_care_action(text,jsonb)'::regprocedure);
 old:=$a$n:=least((a.exploration->>'required_taps')::integer,(a.exploration->>'taps')::integer+1);$a$;
 new:=$b$if coalesce((p_payload->>'count')::integer,1) not between 1 and 20 then raise exception 'Tap batches must contain 1 to 20 taps';end if;
    n:=least((a.exploration->>'required_taps')::integer,(a.exploration->>'taps')::integer+coalesce((p_payload->>'count')::integer,1));$b$;
 if position(old in body)=0 then raise exception 'Unexpected exploration tap implementation';end if;
 body:=replace(body,old,new);
 old:=$a$update public.bf_care_active set exploration=null where user_id=uid;$a$;
 new:=$b$event:=event||jsonb_build_object('cosmetic',public.bf_explore_cosmetic(uid,(a.exploration->>'id')::uuid));
    if event->'cosmetic'<>'null'::jsonb then event:=jsonb_set(event,'{message}',to_jsonb((event->>'message')||' You also found a '||(event->'cosmetic'->>'name')||' cosmetic!'));end if;
    update public.bf_care_active set exploration=null where user_id=uid;$b$;
 if position(old in body)=0 then raise exception 'Unexpected exploration completion implementation';end if;
 execute replace(body,old,new);
 -- Carry appearance through authoritative deck snapshots, never live mutation.
 body:=pg_get_functiondef('public.bf_deck(uuid,uuid)'::regprocedure);
 old:='return cards;';
 new:=$b$return (select jsonb_agg(x||jsonb_build_object('cosmetics',public.bf_card_cosmetics((x->>'id')::uuid)) order by ord)
    from jsonb_array_elements(cards) with ordinality as deck(x,ord));$b$;
 if position(old in body)=0 then raise exception 'Unexpected online deck validator';end if;
 execute replace(body,old,new);
 body:=pg_get_functiondef('public.start_match(text,text,uuid,jsonb)'::regprocedure);
 old:='return m;';
 new:=$b$update public.matches set deck_snapshot=jsonb_set(deck_snapshot,'{participants}',
   (select jsonb_agg(snap_part||jsonb_build_object('deck',
    (select jsonb_agg(snap_card||jsonb_build_object('cosmetics',case when (snap_part->>'is_human')::boolean then public.bf_card_cosmetics((snap_card->>'id')::uuid) else '{}'::jsonb end) order by c_ord)
     from jsonb_array_elements(snap_part->'deck') with ordinality as snap_cards(snap_card,c_ord))) order by p_ord)
    from jsonb_array_elements(deck_snapshot->'participants') with ordinality as snap_roster(snap_part,p_ord)))
   where id=m.id returning * into m;
  return m;$b$;
 if position(old in body)=0 then raise exception 'Unexpected solo match snapshot';end if;
 execute replace(body,old,new);
 body:=pg_get_functiondef('public.bf_care_state()'::regprocedure);
 old:=$a$'nickname',c.name)$a$;
 new:=$b$'nickname',c.name,'cosmetics',public.bf_card_cosmetics(c.id))$b$;
 if position(old in body)=0 then raise exception 'Unexpected care card projection';end if;
 execute replace(body,old,new);
end $patch$;
notify pgrst,'reload schema';
commit;
