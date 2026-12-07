begin;
alter table public.cards add column tertiary_element text check(tertiary_element in('Air','Water','Earth'));
alter table public.cards add constraint bf_three_distinct_elements check(tertiary_element is null or
 (secondary_element is not null and tertiary_element<>element and tertiary_element<>secondary_element));
alter table public.matches add column ranked boolean not null default false;
alter table public.bf_rooms add column ranked boolean not null default false;
alter table public.bf_card_variants add column ranked_prize boolean not null default false;
alter table public.profiles add column username_effect text;

create or replace function public.bf_card_matches(p_card jsonb,p_biome text) returns boolean
language sql immutable set search_path=public,pg_temp as $$
 select coalesce(p_card->>'element'=p_biome,false) or coalesce(p_card->>'secondary_element'=p_biome,false)
 or coalesce(p_card->>'tertiary_element'=p_biome,false)
$$;
alter function public.bf_variant_card(jsonb,uuid) rename to bf_variant_card_cosmetic;
create function public.bf_variant_card(p_card jsonb,p_user uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare c jsonb;prize boolean;other text[];
begin
 c:=public.bf_variant_card_cosmetic(p_card,p_user);
 select ranked_prize into prize from public.bf_card_variants where id=nullif(c->>'variant_id','')::uuid;
 if coalesce(prize,false) then
  select array_agg(e order by e) into other from unnest(array['Air','Water','Earth']) e where e<>c->>'element';
  c:=c||jsonb_build_object('rarity','mythical','secondary_element',other[1],'tertiary_element',other[2],'ranked_prize',true);
 end if;
 return c;
end $$;

create or replace function public.validate_fusion_recipe() returns trigger
language plpgsql set search_path=public,pg_temp as $$
declare ids uuid[];n integer;
begin
 if new.category<>'Fusion' then return new;end if;
 if coalesce(current_setting('bf.rank_reward_grant',true),'')=new.owner_id::text then return new;end if;
 if jsonb_typeof(new.recipe->'parents') is distinct from 'array' then raise exception 'A fusion requires owned ingredients';end if;
 select array_agg(value::uuid),count(*) into ids,n from jsonb_array_elements_text(new.recipe->'parents');
 if n not in(2,3) or (select count(distinct x) from unnest(ids)x)<>n
  or(select count(*) from public.cards where owner_id=new.owner_id and id=any(ids))<>n then
  raise exception 'Choose two or three distinct owned ingredients';end if;
 return new;
end $$;
create or replace function public.bf_fusion_traits() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare ingredients jsonb;mythics integer;elems text[];tier integer;n integer;
begin
 if tg_op='UPDATE' and new.recipe is not distinct from old.recipe and new.category=old.category then return new;end if;
 if new.category<>'Fusion' then
  if new.tertiary_element is not null then raise exception 'Triple elements require a special fusion or authorized prize variant';end if;
  return new;
 end if;
 if coalesce(current_setting('bf.rank_reward_grant',true),'')=new.owner_id::text then return new;end if;
 select jsonb_agg(public.bf_variant_card(to_jsonb(c),new.owner_id)) into ingredients
 from public.cards c where c.owner_id=new.owner_id and c.id in(select value::uuid from jsonb_array_elements_text(new.recipe->'parents'));
 n:=jsonb_array_length(ingredients);
 if n not in(2,3) then raise exception 'Two or three owned ingredients required';end if;
 select count(*) filter(where x->>'rarity'='mythical'),
  max(least(array_position(array['common','uncommon','rare','epic','mythical'],x->>'rarity'),4)),
  array_agg(distinct x->>'element' order by x->>'element')
 into mythics,tier,elems from jsonb_array_elements(ingredients)x;
 new.rarity:=case when mythics>=2 then 'mythical' else (array['common','uncommon','rare','epic'])[coalesce(tier,1)] end;
 new.tertiary_element:=null;
 if mythics>=2 then
  new.element:=elems[1];new.secondary_element:=elems[2];
  if n=3 and mythics=3 and cardinality(elems)=3 then new.tertiary_element:=elems[3];end if;
 end if;
 new.recipe:=new.recipe||jsonb_build_object('special',n=3,'ingredients',
  (select jsonb_agg(jsonb_build_object('id',x->>'id','name',x->>'name','element',x->>'element',
   'secondary_element',x->>'secondary_element','tertiary_element',x->>'tertiary_element','rarity',x->>'rarity'))
   from jsonb_array_elements(ingredients)x));
 return new;
end $$;
create function public.bf_protect_triple_write() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare n integer;distinct_elements integer;mythics integer;
begin
 if new.tertiary_element is null or coalesce(current_setting('bf.rank_reward_grant',true),'')=new.owner_id::text then return new;end if;
 if tg_op='UPDATE' and new.element=old.element and new.secondary_element=old.secondary_element and new.tertiary_element=old.tertiary_element then return new;end if;
 select count(*),count(distinct c.element),count(*) filter(where public.bf_variant_card(to_jsonb(c),new.owner_id)->>'rarity'='mythical')
 into n,distinct_elements,mythics from public.cards c where c.owner_id=new.owner_id
 and c.id in(select value::uuid from jsonb_array_elements_text(new.recipe->'parents'));
 if new.category<>'Fusion' or n<>3 or distinct_elements<>3 or mythics<>3 then raise exception 'Triple elements require three Mythic ingredients with distinct primary elements';end if;
 return new;
end $$;
create trigger bf_rank_element_security before insert or update on public.cards for each row execute function public.bf_protect_triple_write();
-- Reward grants are private, not a client-controllable way to bypass costs.
do $$declare d text;begin
 d:=pg_get_functiondef('public.bf_spend_fusion_cell()'::regprocedure);
 d:=replace(d,'if new.category=''Fusion'' and auth.uid() is not null',
  'if new.category=''Fusion'' and auth.uid() is not null and coalesce(current_setting(''bf.rank_reward_grant'',true),'''')<>new.owner_id::text');
 execute d;
 d:=pg_get_functiondef('public.bf_card_identity()'::regprocedure);
 d:=replace(d,'if new.category=''Fusion'' then',
  'if coalesce(current_setting(''bf.rank_reward_grant'',true),'''')=new.owner_id::text then return new;end if; if new.category=''Fusion'' then');
 execute d;
 d:=pg_get_functiondef('public.bf_guard_duplicate_fusion()'::regprocedure);
 d:=replace(d,'begin','begin if coalesce(current_setting(''bf.rank_reward_grant'',true),'''')=new.owner_id::text then return new;end if;');
 execute d;
end $$;

create function public.bf_triple_deck_guard() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare n integer;
begin
 select count(*) into n from unnest(new.card_ids)x join public.cards c on c.id=x
 where public.bf_variant_card(to_jsonb(c),new.owner_id)->>'tertiary_element' is not null;
 if n>2 then raise exception 'A deck can contain at most two triple-element cards (including repeated copies and equipped prize variants)';end if;
 return new;
end $$;
create trigger bf_deck_triple_limit before insert or update on public.decks for each row execute function public.bf_triple_deck_guard();
do $$declare d text;begin
 d:=pg_get_functiondef('public.bf_deck(uuid,uuid)'::regprocedure);
 d:=replace(d,'  return (select jsonb_agg(',E'  if (select count(*) from unnest(d.card_ids)x join public.cards c on c.id=x where public.bf_variant_card(to_jsonb(c),p_user)->>''tertiary_element'' is not null)>2 then raise exception ''Deck has more than two triple-element cards; repair it before playing'';end if;\n  return (select jsonb_agg(');
 execute d;
end $$;

create function public.bf_ranked_schedule() returns jsonb
language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare result jsonb:='[]';i integer;a integer;b integer;kind integer;biomes text[];powers jsonb;
begin
 for i in 1..6 loop
  a:=public.bf_random_int(3)+1;biomes:=array[(array['Air','Water','Earth'])[a]];
  if public.bf_random_int(2)=1 then b:=mod(a+public.bf_random_int(2),3)+1;biomes:=biomes||(array['Air','Water','Earth'])[b];end if;
  kind:=public.bf_random_int(6);
  powers:=case kind when 2 then '[2,3,4]'::jsonb when 3 then '[5,6,7]'::jsonb when 4 then '[8,9,10]'::jsonb when 5 then '[0,1,10]'::jsonb else null end;
  result:=result||jsonb_build_array(jsonb_build_object('ranked',true,'biome',biomes[1],'biomes',to_jsonb(biomes),
   'rank',case kind when 0 then 'Highest' when 1 then 'Lowest' else 'Range' end,'powers',powers,
   'category',case when public.bf_random_int(2)=0 then 'Fusion' else 'Animal' end));
 end loop;return result;
end $$;
alter function public.bf_score(jsonb,jsonb) rename to bf_casual_score;
create function public.bf_score(p_cards jsonb,p_challenge jsonb) returns integer[]
language plpgsql immutable set search_path=public,pg_temp as $$
declare points integer[]:=array_fill(0,array[jsonb_array_length(p_cards)]);c jsonb;i integer;best integer;biome text;power_hit boolean;
begin
 if not coalesce((p_challenge->>'ranked')::boolean,false) then return public.bf_casual_score(p_cards,p_challenge);end if;
 select case when p_challenge->>'rank'='Highest' then max((x->>'power')::int) else min((x->>'power')::int) end
 into best from jsonb_array_elements(p_cards)x;
 for c in select value from jsonb_array_elements(p_cards) loop
  i:=(c->>'seat')::int+1;
  for biome in select value from jsonb_array_elements_text(p_challenge->'biomes') loop
   if public.bf_card_matches(c,biome) then points[i]:=points[i]+1;end if;
  end loop;
  power_hit:=case when p_challenge->>'rank'='Range' then exists(select 1 from jsonb_array_elements(p_challenge->'powers')x where x::text=c->>'power') else (c->>'power')::int=best end;
  points[i]:=points[i]+case when power_hit then 1 else 0 end+
   case when c->>'rarity'='mythical' then 1 else 0 end+
   case when (p_challenge->>'category'='Fusion')=(c->>'category'='Fusion') then 1 else 0 end;
 end loop;return points;
end $$;
create function public.bf_ranked_start(p_mode text,p_difficulty text,p_deck_id uuid) returns public.matches
language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.matches;
begin
 m:=public.start_match(p_mode,p_difficulty,p_deck_id);
 update public.matches set ranked=true,schedule=public.bf_ranked_schedule() where id=m.id returning * into m;
 return m;
end $$;

create function public.bf_rank_room_traits() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 new.ranked:=coalesce(nullif(current_setting('bf.ranked_mode',true),''),'false')::boolean;
 if new.ranked then new.schedule:=public.bf_ranked_schedule();end if;return new;
end $$;
create trigger bf_rank_room_schedule before insert on public.bf_rooms for each row execute function public.bf_rank_room_traits();
alter function public.bf_online_action(text,jsonb) rename to bf_online_action_pre_ranked;
create function public.bf_online_action(p_action text,p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;previous text:=coalesce(nullif(current_setting('bf.ranked_mode',true),''),'false');
begin
 perform set_config('bf.ranked_mode',coalesce(p_payload->>'ranked','false'),true);
 result:=public.bf_online_action_pre_ranked(p_action,p_payload);
 perform set_config('bf.ranked_mode',previous,true);return result;
end $$;
do $$declare d text;begin
 d:=pg_get_functiondef('public.bf_online_action_core(text,jsonb)'::regprocedure);
 d:=replace(d,'x.kind=''quick'' and x.mode=v_mode and x.status=''waiting''',
  'x.kind=''quick'' and x.mode=v_mode and x.ranked=coalesce((p_payload->>''ranked'')::boolean,false) and x.status=''waiting''');
 execute d;
 d:=pg_get_functiondef('public.bf_start(uuid)'::regprocedure);
 d:=replace(d,'schedule=public.bf_random_schedule()','schedule=case when ranked then public.bf_ranked_schedule() else public.bf_random_schedule() end');
 execute d;
end $$;
create table public.bf_ranked_wins(
 user_id uuid not null references public.profiles(id) on delete cascade,
 match_kind text not null check(match_kind in('solo','online')),match_id uuid not null,
 completed_at timestamptz not null,
 primary key(user_id,match_kind,match_id)
);
create index bf_ranked_monthly_wins on public.bf_ranked_wins(completed_at,user_id);
alter table public.bf_ranked_wins enable row level security;
create policy bf_own_ranked_wins on public.bf_ranked_wins for select to authenticated using(user_id=auth.uid());
grant select on public.bf_ranked_wins to authenticated;
create function public.bf_rank_solo_win() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.ranked and new.outcome='win' and new.xp_awarded>0 then
  insert into public.bf_ranked_wins values(new.owner_id,'solo',new.id,coalesce(new.completed_at,clock_timestamp())) on conflict do nothing;
 end if;return new;
end $$;
create trigger bf_record_ranked_solo after update on public.matches for each row execute function public.bf_rank_solo_win();
create function public.bf_rank_online_win() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.outcome='win' and exists(select 1 from public.bf_matches m join public.bf_rooms r on r.id=m.room_id where m.id=new.match_id and r.ranked) then
  insert into public.bf_ranked_wins select new.user_id,'online',m.id,m.completed_at from public.bf_matches m where m.id=new.match_id on conflict do nothing;
 end if;return new;
end $$;
create trigger bf_record_ranked_online after insert on public.bf_rewards for each row execute function public.bf_rank_online_win();

alter function public.bf_choose_hand(jsonb,text,text,integer,jsonb,integer[],integer,numeric) rename to bf_choose_hand_casual;
create function public.bf_rank_card_merit(c jsonb,ch jsonb,likely numeric) returns numeric
language sql immutable as $$
 select (select count(*) from jsonb_array_elements_text(ch->'biomes') e where public.bf_card_matches(c,e.value))+
 case when c->>'rarity'='mythical' then 1 else 0 end+
 case when (c->>'category'='Fusion')=(ch->>'category'='Fusion') then 1 else 0 end+
 case when ch->>'rank'='Range' then case when exists(select 1 from jsonb_array_elements(ch->'powers')p where p::text=c->>'power') then 1 else 0 end
  when ch->>'rank'='Highest' then greatest(0,least(1,0.5+((c->>'power')::numeric-likely)/10))
  else greatest(0,least(1,0.5+(likely-(c->>'power')::numeric)/10)) end
$$;
create function public.bf_choose_hand(p_hand jsonb,p_difficulty text,p_mode text,p_turn integer,p_schedule jsonb,p_scores integer[],p_seat integer,p_likely numeric)
returns integer language plpgsql set search_path=public,pg_temp as $$
declare c jsonb;v numeric;best numeric:=-999;slot integer;future numeric;team integer;opponent integer;
begin
 if not coalesce((p_schedule->(p_turn-1)->>'ranked')::boolean,false) or p_difficulty='easy' then
  return public.bf_choose_hand_casual(p_hand,p_difficulty,p_mode,p_turn,p_schedule,p_scores,p_seat,p_likely);end if;
 for c in select value from jsonb_array_elements(p_hand) loop
  v:=public.bf_rank_card_merit(c,p_schedule->(p_turn-1),p_likely);
  if p_difficulty='hard' then
   select coalesce(avg(public.bf_rank_card_merit(c,ch,p_likely)),0) into future from jsonb_array_elements(p_schedule) with ordinality x(ch,n) where n>p_turn;
   v:=v-future*0.18;
   if p_mode='2v2' then
    team:=coalesce(p_scores[mod(p_seat,2)+1],0)+coalesce(p_scores[mod(p_seat,2)+3],0);
    opponent:=coalesce(p_scores[mod(p_seat+1,2)+1],0)+coalesce(p_scores[mod(p_seat+1,2)+3],0);
    if team<opponent then v:=v+public.bf_rank_card_merit(c,p_schedule->(p_turn-1),p_likely)*0.12;end if;
   end if;
  end if;
  v:=v+random()*0.02;if v>best then best:=v;slot:=(c->>'slot')::integer;end if;
 end loop;return slot;
end $$;

create function public.bf_rank_card_client_guard() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin
 if current_user in('authenticated','anon') then
  if tg_op='INSERT' and new.category='Animal' and new.rarity<>'common' then raise exception 'Rarity is assigned by the server';end if;
  if tg_op='UPDATE' and (new.recipe is distinct from old.recipe or new.rarity is distinct from old.rarity or new.source_catalog_id is distinct from old.source_catalog_id
   or new.tertiary_element is distinct from old.tertiary_element or new.category is distinct from old.category) then raise exception 'Recipes, category, rarity and triple-element traits are immutable outside authorized server actions';end if;
 end if;return new;
end $$;
create trigger bf_rank_client_traits_guard before insert or update on public.cards for each row execute function public.bf_rank_card_client_guard();

revoke all on function public.bf_ranked_schedule(),public.bf_rank_solo_win(),public.bf_rank_online_win(),
 public.bf_rank_room_traits(),public.bf_triple_deck_guard(),public.bf_online_action_pre_ranked(text,jsonb),
 public.bf_variant_card_cosmetic(jsonb,uuid),public.bf_choose_hand_casual(jsonb,text,text,integer,jsonb,integer[],integer,numeric) from public,anon,authenticated;
revoke all on function public.bf_ranked_start(text,text,uuid),public.bf_online_action(text,jsonb) from public,anon;
grant execute on function public.bf_ranked_start(text,text,uuid),public.bf_online_action(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
