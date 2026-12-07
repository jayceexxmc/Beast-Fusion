-- Additive: existing IDs, Power, artwork, ownership and match snapshots are untouched.
begin;
alter table public.cards add column if not exists secondary_element text;
alter table public.cards add column if not exists rarity text not null default 'common';
alter table public.cards add column if not exists source_catalog_id uuid;
alter table public.cards add column if not exists species text;
alter table public.cards add column if not exists art_seed integer;
do $$ begin
  if not exists(select 1 from pg_constraint where conname='bf_secondary_element_valid') then
    alter table public.cards add constraint bf_secondary_element_valid check(
      secondary_element is null or (category='Fusion' and secondary_element in ('Air','Water','Earth') and secondary_element<>element));
    alter table public.cards add constraint bf_rarity_valid check(rarity in ('common','uncommon','rare','epic','mythical'));
  end if;
end $$;

-- Clients may customize owned cards, but cannot forge rarity, catalog provenance or copies.
revoke insert,update on public.cards from authenticated;
grant insert(id,owner_id,name,image_path,element,secondary_element,power,category,description,recipe,crop_x,crop_y)
  on public.cards to authenticated;
grant update(name,image_path,element,secondary_element,power,description,recipe,crop_x,crop_y)
  on public.cards to authenticated;

create or replace function public.bf_fusion_traits()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare ids uuid[]; n integer; covered integer; tier integer; ingredients jsonb;
begin
  if new.category<>'Fusion' then return new; end if;
  if jsonb_typeof(new.recipe->'parents') is distinct from 'array' then
    raise exception 'A fusion requires two or three owned ingredients';
  end if;
  select array_agg(value::uuid) into ids from jsonb_array_elements_text(new.recipe->'parents');
  n:=cardinality(ids);
  if n not in (2,3) or (select count(distinct x) from unnest(ids) x)<>n
    or (select count(*) from public.cards where id=any(ids) and owner_id=new.owner_id)<>n then
    raise exception 'Select two or three distinct ingredients that you own';
  end if;
  select count(distinct e) into covered from public.cards c
    cross join lateral unnest(array[c.element,c.secondary_element]) e
    where c.id=any(ids) and e is not null;
  if n=3 and covered<>3 then raise exception 'A special recipe must cover Air, Water and Earth'; end if;
  select max(array_position(array['common','uncommon','rare','epic','mythical'],rarity)) into tier
    from public.cards where id=any(ids);
  new.rarity:=(array['common','uncommon','rare','epic','mythical'])[tier];
  select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'element',c.element,
    'secondary_element',c.secondary_element,'rarity',c.rarity) order by x.n)
    into ingredients from unnest(ids) with ordinality x(id,n) join public.cards c on c.id=x.id;
  new.recipe:=jsonb_build_object('parents',to_jsonb(ids),'special',n=3,'ingredients',ingredients);
  return new;
end $$;
drop trigger if exists bf_fusion_traits on public.cards;
create trigger bf_fusion_traits before insert or update of recipe on public.cards
  for each row execute function public.bf_fusion_traits();

create or replace function public.bf_card_matches(p_card jsonb,p_biome text)
returns boolean language sql immutable set search_path=public,pg_temp as $$
  select coalesce(p_card->>'element'=p_biome,false) or coalesce(p_card->>'secondary_element'=p_biome,false)
$$;
create or replace function public.bf_score(p_cards jsonb,p_challenge jsonb)
returns integer[] language plpgsql immutable set search_path=public,pg_temp as $$
declare points integer[]:=array_fill(0,array[jsonb_array_length(p_cards)]); c jsonb; best integer; i integer;
begin
  select case when p_challenge->>'rank'='Highest' then max((x->>'power')::integer)
    else min((x->>'power')::integer) end into best from jsonb_array_elements(p_cards) x;
  for c in select value from jsonb_array_elements(p_cards) loop
    i:=(c->>'seat')::integer+1;
    points[i]:=case when public.bf_card_matches(c,p_challenge->>'biome') then 1 else 0 end+
      case when (c->>'power')::integer=best then 1 else 0 end;
  end loop;
  return points;
end $$;
-- Retain the audited strategy; extend both present- and future-biome tests.
do $$ declare body text; begin
  body:=pg_get_functiondef('public.bf_choose_hand(jsonb,text,text,integer,jsonb,integer[],integer,numeric)'::regprocedure);
  body:=replace(body,$s$c->>'element'=ch->>'biome'$s$,$s$public.bf_card_matches(c,ch->>'biome')$s$);
  body:=replace(body,$s$c->>'element'=future->>'biome'$s$,$s$public.bf_card_matches(c,future->>'biome')$s$);
  if position('bf_card_matches' in body)=0 then raise exception 'Shared bot strategy was not found; apply migration 004 first'; end if;
  execute body;
end $$;

create or replace function public.bf_deck(p_user uuid,p_deck uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.decks; cards jsonb; q record; owned integer;
begin
  select * into d from public.decks where id=p_deck and owner_id=p_user;
  if d.id is null or cardinality(d.card_ids)<>12 then raise exception 'Choose an owned deck with exactly 12 cards'; end if;
  for q in select id,count(*) n from unnest(d.card_ids) id group by id loop
    select copies into owned from public.cards where id=q.id and owner_id=p_user;
    if owned is null or q.n>owned then raise exception 'Deck contains unowned cards or too many copies'; end if;
  end loop;
  select jsonb_agg(to_jsonb(c)||jsonb_build_object('slot',x.n-1) order by x.n) into cards
    from unnest(d.card_ids) with ordinality x(id,n) join public.cards c on c.id=x.id and c.owner_id=p_user;
  if jsonb_array_length(coalesce(cards,'[]'))<>12 then raise exception 'Deck no longer has 12 owned cards'; end if;
  return cards;
end $$;
create or replace function public.start_match(p_mode text,p_difficulty text,p_deck_id uuid,p_schedule jsonb default null)
returns public.matches language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.matches; part jsonb; roster jsonb:='[]'; names text[]; bot_name text; deck jsonb;
begin
  deck:=public.bf_deck(auth.uid(),p_deck_id);
  m:=public.bf_solo_start(p_mode,p_difficulty,p_deck_id,p_schedule);
  select array[username] into names from public.profiles where id=auth.uid();
  for part in select x from jsonb_array_elements(m.deck_snapshot->'participants') x loop
    part:=part||jsonb_build_object('deck',deck);
    if not (part->>'is_human')::boolean then
      loop
        bot_name:=public.bf_bot_name(gen_random_uuid());
        exit when not bot_name=any(names);
      end loop;
      names:=array_append(names,bot_name);
      part:=part||jsonb_build_object('name',bot_name,'is_bot',true);
    end if;
    roster:=roster||jsonb_build_array(part);
  end loop;
  update public.matches set deck_snapshot=jsonb_set(deck_snapshot,'{participants}',roster)
    where id=m.id returning * into m;
  return m;
end $$;
revoke all on function public.bf_fusion_traits(),public.bf_card_matches(jsonb,text) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
