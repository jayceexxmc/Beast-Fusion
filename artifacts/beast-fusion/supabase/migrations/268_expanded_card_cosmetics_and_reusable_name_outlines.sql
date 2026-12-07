begin;

insert into public.bf_cosmetic_catalog(key,kind,name,symbol) values
  ('outline-gold','name_outline','Gilded Name Outline','✨'),
  ('outline-silver','name_outline','Silver Name Outline','🩶'),
  ('outline-rose','name_outline','Rose Name Outline','🌹'),
  ('outline-cyan','name_outline','Arctic Cyan Name Outline','🩵'),
  ('outline-violet','name_outline','Violet Name Outline','🟣'),
  ('outline-lime','name_outline','Lime Name Outline','🟢'),
  ('outline-ice','name_outline','Glacier Name Outline','❄️'),
  ('outline-ember','name_outline','Ember Name Outline','🔥'),
  ('footer-indigo','footer_color','Indigo Card Footer','🟦'),
  ('footer-turquoise','footer_color','Turquoise Card Footer','🩵'),
  ('footer-saffron','footer_color','Saffron Card Footer','🌟'),
  ('footer-moss','footer_color','Moss Card Footer','🌿'),
  ('footer-berry','footer_color','Wild Berry Card Footer','🫐'),
  ('footer-sky','footer_color','Open Sky Card Footer','☁️'),
  ('footer-terracotta','footer_color','Terracotta Card Footer','🧱'),
  ('footer-lilac','footer_color','Lilac Card Footer','🪻'),
  ('footer-stone','footer_color','Moonstone Card Footer','🪨'),
  ('footer-pitch','footer_color','Deep Forest Card Footer','🌲'),
  ('footer-nebula','footer_color','Nebula Drift Footer','🌌'),
  ('footer-tidal','footer_color','Tidal Wave Footer','🌊'),
  ('footer-candy','footer_color','Candyfloss Flow Footer','🍬'),
  ('footer-opal','footer_color','Opal Sheen Footer','💎'),
  ('footer-citrus','footer_color','Citrus Glow Footer','🍋'),
  ('footer-cosmic','footer_color','Cosmic Spectrum Footer','🌈'),
  ('particles-snowfall','particle','Snowfall Sparkles','❄️'),
  ('particles-petals','particle','Floating Petals','🌸'),
  ('particles-leaves','particle','Wandering Leaves','🍃'),
  ('particles-lightning','particle','Arc Sparks','⚡'),
  ('particles-hearts','particle','Heart Flutter','💗'),
  ('particles-stardust','particle','Violet Stardust','🌠'),
  ('particles-crystals','particle','Crystal Shards','💠'),
  ('particles-rainbow','particle','Rainbow Glints','🌈')
on conflict(key) do nothing;

create table if not exists public.bf_card_cosmetic_defaults(
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id uuid not null references public.cards(id) on delete cascade,
  kind text not null check(kind='name_outline'),
  key text not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key(user_id,card_id,kind),
  foreign key(key,kind) references public.bf_cosmetic_catalog(key,kind)
);
alter table public.bf_card_cosmetic_defaults enable row level security;
revoke all on public.bf_card_cosmetic_defaults from public,anon,authenticated;

-- Preserve existing equipped black/white outlines while making them reusable.
insert into public.bf_card_cosmetic_defaults(user_id,card_id,kind,key)
select user_id,card_id,'name_outline',key
from public.bf_cosmetic_items
where kind='name_outline' and key in('outline-black','outline-white') and card_id is not null
on conflict(user_id,card_id,kind) do update set key=excluded.key,updated_at=clock_timestamp();
update public.bf_cosmetic_items
set card_id=null
where kind='name_outline' and key in('outline-black','outline-white') and card_id is not null;

create or replace function public.bf_card_cosmetics(p_card uuid) returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce(jsonb_object_agg(chosen.kind,chosen.key),'{}'::jsonb)
 from (
   select distinct on (styles.kind) styles.kind,styles.key
   from (
     select i.kind,i.key,2 as priority
     from public.bf_cosmetic_items i
     where i.card_id=p_card
       and not(i.kind='name_outline' and i.key in('outline-black','outline-white'))
     union all
     select d.kind,d.key,1 as priority
     from public.bf_card_cosmetic_defaults d
     where d.card_id=p_card
   ) styles
   order by styles.kind,styles.priority
 ) chosen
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
   from public.bf_cosmetic_items i
   join public.bf_cosmetic_catalog c on c.key=i.key
   where i.user_id=auth.uid()
     and not(i.kind='name_outline' and i.key in('outline-black','outline-white'))),
  'free_name_outlines',(select coalesce(jsonb_agg(jsonb_build_object('key',c.key,'kind',c.kind,'name',c.name,'symbol',c.symbol) order by c.name),'[]')
   from public.bf_cosmetic_catalog c where c.key in('outline-black','outline-white')),
  'free_outline_assignments',(select coalesce(jsonb_agg(jsonb_build_object('card_id',d.card_id,'key',d.key) order by d.card_id),'[]')
   from public.bf_card_cosmetic_defaults d where d.user_id=auth.uid()));
end $$;
revoke all on function public.bf_cosmetics_state() from public,anon;
grant execute on function public.bf_cosmetics_state() to authenticated;

create or replace function public.bf_cosmetic_set_free_outline(p_card uuid,p_key text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_key is not null and p_key not in('outline-black','outline-white') then
   raise exception 'Choose a free black or white name outline';
 end if;
 perform 1 from public.profiles where id=uid for update;
 perform 1 from public.cards where id=p_card and owner_id=uid and copies>0 for update;
 if not found then raise exception 'Customize a card you own';end if;
 if p_key is null then
   delete from public.bf_card_cosmetic_defaults where user_id=uid and card_id=p_card and kind='name_outline';
 else
   update public.bf_cosmetic_items set card_id=null
    where user_id=uid and card_id=p_card and kind='name_outline';
   insert into public.bf_card_cosmetic_defaults(user_id,card_id,kind,key)
   values(uid,p_card,'name_outline',p_key)
   on conflict(user_id,card_id,kind) do update set key=excluded.key,updated_at=clock_timestamp();
 end if;
 return public.bf_cosmetics_state();
end $$;
revoke all on function public.bf_cosmetic_set_free_outline(uuid,text) from public,anon;
grant execute on function public.bf_cosmetic_set_free_outline(uuid,text) to authenticated;

-- Keep collectible outline items compatible with the reusable default slot.
do $patch$
declare body text;old text;new text;
begin
 body:=pg_get_functiondef('public.bf_cosmetic_move(uuid,uuid)'::regprocedure);
 old:=$old$  update public.bf_cosmetic_items set card_id=null where user_id=uid and card_id=p_card and kind=item.kind and id<>item.id;$old$;
 new:=$new$  if item.kind='name_outline' then
   delete from public.bf_card_cosmetic_defaults where user_id=uid and card_id=p_card and kind='name_outline';
  end if;
  update public.bf_cosmetic_items set card_id=null where user_id=uid and card_id=p_card and kind=item.kind and id<>item.id;$new$;
 if position(old in body)=0 then raise exception 'Unexpected cosmetic move implementation';end if;
 execute replace(body,old,new);

 body:=pg_get_functiondef('public.bf_explore_cosmetic(uuid,uuid)'::regprocedure);
 old:='where not exclusive order by gen_random_uuid() limit 1;';
 new:='where not exclusive and key not in(''outline-black'',''outline-white'') order by gen_random_uuid() limit 1;';
 if position(old in body)=0 then raise exception 'Unexpected cosmetic exploration reward pool';end if;
 execute replace(body,old,new);
end $patch$;

notify pgrst,'reload schema';
commit;
